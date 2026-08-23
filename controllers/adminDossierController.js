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
const ConsultantRequest = require("../models/ConsultantRequest");

const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");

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
        model: ConsultantRequest,
        as: "consultantRequests",
      },
    ],
    order: [
      [{ model: DocumentRequirement, as: "requirements" }, "id", "ASC"],
      [{ model: ConsultantRequest, as: "consultantRequests" }, "createdAt", "DESC"],
    ],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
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
  });

  if (!dossierData || !dossierData.extracted_json) {
    return api.error(
      res,
      "Aucune donnée extraite par l'IA disponible pour ce dossier.",
      404
    );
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

// 4. PUT /api/admin/dossiers/:dossierId/data : Édition manuelle du JSON structuré par le consultant
exports.updateDossierData = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const { extracted_json } = req.body;

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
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
exports.createConsultantRequest = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const { message, input_type } = req.body;

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  if (!message || !message.trim()) {
    return api.error(res, "Le message de la demande ne peut pas être vide.", 400);
  }

  if (!["FILE", "TEXT"].includes(input_type)) {
    return api.error(res, "Le type d'entrée doit être 'FILE' ou 'TEXT'.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  const request = await ConsultantRequest.create({
    dossier_id: dossierId,
    message: message.trim(),
    input_type,
    status: "PENDING",
  });

  return api.created(res, {
    message: "Demande complémentaire créée avec succès.",
    request,
  });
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

    // Vérifier l'existence de demandes en attente
    const pendingRequests = await ConsultantRequest.findAll({
      where: { dossier_id: dossierId, status: "PENDING" },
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

    // Bascule FSM vers DELIVERED & Validation Consultant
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
      500
    );
  }
});
