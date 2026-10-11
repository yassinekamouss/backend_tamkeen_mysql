const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const User = require("../models/User");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const TestElegibilite = require("../models/TestElegibilite");
const Program = require("../models/Program");
const financialEngineService = require("../services/financialEngineService");
const { generatePdfInternal } = require("./adminDossierController");
const sendEmail = require("../utils/email");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");

const SECTOR_LABELS = {
  "IND-AUTO": "Industrie Automobile & Composants",
  "IND-AERO": "Industrie Aéronautique & Spatiale",
  "IND-ELEC": "Industrie Électrique & Électronique",
  "AGRO": "Industrie Agroalimentaire & Transformation",
  "TEXTILE": "Textile, Habillement & Confection",
  "CHIMIE": "Industrie Chimique & Parachimique",
  "PHARMA": "Industrie Pharmaceutique & Médicale",
  "METALLURGIE": "Métallurgie, Mécanique & Électromécanique",
  "ENERGIE": "Énergies Renouvelables & Transition Énergétique",
  "DIGITAL": "Technologies de l'Information & Digitalisation",
  "SERVICES": "Services Industriels & Logistique Spécialisée",
  "FabricationMeubles": "Fabrication de Meubles & Industrie du Bois",
};

const BANK_LABELS = {
  AWB: "Attijariwafa Bank",
  BP: "Banque Populaire",
  BOA: "Bank of Africa",
  BMCE: "Bank of Africa",
  CDM: "Crédit du Maroc",
  SG: "Société Générale Maroc",
  CIH: "CIH Bank",
  CAM: "Crédit Agricole du Maroc",
  CFG: "CFG Bank",
  ALBARID: "Al Barid Bank",
};

function deepSanitizeArabic(obj) {
  if (typeof obj === "string") {
    let cleaned = obj.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g, "");
    cleaned = cleaned.replace(/\(\s*[:\-]*\s*\)/g, "");
    cleaned = cleaned.replace(/-\s*-+/g, "-");
    cleaned = cleaned.replace(/[ \t]+/g, " ").trim();
    return cleaned.length >= 2 ? cleaned : "Non renseigné";
  } else if (Array.isArray(obj)) {
    return obj.map(deepSanitizeArabic);
  } else if (obj && typeof obj === "object") {
    const res = {};
    for (const k of Object.keys(obj)) {
      res[k] = deepSanitizeArabic(obj[k]);
    }
    return res;
  }
  return obj;
}

