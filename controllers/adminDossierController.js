const fs = require("fs");
const path = require("path");
const handlebars = require("handlebars");
const nodemailer = require("nodemailer");
const { Op } = require("sequelize");
const { sequelize } = require("../config/db");

const Dossier = require("../models/Dossier");
const User = require("../models/User");
const Document = require("../models/Document");
const DocumentRequirement = require("../models/DocumentRequirement");
const DossierData = require("../models/DossierData");
const DossierRequest = require("../models/DossierRequest");
const DocumentType = require("../models/DocumentType");
const Admin = require("../models/Admin");
const RequestMessage = require("../models/RequestMessage");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const Program = require("../models/Program");
const TestElegibilite = require("../models/TestElegibilite");
const financialEngineService = require("../services/financialEngineService");

const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");
const html_to_pdf = require("html-pdf-node");

// Configuration du transporteur Nodemailer pour les transactions
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: parseInt(process.env.SMTP_PORT, 10) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

// 1. GET /api/admin/dossiers : Liste paginée des dossiers avec filtres
exports.getDossiers = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const offset = (page - 1) * limit;

  const { status, plan_type, search } = req.query;

  const whereClause = {};
  if (status) {
    whereClause.status = status;
  }
  if (plan_type) {
    whereClause.plan_type = plan_type;
  }

  if (req.user && req.user.role === "Consultant") {
    whereClause.consultant_id = req.user.id;
  }

  const userWhereClause = {};
  if (search) {
    userWhereClause[Op.or] = [
      { nom: { [Op.like]: `%${search}%` } },
      { prenom: { [Op.like]: `%${search}%` } },
      { email: { [Op.like]: `%${search}%` } },
      { nomEntreprise: { [Op.like]: `%${search}%` } },
    ];
  }

  const { count, rows: dossiers } = await Dossier.findAndCountAll({
    where: whereClause,
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "nom", "prenom", "email", "telephones", "nomEntreprise"],
        where: Object.keys(userWhereClause).length > 0 ? userWhereClause : undefined,
      },
      {
        model: DossierData,
        as: "dossierData",
        attributes: ["id", "is_validated_by_consultant", "updatedAt"],
      },
    ],
    order: [["createdAt", "DESC"]],
    limit,
    offset,
    distinct: true,
  });

  return api.ok(res, {
    total: count,
    page,
    totalPages: Math.ceil(count / limit),
    dossiers: dossiers.map((d) => d.toJSON()),
  });
});

// 2. GET /api/admin/dossiers/:dossierId : Vue 360° complète d'un dossier
exports.getDossierById = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "nom", "prenom", "email", "telephones", "nomEntreprise"],
      },
      {
        model: Document,
        as: "documents",
      },
      {
        model: DocumentRequirement,
        as: "requirements",
        include: [{ model: Document, as: "uploadedDocument" }],
      },
      {
        model: DossierData,
        as: "dossierData",
      },
      {
        model: DossierRequest,
        as: "dossierRequests",
        include: [
          {
            model: RequestMessage,
            as: "messages",
          },
          {
            model: DocumentType,
            as: "documentType",
            attributes: ["id", "name"],
          },
        ],
      },
    ],
    order: [
      [{ model: DocumentRequirement, as: "requirements" }, "id", "ASC"],
      [{ model: DossierRequest, as: "dossierRequests" }, "createdAt", "DESC"],
      [
        { model: DossierRequest, as: "dossierRequests" },
        { model: RequestMessage, as: "messages" },
        "createdAt",
        "ASC",
      ],
    ],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  return api.ok(res, dossier.toJSON());
});

// 3. GET /api/admin/dossiers/:dossierId/render-report : Rendu HTML Handlebars (Directive 1 : Format wrapper API)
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

