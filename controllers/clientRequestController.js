const { sequelize } = require("../config/db");
const Dossier = require("../models/Dossier");
const DossierRequest = require("../models/DossierRequest");
const RequestMessage = require("../models/RequestMessage");
const DocumentType = require("../models/DocumentType");
const Document = require("../models/Document");
const DocumentRequirement = require("../models/DocumentRequirement");
const asyncHandler = require("../utils/asyncHandler");
const {
  ValidationError,
  NotFoundError,
  ForbiddenError,
} = require("../utils/customErrors");

// Récupérer toutes les requêtes (et leurs messages) d'un dossier
exports.getRequests = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const userId = req.user.id;

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }
  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  const requests = await DossierRequest.findAll({
    where: { dossier_id: dossierId },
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
    order: [
      ["createdAt", "DESC"],
      [{ model: RequestMessage, as: "messages" }, "createdAt", "ASC"],
    ],
  });

  return res.status(200).json({ success: true, data: requests });
});

// Le client crée une NOUVELLE demande (TEXT uniquement) vers le consultant
exports.createRequest = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { message } = req.body;
  const userId = req.user.id;

  if (!message || !message.trim()) {
    throw new ValidationError("Le message est obligatoire.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }
  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (dossier.plan_type !== "PLAN_2") {
    throw new ForbiddenError("Les demandes interactives sont réservées à la formule Accompagnement (Plan 2).");
  }

  const requestWithMessages = await sequelize.transaction(async (t) => {
    // Créer la requête globale (initiée par le client)
    const newRequest = await DossierRequest.create(
      {
        dossier_id: dossierId,
        creator_type: "CLIENT",
        input_type: "TEXT",
        message: message.trim(),
        status: "PENDING",
      },
      { transaction: t }
    );

    // Ajouter le message initial dans la table RequestMessage
    await RequestMessage.create(
      {
        request_id: newRequest.id,
        sender_type: "CLIENT",
        message: message.trim(),
      },
      { transaction: t }
    );

    return DossierRequest.findByPk(newRequest.id, {
      include: [{ model: RequestMessage, as: "messages" }],
      transaction: t,
    });
  });

  return res.status(201).json({ success: true, data: requestWithMessages });
});

// Le client répond à une requête existante
exports.replyToRequest = asyncHandler(async (req, res) => {
  const { dossierId, requestId } = req.params;
  const { message } = req.body;
  const userId = req.user.id;
  const file = req.file;

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }
  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  const request = await DossierRequest.findOne({
    where: { id: requestId, dossier_id: dossierId },
  });

  if (!request) {
    throw new NotFoundError("Requête introuvable.");
  }

  let finalAttachmentUrl = file ? file.filename : null;

  if (!message?.trim() && !finalAttachmentUrl) {
    throw new ValidationError("Veuillez fournir un message ou une pièce jointe.");
  }

  const newMessage = await sequelize.transaction(async (t) => {
    let createdDoc = null;

    // Si la requête attendait un fichier et qu'un fichier a été transmis
    if (file && request.input_type === "FILE") {
      createdDoc = await Document.create(
        {
          dossier_id: dossierId,
          filename: file.filename,
          original_name: file.originalname,
          mime_type: file.mimetype,
          file_size: file.size,
          file_path: `uploads/dossiers/${dossierId}/${file.filename}`,
          uploader_id: userId,
        },
        { transaction: t }
      );

      // Résoudre le libellé officiel de la pièce
      let docLabel = request.message;
      if (request.document_type_id) {
        const docType = await DocumentType.findByPk(request.document_type_id, { transaction: t });
        if (docType) {
          docLabel = docType.name;
        }
      }

      // Synchroniser avec la checklist des exigences documentaires (DocumentRequirement)
      let requirement = await DocumentRequirement.findOne({
        where: { dossier_id: dossierId, label: docLabel },
        transaction: t,
      });

      if (requirement) {
        requirement.uploaded_document_id = createdDoc.id;
        requirement.status = "UPLOADED";
        await requirement.save({ transaction: t });
      } else {
        await DocumentRequirement.create(
          {
            dossier_id: dossierId,
            label: docLabel,
            is_required: request.importance === "OBLIGATOIRE",
            status: "UPLOADED",
            uploaded_document_id: createdDoc.id,
          },
          { transaction: t }
        );
      }
    }

    // Créer le message dans le journal d'échange
    const msg = await RequestMessage.create(
      {
        request_id: request.id,
        sender_type: "CLIENT",
        message: message ? message.trim() : null,
        attachment_url: finalAttachmentUrl,
      },
      { transaction: t }
    );

    // Auto-résoudre la requête si c'était une demande du consultant
    if (request.status === "PENDING" && request.creator_type === "CONSULTANT") {
      request.status = "FULFILLED";
      await request.save({ transaction: t });
    }

    return msg;
  });

  return res.status(201).json({ success: true, data: newMessage });
});

