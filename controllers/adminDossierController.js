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
const dossierPipelineService = require("../services/dossierPipelineService");

const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");
const html_to_pdf = require("html-pdf-node");
const axios = require("axios");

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
        model: TpmeStepperInput,
        as: "stepperInputs",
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

  // Auto-initialisation défensive si les données d'instruction ne sont pas encore calculées
  if ((!dossier.dossierData || !dossier.dossierData.extracted_json) && dossier.status !== "PLAN_SELECTION") {
    try {
      const initializedData = await dossierPipelineService.ensureDossierDataInitialized(dossierId);
      if (initializedData) {
        dossier.setDataValue("dossierData", initializedData);
      }
    } catch (initErr) {
      console.warn("[getDossierById] Auto-initialisation DossierData avertissement:", initErr.message);
    }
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

// 9. POST /api/admin/dossiers/:dossierId/fast-track-deliver : Expédition rapide 1-clic pour Plan 1
exports.fastTrackDeliver = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });

  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  // 1. Génération interne automatique du livrable PDF
  let pdfResult;
  try {
    pdfResult = await generatePdfInternal(dossierId, {
      is_draft_volet_1: true,
    });
  } catch (pdfErr) {
    console.error("[fastTrackDeliver] Erreur génération PDF:", pdfErr);
    return api.error(res, `Échec génération rapide: ${pdfErr.message}`, 500);
  }

  // 2. Bascule FSM vers DELIVERED
  dossier.status = "DELIVERED";
  dossier.current_step_progress = 4;
  await dossier.save();

  // 3. Email client
  const clientEmail = dossier.client?.email;
  if (clientEmail) {
    try {
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e293b;">
          <h2 style="color: #1e3a8a;">Votre Livrable Fast-Track est disponible ! ⚡</h2>
          <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
          <p>Votre rapport d'éligibilité et d'investissement (#${dossier.id}) a été généré avec succès.</p>
          <p>Vous pouvez dès à présent le télécharger directement depuis votre espace personnel.</p>
          <hr/>
          <small>Équipe masubvention.ma © 2026</small>
        </div>
      `;
      await transporter.sendMail({
        from: process.env.FROM_EMAIL,
        to: clientEmail,
        subject: `[masubvention.ma] Votre Livrable #${dossier.id} est prêt !`,
        html: emailHtml,
      });
    } catch (mailErr) {
      console.warn("[fastTrackDeliver] Notification email échouée:", mailErr.message);
    }
  }

  // 4. Émission Socket.IO
  const io = req.app.get("io");
  if (io) {
    io.emit("dossier:delivered", {
      dossierId: dossier.id,
      clientId: dossier.client_id,
      status: dossier.status,
    });
  }

  await logActivity(req, {
    type: "dossier_fast_track_delivered",
    title: "Livrable Fast-Track expédié",
    message: `Livrable Plan 1 généré et expédié au client en 1 clic pour le dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Livrable généré et expédié au client avec succès.",
    dossier,
    document: pdfResult.document,
    pdfUrl: pdfResult.pdfUrl,
  });
});

// 10. PUT /api/admin/dossiers/:dossierId/stepper-update : Sauvegarde ou édition du Stepper par le consultant
exports.consultantSaveStepper = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  // 1. Parsing sécurisé de stepperData (JSON string ou object)
  let stepperData = req.body.stepperData;
  if (typeof stepperData === "string") {
    try {
      stepperData = JSON.parse(stepperData);
    } catch (e) {
      return api.error(res, "Format JSON de stepperData invalide.", 400);
    }
  }

  if (!stepperData || typeof stepperData !== "object") {
    return api.error(res, "Données du stepper requises.", 400);
  }

  // 2. Parsing de referencedFiles (sélection de documents client déjà existants)
  let referencedFiles = req.body.referencedFiles || {};
  if (typeof referencedFiles === "string") {
    try {
      referencedFiles = JSON.parse(referencedFiles);
    } catch (e) {
      referencedFiles = {};
    }
  }

  const autoAdvance = req.body.autoAdvance === true || req.body.autoAdvance === "true";
  const triggerMlops = req.body.triggerMlops === true || req.body.triggerMlops === "true" || autoAdvance;

  // 3. Persistance dans TpmeStepperInput
  let stepperInputRecord = await TpmeStepperInput.findOne({
    where: { dossier_id: dossierId },
  });

  if (stepperInputRecord) {
    await stepperInputRecord.update(stepperData);
  } else {
    stepperInputRecord = await TpmeStepperInput.create({
      dossier_id: dossierId,
      ...stepperData,
    });
  }

  // 4. Gestion des fichiers téléversés directement par le consultant
  const uploadedFiscale = req.files?.file_fiscale?.[0];
  const uploadedRC = req.files?.file_rc?.[0];
  const uploadedCNSS = req.files?.file_cnss?.[0];

  const saveOrLinkDocument = async (fileObj, label) => {
    if (!fileObj) return null;
    const cleanPath = fileObj.path ? (
      fileObj.path.replace(/\\/g, "/").indexOf("uploads/") !== -1
        ? fileObj.path.replace(/\\/g, "/").substring(fileObj.path.replace(/\\/g, "/").indexOf("uploads/"))
        : fileObj.path.replace(/\\/g, "/")
    ) : "";

    const doc = await Document.create({
      dossier_id: dossierId,
      filename: fileObj.filename,
      original_name: fileObj.originalname,
      mime_type: fileObj.mimetype,
      file_size: fileObj.size,
      file_path: cleanPath,
      uploader_id: req.user?.id || req.admin?.id || dossier.client_id || 1,
    });

    let reqItem = await DocumentRequirement.findOne({
      where: { dossier_id: dossierId, label },
    });

    if (reqItem) {
      reqItem.uploaded_document_id = doc.id;
      reqItem.status = "UPLOADED";
      reqItem.is_required = true;
      await reqItem.save();
    } else {
      await DocumentRequirement.create({
        dossier_id: dossierId,
        label,
        is_required: true,
        status: "UPLOADED",
        uploaded_document_id: doc.id,
      });
    }

    return doc;
  };

  let docFiscale = uploadedFiscale ? await saveOrLinkDocument(uploadedFiscale, "Attestation de Régularité Fiscale") : null;
  let docRC = uploadedRC ? await saveOrLinkDocument(uploadedRC, "Registre de Commerce (RC)") : null;
  let docCNSS = uploadedCNSS ? await saveOrLinkDocument(uploadedCNSS, "Attestation d'Affiliation CNSS") : null;

  // 5. Gestion des fichiers référencés parmi les documents déjà fournis par le client
  const linkReferencedFile = async (refInfo, label) => {
    if (!refInfo) return null;
    let targetDoc = null;

    if (refInfo.type === "document" && refInfo.id) {
      targetDoc = await Document.findOne({ where: { id: refInfo.id, dossier_id: dossierId } });
    } else if (refInfo.filename) {
      targetDoc = await Document.findOne({ where: { filename: refInfo.filename, dossier_id: dossierId } });
      if (!targetDoc) {
        const fullFilePath = path.join(__dirname, "..", "uploads", "dossiers", String(dossierId), refInfo.filename);
        let stats = null;
        try {
          stats = fs.statSync(fullFilePath);
        } catch (e) {}

        targetDoc = await Document.create({
          dossier_id: dossierId,
          filename: refInfo.filename,
          original_name: refInfo.original_name || refInfo.filename,
          mime_type: "application/pdf",
          file_size: stats ? stats.size : 0,
          file_path: `uploads/dossiers/${dossierId}/${refInfo.filename}`,
          uploader_id: dossier.client_id || 1,
        });
      }
    }

    if (targetDoc) {
      let reqItem = await DocumentRequirement.findOne({
        where: { dossier_id: dossierId, label },
      });
      if (reqItem) {
        reqItem.uploaded_document_id = targetDoc.id;
        reqItem.status = "UPLOADED";
        reqItem.is_required = true;
        await reqItem.save();
      } else {
        await DocumentRequirement.create({
          dossier_id: dossierId,
          label,
          is_required: true,
          status: "UPLOADED",
          uploaded_document_id: targetDoc.id,
        });
      }
    }

    return targetDoc;
  };

  if (!docFiscale && referencedFiles.file_fiscale) {
    docFiscale = await linkReferencedFile(referencedFiles.file_fiscale, "Attestation de Régularité Fiscale");
  }
  if (!docRC && referencedFiles.file_rc) {
    docRC = await linkReferencedFile(referencedFiles.file_rc, "Registre de Commerce (RC)");
  }
  if (!docCNSS && referencedFiles.file_cnss) {
    docCNSS = await linkReferencedFile(referencedFiles.file_cnss, "Attestation d'Affiliation CNSS");
  }

  // 6. Recalcul déterministe des projections financières
  let program = null;
  if (dossier.test_id) {
    const test = await TestElegibilite.findByPk(dossier.test_id);
    if (test && test.programmesEligibles) {
      const progs = test.programmesEligibles;
      const firstProgId = Array.isArray(progs) && progs.length > 0 ? (typeof progs[0] === "object" ? progs[0].id : progs[0]) : null;
      if (firstProgId) program = await Program.findByPk(firstProgId);
    }
  }
  if (!program) {
    program = (await Program.findOne({ where: { has_volets: true } })) || (await Program.findOne());
  }
  const mathConfig = program?.math_config || null;
  const stepperPayload = stepperInputRecord.toJSON ? stepperInputRecord.toJSON() : stepperInputRecord;
  const projections = financialEngineService.calculateCompleteProjections(stepperPayload, mathConfig);

  // 7. Initialisation/synchronisation déterministe de DossierData
  try {
    await dossierPipelineService.ensureDossierDataInitialized(dossierId);
  } catch (initErr) {
    console.warn("[consultantSaveStepper] ensureDossierDataInitialized warning:", initErr?.message || initErr);
  }

  // 8. Résolution des chemins absolus sur disque des 3 pièces pour MLOps
  const resolveDiskPath = async (label) => {
    const reqItem = await DocumentRequirement.findOne({
      where: { dossier_id: dossierId, label },
      include: [{ model: Document, as: "uploadedDocument" }],
    });
    if (reqItem?.uploadedDocument?.file_path) {
      const cleanRel = reqItem.uploadedDocument.file_path.replace(/\\/g, "/");
      return path.isAbsolute(cleanRel) ? cleanRel : path.join(__dirname, "..", cleanRel);
    }
    return "";
  };

  const resolvedFiscalePath = uploadedFiscale ? uploadedFiscale.path : await resolveDiskPath("Attestation de Régularité Fiscale");
  const resolvedRCPath = uploadedRC ? uploadedRC.path : await resolveDiskPath("Registre de Commerce (RC)");
  const resolvedCNSSPath = uploadedCNSS ? uploadedCNSS.path : await resolveDiskPath("Attestation d'Affiliation CNSS");

  const hasAtLeastOneFile = Boolean(resolvedFiscalePath || resolvedRCPath || resolvedCNSSPath);

  // 9. Gestion de l'avancement d'état FSM & Déclenchement FastAPI
  if (triggerMlops) {
    if (hasAtLeastOneFile) {
      dossier.status = "AI_DRAFTING";
      dossier.current_step_progress = 2;
    } else {
      dossier.status = "CONSULTANT_REVIEW";
      dossier.current_step_progress = 3;
    }
    await dossier.save();

    // Déclenchement non-bloquant vers le microservice FastAPI Python
    if (hasAtLeastOneFile) {
      setImmediate(async () => {
        try {
          console.log(`[FastAPI Trigger] Dossier #${dossier.id} envoyé vers le microservice FastAPI...`);
          const clientUser = await User.findByPk(dossier.client_id || 1);
          const testRecord = dossier.test_id ? await TestElegibilite.findByPk(dossier.test_id) : null;

          await axios.post("http://localhost:8000/api/v1/extract", {
            dossierId: dossier.id,
            files: {
              file_fiscale: resolvedFiscalePath || "",
              file_rc: resolvedRCPath || "",
              file_cnss: resolvedCNSSPath || "",
            },
            financial_data: projections,
            stepper_data: stepperPayload,
            test_data: testRecord ? (testRecord.toJSON ? testRecord.toJSON() : testRecord) : null,
            client_info: clientUser ? {
              id: clientUser.id,
              nom: clientUser.nom,
              prenom: clientUser.prenom,
              email: clientUser.email,
              telephones: clientUser.telephones,
              nomEntreprise: clientUser.nomEntreprise,
            } : null,
          });
          console.log(`[FastAPI Trigger] Dossier #${dossier.id} pris en charge par LangGraph MLOps.`);
        } catch (err) {
          console.warn("[FastAPI Trigger Warning] Échec de l'appel MLOps:", err?.message || err);
        }
      });
    }
  }

  // 10. Socket.IO & Journal d'activité
  try {
    const io = req.app.get("io");
    if (io) {
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
        status: dossier.status,
        step: dossier.current_step_progress,
      });
    }
  } catch (e) {
    console.warn("Socket notification warning:", e?.message);
  }

  await logActivity(req, {
    type: "consultant_stepper_updated",
    title: "Saisie Stepper & Pièces validées par le consultant",
    message: `Le consultant a complété et validé les paramètres et pièces justificatives du dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Paramètres du Stepper et pièces enregistrés avec succès.",
    stepperInputs: stepperInputRecord,
    dossier,
    filesAttached: {
      fiscale: Boolean(resolvedFiscalePath),
      rc: Boolean(resolvedRCPath),
      cnss: Boolean(resolvedCNSSPath),
    },
  });
});

// 11. PUT /api/admin/dossiers/:dossierId/postulation-step : Mise à jour de la timeline administrative (Plan 3)
exports.updatePostulationTimeline = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  const { step, notes, reference, status } = req.body;
  const newStep = parseInt(step, 10);

  if (isNaN(newStep) || newStep < 1 || newStep > 5) {
    return api.error(res, "Le jalon de postulation doit être compris entre 1 et 5.", 400);
  }

  dossier.postulation_step = newStep;

  const currentPostulationData = dossier.postulation_data || {};
  const history = currentPostulationData.history || [];

  history.push({
    step: newStep,
    date: new Date().toISOString(),
    notes: notes || "",
    reference: reference || currentPostulationData.reference || "",
    updatedBy: req.user?.id || req.admin?.id,
  });

  dossier.postulation_data = {
    ...currentPostulationData,
    reference: reference || currentPostulationData.reference || "",
    lastNotes: notes || currentPostulationData.lastNotes || "",
    history,
  };

  if (status) {
    dossier.status = status;
  } else if (newStep === 5) {
    dossier.status = "POSTULATION_COMPLETED";
  } else {
    dossier.status = "POSTULATION_IN_PROGRESS";
  }

  await dossier.save();

  // Émission Socket.IO au client
  const io = req.app.get("io");
  if (io) {
    io.emit("dossier:postulation_updated", {
      dossierId: dossier.id,
      clientId: dossier.client_id,
      step: newStep,
      notes,
      reference,
      status: dossier.status,
    });
  }

  // Notification Email si notes ou passage à un jalon clé
  const clientEmail = dossier.client?.email;
  if (clientEmail) {
    try {
      const stepNames = {
        1: "Constitution & Audit du dossier de subvention",
        2: "Dépôt officiel auprès de la commission d'investissement",
        3: "Examen de recevabilité et conformité réglementaire",
        4: "Passage en commission d'évaluation régionale",
        5: "Approbation finale & Décaissement de la subvention",
      };

      const emailHtml = `
        <div style="font-family: Arial, sans-serif; color: #1e293b;">
          <h2 style="color: #1e3a8a;">Suivi de votre Demande de Subvention (#${dossier.id}) 📋</h2>
          <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
          <p>Votre dossier de subvention a franchi une nouvelle étape :</p>
          <div style="background-color: #f1f5f9; padding: 16px; border-radius: 8px; margin: 16px 0;">
            <p style="margin: 0; font-weight: bold; color: #0284c7;">Étape ${newStep} : ${stepNames[newStep] || ""}</p>
            ${notes ? `<p style="margin: 8px 0 0 0; color: #475569;">Commentaire du cabinet : <em>${notes}</em></p>` : ""}
            ${reference ? `<p style="margin: 4px 0 0 0; color: #64748b; font-size: 12px;">Réf. dépôt : ${reference}</p>` : ""}
          </div>
          <p>Connectez-vous à votre espace personnel pour consulter l'avancement détaillé en direct.</p>
          <hr/>
          <small>Cabinet d'affaires masubvention.ma © 2026</small>
        </div>
      `;

      await transporter.sendMail({
        from: process.env.FROM_EMAIL,
        to: clientEmail,
        subject: `[masubvention.ma] Évolution de votre dossier #${dossier.id} - Étape ${newStep}`,
        html: emailHtml,
      });
    } catch (mailErr) {
      console.warn("[updatePostulationTimeline] Email warning:", mailErr.message);
    }
  }

  await logActivity(req, {
    type: "postulation_step_updated",
    title: `Postulation Étape ${newStep}`,
    message: `Le dossier Plan 3 #${dossierId} est passé à l'étape ${newStep}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Jalon de postulation mis à jour avec succès.",
    dossier,
  });
});
