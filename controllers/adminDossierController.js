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
const Admin = require("../models/Admin");
const RequestMessage = require("../models/RequestMessage");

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
exports.renderDossierReport = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossierData = await DossierData.findOne({
    where: { dossier_id: dossierId },
    include: [{ model: Dossier, as: "dossier" }]
  });

  if (!dossierData || !dossierData.extracted_json) {
    return api.error(
      res,
      "Aucune donnée extraite par l'IA disponible pour ce dossier.",
      404
    );
  }

  if (dossierData.dossier && req.user && req.user.role === "Consultant" && String(dossierData.dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  const templatePath = path.join(
    __dirname,
    "..",
    "templates",
    "rapport_investissement.hbs"
  );

  if (!fs.existsSync(templatePath)) {
    return api.error(res, "Template Handlebars du rapport introuvable.", 500);
  }

  const templateSource = fs.readFileSync(templatePath, "utf-8");
  const template = handlebars.compile(templateSource);
  const htmlContent = template(dossierData.extracted_json);

  // Directive 1 : Envelopper la réponse dans le format standardisé API { success: true, data: { htmlContent } }
  return api.ok(res, {
    htmlContent,
  });
});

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

  const dossierData = await DossierData.findOne({
    where: { dossier_id: dossierId },
  });

  if (!dossierData || !dossierData.extracted_json) {
    return api.error(res, "Aucune donnée extraite par l'IA disponible.", 404);
  }

  // Compiler le HTML
  const templatePath = path.join(__dirname, "..", "templates", "rapport_investissement.hbs");
  if (!fs.existsSync(templatePath)) {
    return api.error(res, "Template Handlebars du rapport introuvable.", 500);
  }

  const templateSource = fs.readFileSync(templatePath, "utf-8");
  const template = handlebars.compile(templateSource);
  const htmlContent = template(dossierData.extracted_json);

  // Préparer les options pour html-pdf-node
  const options = { format: "A4", margin: { top: "20px", bottom: "20px", left: "20px", right: "20px" } };
  const file = { content: htmlContent };

  const fileName = `Rapport_Investissement_${dossierId}_${Date.now()}.pdf`;
  const relativePath = path.join("uploads", "reports", fileName);
  const absolutePath = path.join(__dirname, "..", relativePath);

  // S'assurer que le dossier existe
  const reportsDir = path.join(__dirname, "..", "uploads", "reports");
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }

  try {
    const pdfBuffer = await html_to_pdf.generatePdf(file, options);
    fs.writeFileSync(absolutePath, pdfBuffer);

    // Enregistrer le document en DB
    let newDocument = null;
    try {
      newDocument = await Document.create({
        dossier_id: dossierId,
        uploader_id: dossier.client_id || (req.user ? req.user.id : 1),
        original_name: fileName,
        filename: fileName,
        mime_type: "application/pdf",
        file_size: pdfBuffer.length,
        file_path: relativePath.replace(/\\/g, "/"),
        doc_category: "DELIVERABLE_PDF"
      });
    } catch (docErr) {
      console.warn("[generatePdfReport] Échec lors de la création du document en DB:", docErr?.message || docErr);
    }

    // Passer le dossier à DELIVERED
    dossier.status = "DELIVERED";
    await dossier.save();

    const pdfUrl = `/${relativePath.replace(/\\/g, "/")}`;

    return api.ok(res, {
      message: "PDF généré avec succès.",
      document: newDocument,
      pdfUrl: pdfUrl,
      dossierStatus: dossier.status
    });

  } catch (error) {
    console.error("Erreur génération PDF:", error);
    return api.error(res, "Erreur lors de la génération du PDF.", 500);
  }
});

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

// 5. POST /api/admin/dossiers/:dossierId/requests : Demande d'information/fichier (Plan 2)
exports.createDossierRequest = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { message, input_type, importance } = req.body; // 'FILE' ou 'TEXT'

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

  const request = await DossierRequest.create({
    dossier_id: dossierId,
    creator_type: "CONSULTANT",
    message: message.trim(),
    input_type,
    importance: importance || "OBLIGATOIRE",
    status: "PENDING",
  });

  await RequestMessage.create({
    request_id: request.id,
    sender_type: "CONSULTANT",
    message: message.trim(),
  });

  const requestWithMessages = await DossierRequest.findByPk(request.id, {
    include: [{ model: RequestMessage, as: "messages" }],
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

// 7. POST /api/admin/dossiers/:dossierId/validate : Clôture FSM & Bascule à DELIVERED (Directive 2 : Transaction Sécurisée)
exports.validateDossier = asyncHandler(async (req, res) => {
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

    let dossierData = await DossierData.findOne({
      where: { dossier_id: dossierId },
      transaction: t,
    });

    if (!dossierData) {
      await t.rollback();
      return api.error(
        res,
        "Impossible de valider un dossier qui ne possède aucun rapport IA généré.",
        400
      );
    }

    // Bascule FSM vers DELIVERED & Validation
    dossier.status = "DELIVERED";
    dossier.current_step_progress = 4;
    await dossier.save({ transaction: t });

    dossierData.is_validated_by_consultant = true;
    await dossierData.save({ transaction: t });

    // Envoi d'email de confirmation sous transaction
    const clientEmail = dossier.client?.email;
    if (clientEmail) {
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
    }

    await t.commit();

    // Émission socket.io post-commit
    const io = req.app.get("io");
    if (io) {
      io.emit("dossier:delivered", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
      });
    }

    return api.ok(res, {
      message: "Dossier validé avec succès. Le livrable final est mis à disposition du client.",
      dossier,
    });
  } catch (error) {
    await t.rollback();
    console.error("[Transaction Error] validateDossier a échoué:", error);
    return api.error(
      res,
      `Échec de la validation du dossier (Email non délivré): ${error.message}`,
    );
  }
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
