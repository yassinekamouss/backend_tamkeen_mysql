const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const User = require("../models/User");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const TestElegibilite = require("../models/TestElegibilite");
const Program = require("../models/Program");
const financialEngineService = require("../services/financialEngineService");
const { generatePdfInternal } = require("./adminDossierController");
const jobQueueEngine = require("../services/queue/jobQueueEngine");
const sendEmail = require("../utils/email");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");
const { deepSanitizeArabic, stripMarkdown } = require("../utils/sanitizer");
const {
  resolveDetailedBranch,
  formatBankLabel,
  formatFinancingDetails,
  extractClientContact,
  normalizeCapitalSocial,
  buildHistoricalCaSummary,
  isBlankOrPlaceholder,
} = require("../utils/tpmeReferentiel");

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

  if (isBlankOrPlaceholder(ent.nom)) {
    ent.nom = dossier.client?.nomEntreprise || "Entreprise Bénéficiaire";
  }
  if (ent.capital_social) {
    ent.capital_social = normalizeCapitalSocial(ent.capital_social);
  }

  // Contact représentant légal (téléphone & email depuis le compte client si absent)
  const { telephone: clientPhone, email: clientEmail } = extractClientContact(dossier.client);
  if (isBlankOrPlaceholder(ent.representant_telephone)) {
    ent.representant_telephone = clientPhone;
  }
  if (isBlankOrPlaceholder(ent.representant_email)) {
    ent.representant_email = clientEmail;
  }

  // Branche d'activité détaillée (synchronisée avec le référentiel TPME officiel)
  const resolvedBranch = resolveDetailedBranch({
    secteurCode: stepper.secteur_activite,
    brancheCode: stepper.branche_activite,
    testBranche: testRecord?.branche,
    testSecteur: testRecord?.secteurTravail,
    pdfBranche: !isBlankOrPlaceholder(ent.branche_activite) && ent.branche_activite !== "Industrie & Services"
      ? ent.branche_activite
      : null,
  });
  if (isBlankOrPlaceholder(ent.branche_activite) || ent.branche_activite === "Industrie & Services") {
    ent.branche_activite = resolvedBranch.detailedLabel;
  }
  if (isBlankOrPlaceholder(proj.branche_activite) || proj.branche_activite === "Industrie & Services") {
    proj.branche_activite = resolvedBranch.detailedLabel;
  }
  if (isBlankOrPlaceholder(proj.activite_projet)) {
    proj.activite_projet = `Création et modernisation d'unités de production et services spécialisés en ${proj.branche_activite}`;
  }
  if (isBlankOrPlaceholder(proj.biens_services)) {
    proj.biens_services = `Prestations et solutions techniques spécialisées en ${proj.branche_activite}`;
  }

  // Mode de financement & Part d'apport en %
  const financingDetails = formatFinancingDetails({
    modeFinancement: stepper.mode_financement || proj.mode_financement,
    partFondsPropres: stepper.part_fonds_propres,
    totalCapex: cleanJson.programme_investissement?.total_mad,
    financementInfo: cleanJson.programme_investissement?.financement,
  });
  if (
    isBlankOrPlaceholder(proj.mode_financement) ||
    !String(proj.mode_financement).includes("%")
  ) {
    proj.mode_financement = financingDetails.modeLabel;
  }
  if (isBlankOrPlaceholder(proj.part_apport)) {
    proj.part_apport = financingDetails.partApportLabel;
  }
  if (proj.part_apport_pct === undefined || proj.part_apport_pct === null) {
    proj.part_apport_pct = financingDetails.partFondsPropresPct;
  }

  if (proj.banque_partenaire || stepper.banque_partenaire) {
    proj.banque_partenaire = formatBankLabel(proj.banque_partenaire || stepper.banque_partenaire);
  }
  if (proj.description && !isBlankOrPlaceholder(proj.description)) {
    proj.description = stripMarkdown(proj.description);
  }
  if (isBlankOrPlaceholder(proj.description)) {
    const fallbackNarrative =
      cleanJson.narrative_report?.presentation_projet ||
      cleanJson.argumentaires?.presentation_projet ||
      "";
    const cleanedNarrative = stripMarkdown(fallbackNarrative);
    proj.description = !isBlankOrPlaceholder(cleanedNarrative)
      ? cleanedNarrative
      : `Projet d'investissement porté par ${ent.nom} dans la branche ${proj.branche_activite}, implanté dans la région ${proj.region || stepper.region_id || "Maroc"}.`;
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

  // Historique CA dynamique selon la date/année de création (jamais d'exercices antérieurs ni décalage)
  const caSummary = buildHistoricalCaSummary({
    dateCreation: ent.date_creation,
    anneeCreation: testRecord?.anneeCreation,
    testChiffreAffaires: testRecord?.chiffreAffaires,
    caHistorique: ent.ca_historique,
    preferExisting: false,
  });
  ent.ca_historique = caSummary.caHistorique;
  ent.ca_historique_display = caSummary.display;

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
      stepperPayload.capex_infrastructures = rub.infrastructures || 0;
      stepperPayload.capex_divers = rub.autres || 0;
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
    // Si le dossier est déjà délivré, ne pas renvoyer de tâche
    if (dossier.status === "DELIVERED") {
      console.log(`[Webhook Internal] Dossier #${dossier.id} déjà en statut DELIVERED. Webhook ignoré par idempotence.`);
      return res.status(200).json({
        success: true,
        message: "Webhook reçu. Dossier déjà livré (idempotent).",
        dossierId: dossier.id,
        planType: dossier.plan_type,
      });
    }

    // --- VOLET 1 (Automatisé Low-Cost) : Enfilement persistant de la génération PDF ---
    console.log(`[Webhook Internal] Plan 1 détecté pour dossier #${dossier.id} - Enfilement génération PDF Volet 1 dans la file d'attente persistante...`);

    await jobQueueEngine.dispatch(
      "PDF_VOLET_1_DISPATCH",
      { dossierId: dossier.id },
      {
        priority: 15,
        idempotencyKey: `pdf_volet_1_${dossier.id}`,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Webhook reçu. Tâche de génération PDF Volet 1 enfilée avec succès.",
      dossierId: dossier.id,
      planType: dossier.plan_type,
    });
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
