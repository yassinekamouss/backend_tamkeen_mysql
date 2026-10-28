const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const User = require("../models/User");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const TestElegibilite = require("../models/TestElegibilite");
const Program = require("../models/Program");
const documentParserService = require("./documentParserService");
const aiGeneratorService = require("./aiGeneratorService");
const financialEngineService = require("./financialEngineService");

/**
 * Worker / Orchestrateur de Pipeline FSM (Asynchrone et Non-Bloquant)
 */
exports.processDossier = async (dossierId, io = null) => {
  console.log(`[Pipeline MLOps] Démarrage du traitement asynchrone pour le dossier #${dossierId}...`);

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    console.error(`[Pipeline Error] Dossier #${dossierId} introuvable.`);
    return;
  }

  try {
    // 1. Parsing multi-format des pièces justificatives
    console.log(`[Pipeline MLOps] Étape 1/3: Parsing des documents du dossier #${dossierId}...`);
    const extractedText = await documentParserService.parseAllDossierDocuments(dossierId);

    // 2. Extraction structurée LLM & Hydratation Handlebars
    console.log(`[Pipeline MLOps] Étape 2/3: Extraction LLM & Hydratation du rapport pour le dossier #${dossierId}...`);
    const { extractedJson } = await aiGeneratorService.generateReportDataAndHtml(
      extractedText,
      dossier
    );

    // 3. Persistance dans la table dossier_data (Upsert)
    console.log(`[Pipeline MLOps] Étape 3/3: Sauvegarde des données extraites (DossierData)...`);
    let dossierData = await DossierData.findOne({
      where: { dossier_id: dossierId },
    });

    if (dossierData) {
      dossierData.extracted_json = extractedJson;
      dossierData.is_validated_by_consultant = false;
      await dossierData.save();
    } else {
      dossierData = await DossierData.create({
        dossier_id: dossierId,
        extracted_json: extractedJson,
        is_validated_by_consultant: false,
      });
    }

    // 4. Transition d'état FSM vers CONSULTANT_REVIEW
    dossier.status = "CONSULTANT_REVIEW";
    dossier.current_step_progress = 3;
    await dossier.save();

    console.log(
      `[Pipeline MLOps] Succès ! Dossier #${dossierId} passé au statut 'CONSULTANT_REVIEW' (Étape 3).`
    );

    // 5. Émission d'événement Socket.IO pour rafraîchissement temps réel
    if (io) {
      io.emit("dossier:ai_draft_completed", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
        step: dossier.current_step_progress,
      });
    }
  } catch (err) {
    console.error(
      `[Pipeline MLOps Error] Échec du traitement du dossier #${dossierId}:`,
      err
    );

    // Capture d'erreur et repli FSM sécurisé sans crasher le serveur
    try {
      if (dossier) {
        dossier.metadata = {
          ...(dossier.metadata || {}),
          last_pipeline_error: {
            timestamp: new Date().toISOString(),
            message: err.message,
            code: err.code || "PIPELINE_ERROR",
          },
        };
        await dossier.save();
      }

      // Émission socket en cas d'erreur
      if (io) {
        io.emit("dossier:ai_draft_failed", {
          dossierId: dossier.id,
          error: err.message,
          code: err.code || "PIPELINE_ERROR",
        });
      }
    } catch (e) {
      console.warn("Traitement d'erreur de repli échoué:", e?.message);
    }
  }
};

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

/**
 * Construit un objet JSON complet pour le rapport d'investissement
 * basé sur les saisies Stepper, les résultats du test d'éligibilité et le moteur financier déterministe.
 */
