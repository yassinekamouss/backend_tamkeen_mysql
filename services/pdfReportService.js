const fs = require("fs");
const path = require("path");
const handlebars = require("handlebars");
const html_to_pdf = require("html-pdf-node");

const Dossier = require("../models/Dossier");
const User = require("../models/User");
const Document = require("../models/Document");
const DossierData = require("../models/DossierData");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const Program = require("../models/Program");
const TestElegibilite = require("../models/TestElegibilite");
const financialEngineService = require("./financialEngineService");
const dossierPipelineService = require("./dossierPipelineService");
const { deepSanitizeArabic } = require("../utils/sanitizer");
const {
  resolveDetailedBranch,
  formatBankLabel,
  formatFinancingDetails,
  extractClientContact,
  normalizeCapitalSocial,
  formatFinancialDataForPdf,
  buildHistoricalCaSummary,
  isBlankOrPlaceholder,
} = require("../utils/tpmeReferentiel");

/**
 * Service centralisé pour la préparation des données et la génération des rapports d'investissement PDF
 */

/**
 * Prépare et consolide les données du rapport d'investissement
 * Calcule automatiquement les projections financières si absentes et persiste en base
 * @param {number|string} dossierId
 * @param {object} options { is_draft_volet_1: boolean }
 * @returns {Promise<{ dossier: Dossier, dossierData: DossierData, templateData: object, htmlContent: string }>}
 */