/**
 * Prépare et consolide les données du rapport d'investissement
 * Calcule automatiquement les projections financières si absentes et persiste en base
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

  const dossierData = await DossierData.findOne({
    where: { dossier_id: numericDossierId },
  });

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

  const templateData = deepSanitizeArabic(rawData);
  const htmlContent = template(templateData);

  return {
    dossier,
    dossierData,
    templateData,
    htmlContent,
  };
};

// 3. GET /api/admin/dossiers/:dossierId/render-report : Rendu HTML Handlebars (Directive 1 : Format wrapper API)
exports.renderDossierReport = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const { dossier, htmlContent } = await prepareDossierReportData(dossierId, {
    is_draft_volet_1: false,
  });

  if (dossier && req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  // Directive 1 : Envelopper la réponse dans le format standardisé API { success: true, data: { htmlContent } }
  return api.ok(res, {
    htmlContent,
  });
});

/**
 * Fonction utilitaire exportable pour la génération interne de PDF (Puppeteer / Handlebars)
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

  // Préparer les options pour html-pdf-node (Puppeteer)
  const pdfOptions = {
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: "0px", bottom: "0px", left: "0px", right: "0px" },
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  };
  const file = { content: htmlContent };

  const fileName = `Rapport_Investissement_${numericDossierId}_${Date.now()}.pdf`;
  const relativePath = path.join("uploads", "reports", fileName);
  const absolutePath = path.join(__dirname, "..", relativePath);

  // S'assurer que le dossier existe
  const reportsDir = path.join(__dirname, "..", "uploads", "reports");
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  const pdfBuffer = await html_to_pdf.generatePdf(file, pdfOptions);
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

// 3.5 POST /api/admin/dossiers/:dossierId/generate-pdf : Génération PDF et livraison
exports.generatePdfReport = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  try {
    const result = await generatePdfInternal(dossierId, {
      is_draft_volet_1: dossier.plan_type === "PLAN_1",
    });

    return api.ok(res, {
      message: "PDF généré avec succès.",
      document: result.document,
      pdfUrl: result.pdfUrl,
      dossierStatus: result.dossier.status,
    });
  } catch (error) {
    console.error("Erreur génération PDF:", error);
    return api.error(res, error.message || "Erreur lors de la génération du PDF.", 500);
  }
});

// 3.6 POST /api/admin/dossiers/:dossierId/retry-pdf : Relance manuelle de la génération PDF en échec
exports.retryPdfGeneration = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  if (dossier.status !== "GENERATION_FAILED") {
    return api.error(
      res,
      `Action réservée aux dossiers ayant échoué (statut actuel: '${dossier.status}').`,
      400
    );
  }

  try {
    const isDraftVolet1 = dossier.plan_type === "PLAN_1";
    const result = await generatePdfInternal(dossierId, {
      is_draft_volet_1: isDraftVolet1,
    });

    // Émettre les événements socket
    const io = req.app.get("io");
    if (io) {
      io.emit("dossier:delivered", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
        documentId: result.document?.id,
      });
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
        status: dossier.status,
      });
    }

    // Envoi de notification email au client
    try {
      const clientEmail = dossier.client?.email;
      if (clientEmail) {
        const emailHtml = `
          <div style="font-family: Arial, sans-serif; color: #1e293b;">
            <h2 style="color: #1e3a8a;">Votre Rapport d'Investissement est Prêt ! 🎉</h2>
            <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
            <p>Votre dossier d'investissement (#${dossier.id}) a été généré avec succès suite à la reprise de traitement.</p>
            <p>Vous pouvez dès à présent télécharger votre rapport directement depuis votre espace client.</p>
            <hr/>
            <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
          </div>
        `;
        await transporter.sendMail({
          from: process.env.FROM_EMAIL,
          to: clientEmail,
          subject: `[masubvention.ma] Votre Rapport d'Investissement #${dossier.id} est disponible !`,
          html: emailHtml,
        });
      }
    } catch (mailErr) {
      console.warn("[retryPdfGeneration] Notification email non bloquante:", mailErr?.message);
    }

    // Log d'activité
    await logActivity(req, {
      type: "dossier_pdf_retried",
      title: "Génération PDF relancée",
      message: `La génération du PDF pour le dossier #${dossier.id} a été relancée avec succès par l'administrateur.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: String(req.user.id), type: req.user.role },
    });

    return api.ok(res, {
      message: "Génération PDF relancée et terminée avec succès.",
      document: result.document,
      pdfUrl: result.pdfUrl,
      dossierStatus: result.dossier.status,
    });
  } catch (error) {
    console.error("[retryPdfGeneration] Échec lors de la réévaluation PDF:", error);
    dossier.status = "GENERATION_FAILED";
    await dossier.save();

    return api.error(
      res,
      `Nouvel échec de génération PDF: ${error.message}`,
      500
    );
  }
});

exports.generatePdfInternal = generatePdfInternal;

// 4. PUT /api/admin/dossiers/:dossierId/data : Édition manuelle du JSON structuré par le consultant
exports.updateDossierData = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const { extracted_json } = req.body;

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  if (!extracted_json || typeof extracted_json !== "object") {
    return api.error(res, "Données JSON invalides fournies.", 400);
  }

  let dossierData = await DossierData.findOne({
    where: { dossier_id: dossierId },
  });

  if (dossierData) {
    dossierData.extracted_json = extracted_json;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: dossierId,
      extracted_json,
      is_validated_by_consultant: false,
    });
  }

  await logActivity(req, {
    type: "dossier_data_updated",
    title: "Données du rapport d'investissement modifiées",
    message: `Le consultant (ID #${req.user?.id || req.admin?.id}) a mis à jour les données JSON du dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Données du dossier mises à jour avec succès par le consultant.",
    dossierData,
  });
});

// 4.5 PUT /api/admin/dossiers/:dossierId/recalculate : Recalcul dynamique des projections financières
exports.recalculateDossierFinancials = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  // 1. Récupération du dossier avec ses relations clés
  const dossier = await Dossier.findByPk(dossierId, {
    include: [
      { model: TpmeStepperInput, as: "stepperInputs" },
      { model: DossierData, as: "dossierData" },
      { model: TestElegibilite, as: "testElegibilite" },
    ],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  // Contrôle d'accès consultant
  if (
    req.user &&
    req.user.role === "Consultant" &&
    String(dossier.consultant_id) !== String(req.user.id)
  ) {
    return api.error(
      res,
      "Accès refusé : ce dossier ne vous est pas assigné.",
      403
    );
  }

  // 2. Recherche du Programme et de son math_config
  let program = null;

  if (req.body.program_id) {
    program = await Program.findByPk(req.body.program_id);
  }

  if (!program && dossier.testElegibilite?.programmesEligibles) {
    const progs = dossier.testElegibilite.programmesEligibles;
    let firstProgId = null;
    if (Array.isArray(progs) && progs.length > 0) {
      firstProgId = typeof progs[0] === "object" ? progs[0].id : progs[0];
    }
    if (firstProgId) {
      program = await Program.findByPk(firstProgId);
    }
  }

  if (!program) {
    program = await Program.findOne({
      where: { has_volets: true },
    });
  }

  if (!program) {
    program = await Program.findOne();
  }

  const mathConfig = program?.math_config || null;

  // 3. Récupération et fusion des stepperInputs avec les surcharges de req.body
  let stepperInputs = dossier.stepperInputs;

  if (!stepperInputs) {
    // Initialisation si inexistant
    const initialData = {
      dossier_id: dossierId,
      region_id: req.body.region_id || "Casablanca-Settat",
      province_id: req.body.province_id || "Casablanca",
      adresse_projet: req.body.adresse_projet || "N/A",
      gps_coordinates: req.body.gps_coordinates || "N/A",
      regime_foncier: req.body.regime_foncier || "ACQUISITION",
      nature_projet: req.body.nature_projet || "CREATION",
      secteur_activite: req.body.secteur_activite || "IND-AUTO",
      branche_activite: req.body.branche_activite || "MANUF-19",
      emplois_directs: req.body.emplois_directs !== undefined ? parseInt(req.body.emplois_directs, 10) : 1,
      is_activite_prioritaire: !!(req.body.is_activite_prioritaire ?? req.body.is_eco_transition),
      banque_partenaire: req.body.banque_partenaire || "AWB",
      capex_etudes: req.body.capex_etudes || 0,
      capex_foncier: req.body.capex_foncier || 0,
      capex_immeuble: req.body.capex_immeuble || 0,
      capex_amenagement: req.body.capex_amenagement || 0,
      capex_materiel: req.body.capex_materiel || 0,
      capex_divers: req.body.capex_divers || 0,
      mode_financement: req.body.mode_financement || "100_FONDS_PROPRES",
      part_fonds_propres: req.body.part_fonds_propres !== undefined ? req.body.part_fonds_propres : 100,
      montant_dette: req.body.montant_dette || 0,
      annee_demarrage: req.body.annee_demarrage || 2026,
      ca_cible_croisiere: req.body.ca_cible_croisiere || 0,
      profil_montee_charge: req.body.profil_montee_charge || "STANDARD",
      ratio_cogs: req.body.ratio_cogs !== undefined ? req.body.ratio_cogs : 25,
      salaire_moyen_brut: req.body.salaire_moyen_brut || 0,
      part_export: req.body.part_export || 0,
      dette_taux: req.body.dette_taux !== undefined ? req.body.dette_taux : null,
      dette_duree: req.body.dette_duree !== undefined ? req.body.dette_duree : null,
    };
    stepperInputs = await TpmeStepperInput.create(initialData);
  } else {
    // Mise à jour si des surcharges sont envoyées
    const modifiableFields = [
      "region_id", "province_id", "adresse_projet", "gps_coordinates",
      "regime_foncier", "titre_foncier", "nature_projet", "secteur_activite",
      "branche_activite", "emplois_directs", "is_activite_prioritaire", "banque_partenaire",
      "capex_etudes", "capex_foncier", "capex_immeuble", "capex_amenagement",
      "capex_materiel", "capex_divers", "mode_financement", "part_fonds_propres",
      "montant_dette", "annee_demarrage", "ca_cible_croisiere", "profil_montee_charge",
      "ratio_cogs", "salaire_moyen_brut", "part_export", "dette_taux", "dette_duree"
    ];

    let hasChanges = false;
    for (const field of modifiableFields) {
      if (req.body[field] !== undefined) {
        stepperInputs[field] = req.body[field];
        hasChanges = true;
      }
    }

    if (hasChanges) {
      await stepperInputs.save();
    }
  }

  // 4. Exécution du moteur financier déterministe
  const inputsPayload = stepperInputs.toJSON ? stepperInputs.toJSON() : stepperInputs;
  const financialResults = financialEngineService.calculateFinancialPlan(inputsPayload, mathConfig);

  // 5. Persistance dans DossierData (extracted_json) et marquage is_edited_by_consultant
  let dossierData = dossier.dossierData;
  if (!dossierData) {
    dossierData = await DossierData.findOne({
      where: { dossier_id: dossierId },
    });
  }

  const currentJson = dossierData?.extracted_json ? { ...dossierData.extracted_json } : {};

  currentJson.programme_investissement = financialResults.programme_investissement;
  currentJson.cpc = financialResults.cpc;
  currentJson.impacts_socio_economiques = financialResults.impacts_socio_economiques;
  currentJson.synthese_primes = financialResults.synthese_primes;

  // Synchronisation contextuelle de presentation_generale
  if (currentJson.presentation_generale?.projet) {
    const proj = currentJson.presentation_generale.projet;
    if (stepperInputs.adresse_projet) proj.lieu_realisation = stepperInputs.adresse_projet;
    if (stepperInputs.region_id) proj.region = stepperInputs.region_id;
    if (stepperInputs.gps_coordinates) proj.coordonnees_gps = stepperInputs.gps_coordinates;
    if (stepperInputs.banque_partenaire) proj.banque_partenaire = stepperInputs.banque_partenaire;
    if (stepperInputs.mode_financement) proj.mode_financement = stepperInputs.mode_financement;
  }

  if (dossierData) {
    dossierData.extracted_json = currentJson;
    dossierData.is_edited_by_consultant = true;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: dossierId,
      extracted_json: currentJson,
      is_validated_by_consultant: false,
      is_edited_by_consultant: true,
    });
  }

  // 6. Journalisation de l'activité
  await logActivity(req, {
    type: "dossier_financials_recalculated",
    title: "Projections financières recalculées",
    message: `Le consultant (ID #${req.user?.id || req.admin?.id}) a recalculé les projections financières du dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  // 7. Réponse normalisée
  return api.ok(res, {
    message: "Projections financières recalculées avec succès.",
    extracted_json: dossierData.extracted_json,
  });
});

// 5. POST /api/admin/dossiers/:dossierId/requests : Demande d'information/fichier (Plan 2)
exports.createDossierRequest = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { message, input_type, importance, document_type_id } = req.body; // 'FILE' ou 'TEXT'

  if (!message || !input_type) {
    return res.status(400).json({
      success: false,
      message: "message et input_type sont requis.",
    });
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return res.status(404).json({ success: false, message: "Dossier non trouvé." });
  }

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return res.status(403).json({ success: false, message: "Accès refusé : ce dossier ne vous est pas assigné." });
  }

  if (dossier.plan_type !== "PLAN_2") {
    return res.status(403).json({
      success: false,
      message: "Les requêtes dynamiques sont réservées au Plan 2.",
    });
  }

  let finalDocTypeId = null;
  let finalMessage = message.trim();

  // Si c'est une demande de fichier, valider strictement qu'elle provient des types de documents configurés (/document-types)
  if (input_type === "FILE") {
    let docType = null;
    if (document_type_id) {
      docType = await DocumentType.findByPk(document_type_id);
    }
    if (!docType && message) {
      docType = await DocumentType.findOne({ where: { name: message.trim() } });
    }

    if (!docType || !docType.is_active) {
      return res.status(400).json({
        success: false,
        message: "Type de document non autorisé ou inactif. Seuls les types de documents configurés dans la gestion des documents sont autorisés.",
      });
    }

    finalDocTypeId = docType.id;
    finalMessage = docType.name;
  }

  const request = await DossierRequest.create({
    dossier_id: dossierId,
    document_type_id: finalDocTypeId,
    creator_type: "CONSULTANT",
    message: finalMessage,
    input_type,
    importance: importance || "OBLIGATOIRE",
    status: "PENDING",
  });

  await RequestMessage.create({
    request_id: request.id,
    sender_type: "CONSULTANT",
    message: finalMessage,
  });

  const requestWithMessages = await DossierRequest.findByPk(request.id, {
    include: [
      { model: RequestMessage, as: "messages" },
      { model: DocumentType, as: "documentType", attributes: ["id", "name"] },
    ],
  });

  return res.status(201).json({ success: true, request: requestWithMessages });
});

// 5.b POST /api/admin/dossiers/:dossierId/requests/:requestId/reply : Répondre à une requête existante
exports.replyToRequest = asyncHandler(async (req, res) => {
  const { dossierId, requestId } = req.params;
  const { message } = req.body;
  const file = req.file;

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return res.status(404).json({ success: false, message: "Dossier introuvable." });

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return res.status(403).json({ success: false, message: "Accès refusé : ce dossier ne vous est pas assigné." });
  }

  const request = await DossierRequest.findOne({ where: { id: requestId, dossier_id: dossierId } });
  if (!request) return res.status(404).json({ success: false, message: "Requête introuvable." });

  // Rouvrir la requête si elle était clôturée
  if (request.status === "RESOLVED") {
    request.status = "PENDING";
    await request.save();
  }

  const newMessage = await RequestMessage.create({
    request_id: request.id,
    sender_type: "CONSULTANT",
    message: message ? message.trim() : null,
    attachment_url: file ? file.filename : null,
  });

  return res.status(201).json({ success: true, data: newMessage });
});

// 5.c PUT /api/admin/dossiers/:dossierId/requests/:requestId/resolve : Clôturer une requête
exports.resolveRequest = asyncHandler(async (req, res) => {
  const { dossierId, requestId } = req.params;

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return res.status(404).json({ success: false, message: "Dossier introuvable." });

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return res.status(403).json({ success: false, message: "Accès refusé : ce dossier ne vous est pas assigné." });
  }

  const request = await DossierRequest.findOne({ where: { id: requestId, dossier_id: dossierId } });
  if (!request) return res.status(404).json({ success: false, message: "Requête introuvable." });

  request.status = "RESOLVED";
  await request.save();

  return res.status(200).json({ success: true, message: "Requête résolue.", data: request });
});

// 6. POST /api/admin/dossiers/:dossierId/return-to-client : Bascule FSM AWAITING_CLIENT_INFO (Directive 2 : Transaction Sécurisée)
exports.returnToClient = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const t = await sequelize.transaction();

  try {
    const dossier = await Dossier.findByPk(dossierId, {
      include: [{ model: User, as: "client" }],
      transaction: t,
    });

    if (!dossier) {
      await t.rollback();
      return api.error(res, "Dossier introuvable.", 404);
    }

    if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
      await t.rollback();
      return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
    }

    const pendingRequests = await DossierRequest.findAll({
      where: {
        dossier_id: dossierId,
        status: "PENDING",
      },
      transaction: t,
    });

    if (!pendingRequests || pendingRequests.length === 0) {
      await t.rollback();
      return api.error(
        res,
        "Veuillez créer au moins une demande complémentaire avant de renvoyer le dossier au client.",
        400
      );
    }

    // Bascule FSM
    dossier.status = "AWAITING_CLIENT_INFO";
    await dossier.save({ transaction: t });

    // Envoi d'email sous transaction (Lève une exception si SMTP échoue pour déclencher le rollback)
    const clientEmail = dossier.client?.email;
    if (clientEmail) {
      const itemsList = pendingRequests
        .map((r) => `<li><strong>[${r.input_type}]</strong> ${r.message}</li>`)
        .join("");

      const emailHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e293b;">
          <h2>Action requise sur votre dossier masubvention.ma (#${dossier.id})</h2>
          <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
          <p>Votre consultant réviseur a examiné votre dossier d'investissement et nécessite des précisions ou pièces complémentaires :</p>
          <ul>${itemsList}</ul>
          <p>Veuillez vous connecter à votre espace client pour répondre à ces demandes afin de poursuivre l'instruction.</p>
          <hr/>
          <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
        </div>
      `;

      await transporter.sendMail({
        from: process.env.FROM_EMAIL,
        to: clientEmail,
        subject: `[masubvention.ma] Action requise pour votre dossier #${dossier.id}`,
        html: emailHtml,
      });
    }

    await t.commit();

    // Émission socket.io post-commit
    const io = req.app.get("io");
    if (io) {
      io.emit("dossier:returned_to_client", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
      });
    }

    return api.ok(res, {
      message: "Dossier renvoyé au client avec succès. Notification envoyée.",
      dossier,
    });
  } catch (error) {
    await t.rollback();
    console.error("[Transaction Error] returnToClient a échoué:", error);
    return api.error(
      res,
      `Échec du renvoi au client (Email non délivré): ${error.message}`,
      500
    );
  }
});

// 7. POST /api/admin/dossiers/:dossierId/validate : Clôture FSM, Génération du PDF & Bascule à DELIVERED
exports.validateDossier = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  const dossierData = await DossierData.findOne({
    where: { dossier_id: dossierId },
  });

  if (!dossierData || !dossierData.extracted_json) {
    return api.error(
      res,
      "Impossible de valider un dossier dont le rapport d'investissement n'a pas été initialisé.",
      400
    );
  }

  // 1. Génération interne automatique du livrable PDF et persistance en base de données
  let pdfResult;
  try {
    pdfResult = await generatePdfInternal(dossierId, {
      is_draft_volet_1: dossier.plan_type === "PLAN_1",
    });
  } catch (pdfErr) {
    console.error("[validateDossier] Erreur lors de la génération du PDF:", pdfErr);
    return api.error(
      res,
      `Échec de la génération automatique du PDF de livrable: ${pdfErr.message}`,
      500
    );
  }

  // 2. Bascule FSM vers DELIVERED & Validation
  dossier.status = "DELIVERED";
  dossier.current_step_progress = 4;
  await dossier.save();

  dossierData.is_validated_by_consultant = true;
  await dossierData.save();

  // 3. Envoi d'email de confirmation au client
  const clientEmail = dossier.client?.email;
  if (clientEmail) {
    try {
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e293b;">
          <h2 style="color: #1e3a8a;">Votre Rapport d'Investissement est Prêt ! 🎉</h2>
          <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
          <p>Excellente nouvelle ! Votre dossier d'investissement (#${dossier.id}) a été validé et finalisé par nos consultants experts.</p>
          <p>Vous pouvez dès à présent télécharger votre rapport officiel au format PDF directement depuis votre tableau de bord client.</p>
          <hr/>
          <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
        </div>
      `;

      await transporter.sendMail({
        from: process.env.FROM_EMAIL,
        to: clientEmail,
        subject: `[masubvention.ma] Votre Rapport d'Investissement #${dossier.id} est disponible !`,
        html: emailHtml,
      });
    } catch (mailErr) {
      console.warn("[validateDossier] Avertissement: échec envoi email client:", mailErr.message);
    }
  }

  // 4. Émission socket.io post-livraison
  const io = req.app.get("io");
  if (io) {
    io.emit("dossier:delivered", {
      dossierId: dossier.id,
      clientId: dossier.client_id,
      status: dossier.status,
    });
  }

  return api.ok(res, {
    message: "Dossier validé et PDF généré avec succès. Le livrable final est mis à disposition du client.",
    dossier,
    document: pdfResult.document,
    pdfUrl: pdfResult.pdfUrl,
  });
});

// 8. PUT /api/admin/dossiers/:dossierId/assign : Assigner un consultant au dossier
exports.assignDossier = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const { consultant_id } = req.body;

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  // Seul un Administrateur peut assigner un consultant
  if (req.user && req.user.role !== "Administrateur") {
    return api.error(res, "Accès refusé : Seuls les administrateurs peuvent assigner des dossiers.", 403);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (consultant_id) {
    const consultant = await Admin.findByPk(consultant_id);
    if (!consultant) return api.error(res, "Consultant introuvable.", 404);
    if (consultant.role !== "Consultant" && consultant.role !== "Administrateur") {
      return api.error(res, "L'utilisateur spécifié n'est pas un consultant valide.", 400);
    }
    dossier.consultant_id = consultant_id;
  } else {
    dossier.consultant_id = null;
  }

  await dossier.save();

  await logActivity(req, {
    type: "dossier_assigned",
    title: "Dossier assigné",
    message: `Le dossier #${dossierId} a été assigné au consultant #${consultant_id || 'Aucun'}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Dossier assigné avec succès.",
    dossier,
  });
});