exports.buildBaselineReportJson = async (dossierId) => {
  const dossier = await Dossier.findByPk(dossierId, {
    include: [
      { model: User, as: "client" },
      { model: TpmeStepperInput, as: "stepperInputs" },
    ],
  });
  if (!dossier) return null;

  const testRecord = dossier.test_id ? await TestElegibilite.findByPk(dossier.test_id) : null;
  const stepper = dossier.stepperInputs
    ? (dossier.stepperInputs.toJSON ? dossier.stepperInputs.toJSON() : dossier.stepperInputs)
    : {};
  const client = dossier.client || {};

  // Programme & Math config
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
    program = (await Program.findOne({ where: { has_volets: true } })) || (await Program.findOne());
  }
  const mathConfig = program?.math_config || null;

  const projections = financialEngineService.calculateCompleteProjections(stepper, mathConfig);

  const formatCa = (num) => {
    if (!num || num === "0" || num === "Non renseigné") return "0";
    const val = Number(String(num).replace(/[^\d]/g, ""));
    return val > 0 ? val.toLocaleString("fr-FR").replace(/\u202F/g, " ") : "0";
  };

  const caObj = testRecord && typeof testRecord.chiffreAffaires === "object" ? testRecord.chiffreAffaires : {};
  const clientFullName = `${client.prenom || ""} ${client.nom || ""}`.trim() || "Direction Générale";
  const companyName = client.nomEntreprise || testRecord?.nomEntreprise || "Entreprise Bénéficiaire";
  const humanBranche =
    testRecord?.branche || SECTOR_LABELS[stepper.secteur_activite] || testRecord?.secteurTravail || "Industrie & Services";
  const regionName = stepper.region_id || testRecord?.region || "Casablanca-Settat";
  const provinceName = stepper.province_id || "Casablanca";
  const totalCapex = projections.programme_investissement?.total_mad || 0;

  const narratives = {
    section_1: `L'entreprise démontre un alignement direct avec les objectifs de la Charte d'Investissement. L'implantation dans la région ${regionName} et la dynamique du secteur d'activité (${humanBranche}) confèrent au projet une éligibilité optimale aux primes territoriales et sectorielles prévues par le dispositif d'appui aux TPME.`,
    section_2: `Le programme d'investissement s'établit à un montant global de ${totalCapex.toLocaleString("fr-FR")} MAD. La structure financière retenue (${stepper.mode_financement === "MIXTE" ? "Mixte" : "100% Fonds Propres"}) garantit un ratio d'endettement maîtrisé et des flux de trésorerie prévisionnels confortables pour couvrir les besoins d'exploitation.`,
    section_3: `Le projet prévoit la création de ${stepper.emplois_directs || 3} emplois directs stables et pérennes, générant un impact socio-économique positif sur le bassin d'emploi local. Le renforcement des compétences et la montée en qualification des collaborateurs consolideront durablement la valeur ajoutée régionale.`,
    section_4: `Le calendrier d'exécution et le choix des équipements de production garantissent une mise en service opérationnelle efficiente. L'entreprise dispose d'un carnet de commandes et de perspectives de marché favorables permettant d'atteindre un chiffre d'affaires prévisionnel de croisière de ${(stepper.ca_cible_croisiere || 4000000).toLocaleString("fr-FR")} MAD.`,
  };

  return {
    presentation_generale: {
      cabinet: {
        nom_court: "Tamkeen",
        nom_complet: "Cabinet Tamkeen Conseil & Subventions",
        mention_mandat: "Mandaté pour le montage et l'optimisation des dossiers d'investissement",
      },
      entreprise: {
        nom: companyName,
        forme_juridique: testRecord?.statutJuridique || "SARL",
        date_creation: testRecord?.anneeCreation ? String(testRecord.anneeCreation) : "Non renseigné",
        branche_activite: humanBranche,
        activite_statutaire: humanBranche,
        activite_detaillee: `Projet d'investissement et de développement des activités de ${humanBranche}`,
        capital_social: "100 000",
        actionnaires: `${clientFullName} (Associé Principal)`,
        rc: "Non renseigné",
        ice: "Non renseigné",
        identifiant_fiscal: "Non renseigné",
        cnss: "Non renseigné",
        representant_legal: clientFullName,
        adresse_siege: stepper.adresse_projet && stepper.adresse_projet !== "N/A" ? stepper.adresse_projet : provinceName,
        ca_historique: {
          ca_2023: formatCa(caObj.chiffreAffaire2023 || caObj.chiffreAffaire2022),
          ca_2024: formatCa(caObj.chiffreAffaire2024 || caObj.chiffreAffaire2023),
          ca_2025: formatCa(caObj.chiffreAffaire2025 || caObj.chiffreAffaire2024),
        },
      },
      projet: {
        description: `Projet d'investissement de ${companyName} portant sur l'acquisition d'équipements de pointe, l'aménagement d'unités opérationnelles et la création d'emplois qualifiés dans la région ${regionName}.`,
        lieu_realisation: provinceName,
        region: regionName,
        coordonnees_gps: stepper.gps_coordinates || "N/A",
        info_terrain:
          stepper.regime_foncier === "LOCATION"
            ? "Local pris à bail / Location"
            : `Propriété privée / Titre ${stepper.titre_foncier || "N/A"}`,
        branche_activite: humanBranche,
        activite_projet: `Développement et extension des capacités opérationnelles en ${humanBranche}`,
        biens_services: `Production et solutions techniques spécialisées en ${humanBranche}`,
        mode_financement: stepper.mode_financement === "MIXTE" ? "Mixte (Fonds Propres + Dette bancaire)" : "100% Fonds Propres",
        banque_partenaire: BANK_LABELS[stepper.banque_partenaire] || stepper.banque_partenaire || "Attijariwafa Bank",
      },
    },
    programme_investissement: projections.programme_investissement,
    cpc: projections.cpc,
    impacts_socio_economiques: projections.impacts_socio_economiques,
    synthese_primes: projections.synthese_primes,
    narrative_report: narratives,
    argumentaires: narratives,
  };
};

/**
 * Garantit qu'un enregistrement DossierData avec extracted_json existe pour le dossier.
 * S'il n'existe pas ou s'il est vide, le génère immédiatement à partir des données de base.
 */
exports.ensureDossierDataInitialized = async (dossierId) => {
  let dossierData = await DossierData.findOne({ where: { dossier_id: dossierId } });
  if (dossierData && dossierData.extracted_json && Object.keys(dossierData.extracted_json).length > 0) {
    return dossierData;
  }

  const baselineJson = await exports.buildBaselineReportJson(dossierId);
  if (!baselineJson) return null;

  if (dossierData) {
    dossierData.extracted_json = baselineJson;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: dossierId,
      extracted_json: baselineJson,
      is_validated_by_consultant: false,
    });
  }
  return dossierData;
};