const prepareDossierReportData = async (dossierId, options = { is_draft_volet_1: false }) => {
  const numericDossierId = parseInt(dossierId, 10);
  if (isNaN(numericDossierId) || numericDossierId <= 0) {
    throw new Error("ID de dossier invalide.");
  }

  const dossier = await Dossier.findByPk(numericDossierId, {
    include: [
      { model: User, as: "client" },
      { model: TpmeStepperInput, as: "stepperInputs" },
    ],
  });
  if (!dossier) {
    throw new Error(`Dossier #${numericDossierId} introuvable.`);
  }

  let dossierData = await DossierData.findOne({
    where: { dossier_id: numericDossierId },
  });

  if (!dossierData || !dossierData.extracted_json) {
    dossierData = await dossierPipelineService.ensureDossierDataInitialized(numericDossierId);
  }

  if (!dossierData || !dossierData.extracted_json) {
    throw new Error("Données d'instruction du dossier non disponibles.");
  }

  const templatePath = path.join(__dirname, "..", "templates", "rapport_investissement.hbs");
  if (!fs.existsSync(templatePath)) {
    throw new Error("Template Handlebars du rapport introuvable.");
  }

  const templateSource = fs.readFileSync(templatePath, "utf-8");
  const template = handlebars.compile(templateSource);

  // Fusion des données avec filigrane conditionnel
  const rawData = {
    ...(typeof dossierData.extracted_json === "object" ? dossierData.extracted_json : {}),
    is_draft_volet_1: !!options.is_draft_volet_1,
  };

  // Vérification de la présence des projections financières (Programme d'investissement, CPC, Impacts)
  const hasCpc = rawData.cpc && Object.keys(rawData.cpc).length > 0 && rawData.cpc.ca;
  const hasPlanning = rawData.programme_investissement?.planning && Object.keys(rawData.programme_investissement.planning).length > 0;

  if (!hasCpc || !hasPlanning) {
    let stepper = dossier.stepperInputs;
    if (!stepper) {
      stepper = await TpmeStepperInput.findOne({ where: { dossier_id: numericDossierId } });
    }
    const stepperPayload = stepper ? (stepper.toJSON ? stepper.toJSON() : stepper) : { dossier_id: numericDossierId };

    // Fallback intelligent si le stepper en base n'a pas encore toutes les informations saisies
    if (!stepperPayload.capex_materiel && rawData.programme_investissement?.rubriques) {
      const rub = rawData.programme_investissement.rubriques;
      stepperPayload.capex_materiel = rub.equipements || rub.materiel || 0;
      stepperPayload.capex_amenagement = rub.amenagements || 0;
      stepperPayload.capex_etudes = rub.frais_etudes || 0;
      stepperPayload.capex_foncier = rub.foncier_prive || 0;
      stepperPayload.capex_immeuble = rub.foncier_loyer || 0;
      stepperPayload.capex_infrastructures = rub.infrastructures || 0;
      stepperPayload.capex_divers = rub.autres || 0;
    }
    if (!stepperPayload.emplois_directs && rawData.impacts_socio_economiques?.emplois_directs) {
      stepperPayload.emplois_directs = rawData.impacts_socio_economiques.emplois_directs;
    }
    if (!stepperPayload.region_id && rawData.presentation_generale?.projet?.region) {
      stepperPayload.region_id = rawData.presentation_generale.projet.region;
    }
    if (!stepperPayload.province_id && rawData.presentation_generale?.projet?.lieu_realisation) {
      stepperPayload.province_id = rawData.presentation_generale.projet.lieu_realisation;
    }
    if (!stepperPayload.ca_cible_croisiere) {
      stepperPayload.ca_cible_croisiere = 4000000;
    }
    if (!stepperPayload.annee_demarrage) {
      stepperPayload.annee_demarrage = 2026;
    }

    let program = null;
    if (dossier.test_id) {
      const test = await TestElegibilite.findByPk(dossier.test_id);
      if (test && test.programmesEligibles) {
        const progs = test.programmesEligibles;
        const firstProgId = Array.isArray(progs) && progs.length > 0
          ? (typeof progs[0] === "object" ? progs[0].id : progs[0])
          : null;
        if (firstProgId) {
          program = await Program.findByPk(firstProgId);
        }
      }
    }
    if (!program) {
      program = await Program.findOne({ where: { has_volets: true } }) || await Program.findOne();
    }
    const mathConfig = program?.math_config || null;

    const projections = financialEngineService.calculateCompleteProjections(stepperPayload, mathConfig);
    if (!rawData.programme_investissement) {
      rawData.programme_investissement = projections.programme_investissement;
    } else {
      if (!rawData.programme_investissement.rubriques || Object.keys(rawData.programme_investissement.rubriques).length === 0) {
        rawData.programme_investissement.rubriques = projections.programme_investissement.rubriques;
      }
      if (!rawData.programme_investissement.planning || Object.keys(rawData.programme_investissement.planning).length === 0) {
        rawData.programme_investissement.planning = projections.programme_investissement.planning;
      }
      if (!rawData.programme_investissement.financement || Object.keys(rawData.programme_investissement.financement).length === 0) {
        rawData.programme_investissement.financement = projections.programme_investissement.financement;
      }
      if (!rawData.programme_investissement.total_mad) {
        rawData.programme_investissement.total_mad = projections.programme_investissement.total_mad;
      }
    }
    if (!hasCpc) {
      rawData.cpc = projections.cpc;
    }
    if (!rawData.impacts_socio_economiques?.ca_global) {
      rawData.impacts_socio_economiques = projections.impacts_socio_economiques;
    }
    if (!rawData.synthese_primes) {
      rawData.synthese_primes = projections.synthese_primes;
    }

    // Persistance automatique en base de données pour synchroniser l'éditeur consultant
    try {
      dossierData.extracted_json = rawData;
      await dossierData.save();
    } catch (saveErr) {
      console.warn("[prepareDossierReportData] Erreur lors de la sauvegarde des projections complétées:", saveErr.message);
    }
  }

  // Enrichissement non destructif avant rendu PDF (rétrocompatibilité dossiers existants)
  const templateData = deepSanitizeArabic(rawData);
  if (!templateData.presentation_generale) templateData.presentation_generale = {};
  if (!templateData.presentation_generale.entreprise) templateData.presentation_generale.entreprise = {};
  if (!templateData.presentation_generale.projet) templateData.presentation_generale.projet = {};

  const tplEnt = templateData.presentation_generale.entreprise;
  const tplProj = templateData.presentation_generale.projet;
  const tplStepper = dossier.stepperInputs
    ? (dossier.stepperInputs.toJSON ? dossier.stepperInputs.toJSON() : dossier.stepperInputs)
    : {};

  const { telephone: repTel, email: repEmail } = extractClientContact(dossier.client);
  if (isBlankOrPlaceholder(tplEnt.representant_telephone)) {
    tplEnt.representant_telephone = repTel;
  }
  if (isBlankOrPlaceholder(tplEnt.representant_email)) {
    tplEnt.representant_email = repEmail;
  }

  if (
    (isBlankOrPlaceholder(tplProj.branche_activite) || tplProj.branche_activite === "Industrie & Services") &&
    (tplStepper.secteur_activite || tplStepper.branche_activite)
  ) {
    const resolvedBranch = resolveDetailedBranch({
      secteurCode: tplStepper.secteur_activite,
      brancheCode: tplStepper.branche_activite,
    });
    tplProj.branche_activite = resolvedBranch.detailedLabel;
    if (isBlankOrPlaceholder(tplEnt.branche_activite) || tplEnt.branche_activite === "Industrie & Services") {
      tplEnt.branche_activite = resolvedBranch.detailedLabel;
    }
  }

  const tplFin = formatFinancingDetails({
    modeFinancement: tplStepper.mode_financement || tplProj.mode_financement,
    partFondsPropres: tplStepper.part_fonds_propres,
    totalCapex: templateData.programme_investissement?.total_mad,
    financementInfo: templateData.programme_investissement?.financement,
  });
  if (isBlankOrPlaceholder(tplProj.mode_financement) || !String(tplProj.mode_financement).includes("%")) {
    tplProj.mode_financement = tplFin.modeLabel;
  }
  if (isBlankOrPlaceholder(tplProj.part_apport)) {
    tplProj.part_apport = tplFin.partApportLabel;
  }
  if (tplProj.banque_partenaire) {
    tplProj.banque_partenaire = formatBankLabel(tplProj.banque_partenaire);
  }
  if (tplEnt.capital_social) {
    tplEnt.capital_social = normalizeCapitalSocial(tplEnt.capital_social);
  }

  // Normalisation dynamique du CA historique selon la date/année de création réelle
  const testForCa = dossier.test_id
    ? await TestElegibilite.findByPk(dossier.test_id, {
        attributes: ["id", "anneeCreation", "chiffreAffaires"],
      })
    : null;
  const caSummary = buildHistoricalCaSummary({
    dateCreation: tplEnt.date_creation,
    anneeCreation: testForCa?.anneeCreation,
    testChiffreAffaires: testForCa?.chiffreAffaires,
    caHistorique: tplEnt.ca_historique,
    preferExisting: true,
  });
  tplEnt.ca_historique = caSummary.caHistorique;
  tplEnt.ca_historique_display = caSummary.display;

  if (isBlankOrPlaceholder(tplProj.description)) {
    const narrDesc =
      templateData.narrative_report?.presentation_projet ||
      templateData.argumentaires?.presentation_projet;
    tplProj.description = !isBlankOrPlaceholder(narrDesc)
      ? narrDesc
      : `Projet d'investissement porté par ${tplEnt.nom || "l'entreprise"} dans la branche ${tplProj.branche_activite || "concernée"}, implanté dans la région ${tplProj.region || tplStepper.region_id || "Maroc"}.`;
  }

  // Option 1 (#6) : masquer la ligne emplois indirects dans le PDF tant qu'aucun emploi indirect (> 0) n'a été décidé par le cabinet
  if (templateData.impacts_socio_economiques && typeof templateData.impacts_socio_economiques === "object") {
    const imp = templateData.impacts_socio_economiques;
    const directScalar = Number(imp.emplois_indirects) || 0;
    const matrixTotal = Number(imp.indirects?.total) || 0;
    const anyYearPositive =
      imp.indirects && typeof imp.indirects === "object"
        ? Object.values(imp.indirects).some((v) => (Number(v) || 0) > 0)
        : false;
    imp.has_emplois_indirects = directScalar > 0 || matrixTotal > 0 || anyYearPositive;
  }

  formatFinancialDataForPdf(templateData);

  const htmlContent = template(templateData);

  return {
    dossier,
    dossierData,
    templateData,
    htmlContent,
  };
};