function stripMarkdown(text) {
  if (!text || typeof text !== "string") return text || "";
  const lines = text.split("\n");
  const cleanedLines = [];
  for (let line of lines) {
    let l = line.trim();
    if (!l) continue;
    // Supprimer les en-têtes préambules parasites
    if (/^\*?DOSSIER D'ARGUMENTATION/i.test(l)) continue;
    if (/Soumis à la Commission Régionale/i.test(l)) continue;
    if (/Cadre de référence\s*:/i.test(l)) continue;
    if (/^[-=_*]{3,}$/.test(l)) continue;
    // Supprimer les lignes de tableau markdown
    if (l.startsWith("|") && l.endsWith("|")) {
      if (/^\|[\s\-:|]+\|$/.test(l)) continue;
      const parts = l.split("|").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        if (/critère|réponse|indicateur/i.test(parts[0])) continue;
        l = `${parts[0]} : ${parts[1]}`;
      } else if (parts.length === 1) {
        l = parts[0];
      }
    }
    // Supprimer les balises de titres
    l = l.replace(/^#{1,6}\s*/, "");
    l = l.replace(/^\d+\.\d+\.?\s*/, "");
    // Supprimer gras et italique markdown
    l = l.replace(/\*\*([^*]+)\*\*/g, "$1");
    l = l.replace(/\*([^*]+)\*/g, "$1");
    l = l.replace(/\*\*/g, "").replace(/\*/g, "");
    // Supprimer puces début de ligne
    l = l.replace(/^[-+•]\s*/, "");
    if (l) cleanedLines.push(l);
  }
  return cleanedLines.join("\n\n").replace(/[ \t]+/g, " ").trim();
}

/**
 * POST /api/internal/webhook/dossier-completed
 * Réception du webhook asynchrone depuis le microservice Python (FastAPI / LangGraph)
 */
exports.handleDossierCompletedWebhook = asyncHandler(async (req, res) => {
  const dossierId = req.body.dossierId || req.body.dossier_id;
  const resultJson = req.body.result_json || req.body.extracted_json;

  console.log(`[Webhook Internal] Webhook reçu pour le dossier #${dossierId}`);

  if (!dossierId || !resultJson) {
    return api.error(res, "dossierId et result_json (données du projet) sont requis.", 400);
  }

  const numericDossierId = parseInt(dossierId, 10);
  if (isNaN(numericDossierId) || numericDossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(numericDossierId, {
    include: [
      { model: User, as: "client" },
      { model: TpmeStepperInput, as: "stepperInputs" }
    ],
  });
  if (!dossier) {
    return api.error(res, `Dossier #${numericDossierId} introuvable en base.`, 404);
  }

  const testRecord = dossier.test_id ? await TestElegibilite.findByPk(dossier.test_id) : null;
  const stepper = dossier.stepperInputs || {};

  // Nettoyage anti-arabe
  let cleanJson = deepSanitizeArabic(resultJson);

  // Normalisation des champs clés
  if (!cleanJson.presentation_generale) cleanJson.presentation_generale = {};
  if (!cleanJson.presentation_generale.entreprise) cleanJson.presentation_generale.entreprise = {};
  if (!cleanJson.presentation_generale.projet) cleanJson.presentation_generale.projet = {};

  const ent = cleanJson.presentation_generale.entreprise;
  const proj = cleanJson.presentation_generale.projet;

  if (ent.nom === "Non renseigné" || !ent.nom) {
    ent.nom = dossier.client?.nomEntreprise || "Entreprise Bénéficiaire";
  }
  if (ent.branche_activite === "Non renseigné" || !ent.branche_activite) {
    ent.branche_activite = testRecord?.branche || SECTOR_LABELS[stepper.secteur_activite] || testRecord?.secteurTravail || "Industrie & Services";
  }
  if (proj.branche_activite === "Non renseigné" || !proj.branche_activite) {
    proj.branche_activite = SECTOR_LABELS[stepper.secteur_activite] || ent.branche_activite;
  }
  if (proj.activite_projet === "Non renseigné" || !proj.activite_projet) {
    proj.activite_projet = `Création et modernisation d'unités de production et services spécialisés en ${proj.branche_activite}`;
  }
  if (proj.biens_services === "Non renseigné" || !proj.biens_services) {
    proj.biens_services = `Prestations et solutions techniques spécialisées en ${proj.branche_activite}`;
  }
  if (proj.banque_partenaire && BANK_LABELS[proj.banque_partenaire]) {
    proj.banque_partenaire = BANK_LABELS[proj.banque_partenaire];
  }
  if (proj.description) {
    proj.description = stripMarkdown(proj.description);
  }
  if (cleanJson.narrative_report && typeof cleanJson.narrative_report === "object") {
    for (const k of Object.keys(cleanJson.narrative_report)) {
      cleanJson.narrative_report[k] = stripMarkdown(cleanJson.narrative_report[k]);
    }
  }
  if (cleanJson.argumentaires && typeof cleanJson.argumentaires === "object") {
    for (const k of Object.keys(cleanJson.argumentaires)) {
      cleanJson.argumentaires[k] = stripMarkdown(cleanJson.argumentaires[k]);
    }
  }

  // Historique CA
  if (!ent.ca_historique) ent.ca_historique = {};
  if (testRecord && testRecord.chiffreAffaires) {
    const caObj = typeof testRecord.chiffreAffaires === "object" ? testRecord.chiffreAffaires : {};
    const formatCa = (num) => {
      if (!num || num === "0" || num === "Non renseigné") return "0";
      const val = Number(String(num).replace(/[^\d]/g, ""));
      return val > 0 ? val.toLocaleString("fr-FR").replace(/\u202F/g, " ") : "0";
    };
    if (ent.ca_historique.ca_2023 === "0" || ent.ca_historique.ca_2023 === "Non renseigné") {
      ent.ca_historique.ca_2023 = formatCa(caObj.chiffreAffaire2023 || caObj.chiffreAffaire2022);
    }
    if (ent.ca_historique.ca_2024 === "0" || ent.ca_historique.ca_2024 === "Non renseigné") {
      ent.ca_historique.ca_2024 = formatCa(caObj.chiffreAffaire2024 || caObj.chiffreAffaire2023);
    }
    if (ent.ca_historique.ca_2025 === "0" || ent.ca_historique.ca_2025 === "Non renseigné") {
      ent.ca_historique.ca_2025 = formatCa(caObj.chiffreAffaire2025 || caObj.chiffreAffaire2024);
    }
  }

  // Garantir la présence complète des modélisations financières (Programme d'investissement, CPC sur 6 ans, Impacts socio-économiques)
  const hasValidCpc = cleanJson.cpc && Object.keys(cleanJson.cpc).length > 0 && cleanJson.cpc.ca;
  const hasValidPlanning = cleanJson.programme_investissement?.planning && Object.keys(cleanJson.programme_investissement.planning).length > 0;

  if (!hasValidCpc || !hasValidPlanning) {
    const stepperPayload = stepper.toJSON ? stepper.toJSON() : { ...stepper };

    // Fallback intelligent si le stepper en base n'a pas encore toutes les informations saisies
    if (!stepperPayload.capex_materiel && cleanJson.programme_investissement?.rubriques) {
      const rub = cleanJson.programme_investissement.rubriques;
      stepperPayload.capex_materiel = rub.equipements || rub.materiel || 0;
      stepperPayload.capex_amenagement = rub.amenagements || 0;
      stepperPayload.capex_etudes = rub.frais_etudes || 0;
      stepperPayload.capex_foncier = rub.foncier_prive || 0;
      stepperPayload.capex_immeuble = rub.foncier_loyer || 0;
    }
    if (!stepperPayload.emplois_directs && cleanJson.impacts_socio_economiques?.emplois_directs) {
      stepperPayload.emplois_directs = cleanJson.impacts_socio_economiques.emplois_directs;
    }
    if (!stepperPayload.region_id && cleanJson.presentation_generale?.projet?.region) {
      stepperPayload.region_id = cleanJson.presentation_generale.projet.region;
    }
    if (!stepperPayload.province_id && cleanJson.presentation_generale?.projet?.lieu_realisation) {
      stepperPayload.province_id = cleanJson.presentation_generale.projet.lieu_realisation;
    }
    if (!stepperPayload.ca_cible_croisiere) {
      stepperPayload.ca_cible_croisiere = 4000000;
    }
    if (!stepperPayload.annee_demarrage) {
      stepperPayload.annee_demarrage = 2026;
    }

    let program = null;
    if (dossier.test_id && testRecord?.programmesEligibles) {
      const progs = testRecord.programmesEligibles;
      const firstProgId = Array.isArray(progs) && progs.length > 0
        ? (typeof progs[0] === "object" ? progs[0].id : progs[0])
        : null;
      if (firstProgId) {
        program = await Program.findByPk(firstProgId);
      }
    }
    if (!program) {
      program = await Program.findOne({ where: { has_volets: true } }) || await Program.findOne();
    }
    const mathConfig = program?.math_config || null;

    const projections = financialEngineService.calculateCompleteProjections(stepperPayload, mathConfig);
    if (!cleanJson.programme_investissement) {
      cleanJson.programme_investissement = projections.programme_investissement;
    } else {
      if (!cleanJson.programme_investissement.rubriques || Object.keys(cleanJson.programme_investissement.rubriques).length === 0) {
        cleanJson.programme_investissement.rubriques = projections.programme_investissement.rubriques;
      }
      if (!cleanJson.programme_investissement.planning || Object.keys(cleanJson.programme_investissement.planning).length === 0) {
        cleanJson.programme_investissement.planning = projections.programme_investissement.planning;
      }
      if (!cleanJson.programme_investissement.financement || Object.keys(cleanJson.programme_investissement.financement).length === 0) {
        cleanJson.programme_investissement.financement = projections.programme_investissement.financement;
      }
      if (!cleanJson.programme_investissement.total_mad) {
        cleanJson.programme_investissement.total_mad = projections.programme_investissement.total_mad;
      }
    }
    if (!hasValidCpc) {
      cleanJson.cpc = projections.cpc;
    }
    if (!cleanJson.impacts_socio_economiques?.ca_global) {
      cleanJson.impacts_socio_economiques = projections.impacts_socio_economiques;
    }
    if (!cleanJson.synthese_primes) {
      cleanJson.synthese_primes = projections.synthese_primes;
    }
  }

  // 1. Sauvegarde ou mise à jour de la table dossier_data
  let dossierData = await DossierData.findOne({
    where: { dossier_id: numericDossierId },
  });

  if (dossierData) {
    dossierData.extracted_json = cleanJson;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: numericDossierId,
      extracted_json: cleanJson,
      is_validated_by_consultant: false,
    });
  }

  const io = req.app.get("io");

  // 2. Vérification de dossier.plan_type
  if (dossier.plan_type === "PLAN_1") {
    // --- VOLET 1 (Automatisé Low-Cost) : Génération PDF Puppeteer asynchrone avec filigrane brouillon ---
    console.log(`[Webhook Internal] Plan 1 détecté pour dossier #${dossier.id} - Lancement génération PDF Volet 1...`);

    // Répondre immédiatement au microservice appelant
    res.status(200).json({
      success: true,
      message: "Webhook reçu. Génération PDF Volet 1 initiée.",
      dossierId: dossier.id,
      planType: dossier.plan_type,
    });

    // Exécution asynchrone sécurisée
    setImmediate(async () => {
      try {
        const result = await generatePdfInternal(dossier.id, { is_draft_volet_1: true });

        console.log(`[Webhook Internal] PDF Volet 1 généré avec succès pour le dossier #${dossier.id}`);

        // Émission Socket.IO dossier:delivered
        if (io) {
          try {
            io.emit("dossier:delivered", {
              dossierId: dossier.id,
              clientId: dossier.client_id,
              status: "DELIVERED",
              documentId: result.document?.id,
            });
            io.emit("dossier:status_updated", {
              dossierId: dossier.id,
              status: "DELIVERED",
            });
          } catch (socketErr) {
            console.warn("[Webhook Internal] Échec notification socket delivered:", socketErr?.message);
          }
        }

        // Log d'activité
        try {
          await logActivity(req, {
            type: "dossier_delivered",
            title: "Livrable PDF Volet 1 prêt",
            message: `Le rapport d'investissement (Volet 1) du dossier #${dossier.id} a été généré et délivré avec succès.`,
            entity: { kind: "dossier", id: String(dossier.id) },
            actor: { id: "SYSTEM", type: "SYSTEM" },
          });
        } catch (logErr) {
          console.warn("[Webhook Internal] Erreur logActivity delivered:", logErr?.message);
        }

        // Envoi de l'email au client
        try {
          const clientEmail = dossier.client?.email;
          if (clientEmail) {
            const emailHtml = `
              <div style="font-family: Arial, sans-serif; color: #1e293b;">
                <h2 style="color: #1e3a8a;">Votre Rapport d'Investissement est Prêt ! 🎉</h2>
                <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
                <p>Votre dossier d'investissement (#${dossier.id}) a été instruit et structuré avec succès par notre équipe d'experts.</p>
                <p>Vous pouvez dès à présent consulter et télécharger votre rapport prévisionnel directement depuis votre espace client.</p>
                <hr/>
                <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
              </div>
            `;
            await sendEmail(
              clientEmail,
              `[masubvention.ma] Votre Rapport d'Investissement #${dossier.id} est disponible !`,
              emailHtml
            );
          }
        } catch (emailErr) {
          console.warn("[Webhook Internal] Échec envoi email client:", emailErr?.message);
        }
      } catch (pdfErr) {
        console.error(`[Webhook Internal Error] Échec génération PDF dossier #${dossier.id}:`, pdfErr);

        try {
          dossier.status = "GENERATION_FAILED";
          await dossier.save();

          if (io) {
            io.to("admins").emit("dossier:generation_failed", {
              dossierId: dossier.id,
              clientId: dossier.client_id,
              status: "GENERATION_FAILED",
              error: pdfErr?.message || "Erreur de génération PDF Puppeteer",
            });
            io.emit("dossier:status_updated", {
              dossierId: dossier.id,
              status: "GENERATION_FAILED",
            });
          }

          await logActivity(req, {
            type: "dossier_generation_failed",
            title: "Échec de génération PDF (Volet 1)",
            message: `La génération automatique du PDF pour le dossier #${dossier.id} a échoué: ${pdfErr?.message}`,
            entity: { kind: "dossier", id: String(dossier.id) },
            actor: { id: "SYSTEM", type: "SYSTEM" },
          });
        } catch (cleanupErr) {
          console.error("[Webhook Internal] Erreur lors du marquage GENERATION_FAILED:", cleanupErr);
        }
      }
    });

    return;
  } else {
    // --- VOLET 2 (Premium Expert) : Passage en revue consultant ---
    dossier.status = "CONSULTANT_REVIEW";
    dossier.current_step_progress = 3;
    await dossier.save();

    if (io) {
      try {
        io.to("admins").emit("dossier:ai_draft_completed", {
          dossierId: dossier.id,
          status: dossier.status,
          dossierDataId: dossierData.id,
        });
        io.emit("dossier:status_updated", {
          dossierId: dossier.id,
          status: dossier.status,
        });
      } catch (socketErr) {
        console.warn("[Webhook Internal] Échec de l'émission Socket.IO:", socketErr?.message);
      }
    }

    try {
      await logActivity(req, {
        type: "dossier_ai_draft_completed",
        title: "Instruction préliminaire finalisée (Volet 2)",
        message: `L'instruction préliminaire et la structuration des données pour le dossier #${dossier.id} sont terminées. Statut passé à CONSULTANT_REVIEW pour validation et finalisation par le consultant expert.`,
        entity: { kind: "dossier", id: String(dossier.id) },
        actor: { id: "MLOPS_PIPELINE", type: "SYSTEM" },
      });
    } catch (logErr) {
      console.warn("[Webhook Internal] Erreur logActivity:", logErr?.message);
    }

    console.log(`[Webhook Internal] Dossier #${dossier.id} mis à jour vers CONSULTANT_REVIEW.`);

    return api.ok(res, {
      message: "Webhook traité avec succès. Dossier mis à jour en CONSULTANT_REVIEW.",
      dossierId: dossier.id,
      status: dossier.status,
    });
  }
});