const pdfWorkerPool = require("../utils/pdfWorkerPool");

/**
 * Fonction utilitaire exportable pour la génération interne de PDF (Puppeteer / Handlebars)
 * Encadrée par un worker pool de concurrence et des limites strictes de mémoire Chromium.
 * @param {number|string} dossierId
 * @param {object} options { is_draft_volet_1: boolean }
 * @returns {Promise<{ document: Document, pdfUrl: string, filePath: string, dossier: Dossier }>}
 */
const generatePdfInternal = async (dossierId, options = { is_draft_volet_1: false }) => {
  const numericDossierId = parseInt(dossierId, 10);
  if (isNaN(numericDossierId) || numericDossierId <= 0) {
    throw new Error("ID de dossier invalide.");
  }

  const { dossier, htmlContent } = await prepareDossierReportData(numericDossierId, options);

  // Configuration durcie pour environnement VPS avec contraintes de mémoire strictes
  const maxMemoryMb = Math.min(Math.max(128, parseInt(process.env.PUPPETEER_MAX_MEMORY_MB, 10) || 256), 512);
  const pdfOptions = {
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: "0px", bottom: "0px", left: "0px", right: "0px" },
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage", // Évite les crashs OOM sur /dev/shm (crucial sur VPS et conteneurs)
      "--disable-gpu", // Désactive l'accélération matérielle inutile sur serveur sans écran
      "--no-zygote", // Économise la mémoire des processus doublons
      `--js-flags=--max-old-space-size=${maxMemoryMb}`, // Limite stricte de mémoire heap V8 (256 Mo par défaut)
      "--disable-javascript", // F6: Neutralise l'exécution de tout script arbitraire dans les templates PDF
      "--blink-settings=scriptEnabled=false", // F6 Hardening: Désactive l'exécution JavaScript au niveau du moteur Blink (Chromium moderne)
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-sync",
      "--disable-translate",
      "--mute-audio",
      "--no-first-run",
      "--safebrowsing-disable-auto-update",
    ],
  };
  const file = { content: htmlContent };

  const fileName = `Rapport_Investissement_${numericDossierId}_${Date.now()}.pdf`;
  const relativePath = path.join("uploads", "reports", fileName);
  const baseUploads = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(__dirname, "..", "uploads");
  const reportsDir = path.join(baseUploads, "reports");
  const absolutePath = path.join(reportsDir, fileName);

  // S'assurer que le dossier existe
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  // Exécution régulée via la file d'attente (Worker Pool) pour empêcher l'épuisement RAM du VPS
  const pdfBuffer = await pdfWorkerPool.enqueue(async () => {
    return html_to_pdf.generatePdf(file, pdfOptions);
  });

  fs.writeFileSync(absolutePath, pdfBuffer);

  // Enregistrer le document en DB
  let newDocument = null;
  try {
    newDocument = await Document.create({
      dossier_id: numericDossierId,
      uploader_id: dossier.client_id || 1,
      original_name: fileName,
      filename: fileName,
      mime_type: "application/pdf",
      file_size: pdfBuffer.length,
      file_path: relativePath.replace(/\\/g, "/"),
      doc_category: "DELIVERABLE_PDF",
    });
  } catch (docErr) {
    console.warn("[generatePdfInternal] Échec lors de la création du document en DB:", docErr?.message || docErr);
  }

  // Passer le dossier à DELIVERED
  dossier.status = "DELIVERED";
  dossier.current_step_progress = 4;
  await dossier.save();

  const pdfUrl = `/${relativePath.replace(/\\/g, "/")}`;

  return {
    document: newDocument,
    pdfUrl,
    filePath: absolutePath,
    dossier,
  };
};

module.exports = {
  prepareDossierReportData,
  generatePdfInternal,
  pdfWorkerPool,
};
