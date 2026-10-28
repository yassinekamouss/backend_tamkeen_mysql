const { sequelize } = require("../../config/db");
const Dossier = require("../../models/Dossier");
const User = require("../../models/User");
const DossierRequest = require("../../models/DossierRequest");
const RequestMessage = require("../../models/RequestMessage");
const DocumentType = require("../../models/DocumentType");
const DocumentRequirement = require("../../models/DocumentRequirement");
const dossierNotificationService = require("../../services/dossierNotificationService");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");

/**
 * 5. POST /api/admin/dossiers/:dossierId/requests : Demande d'information/fichier (Plan 2)
 */
exports.createDossierRequest = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { message, input_type, importance, document_type_id } = req.body;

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
    // Si une consigne ou clarification spécifique est fournie par le consultant, l'enregistrer dans message
    const customInstruction = (req.body.clarification || req.body.message || "").trim();
    if (customInstruction && customInstruction !== docType.name) {
      finalMessage = customInstruction;
    } else {
      finalMessage = docType.name;
    }

    // Synchroniser avec DocumentRequirement (marquer la pièce en PENDING pour ce dossier)
    let requirement = await DocumentRequirement.findOne({
      where: { dossier_id: dossierId, label: docType.name },
    });

    if (requirement) {
      requirement.status = "PENDING";
      await requirement.save();
    } else {
      await DocumentRequirement.create({
        dossier_id: dossierId,
        label: docType.name,
        is_required: (importance || "OBLIGATOIRE") === "OBLIGATOIRE",
        status: "PENDING",
      });
    }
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

/**
 * 5.b POST /api/admin/dossiers/:dossierId/requests/:requestId/reply : Répondre à une requête existante
 */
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

/**
 * 5.c PUT /api/admin/dossiers/:dossierId/requests/:requestId/resolve : Clôturer une requête
 */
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

/**
 * 6. POST /api/admin/dossiers/:dossierId/return-to-client : Bascule FSM AWAITING_CLIENT_INFO
 */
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
    await dossierNotificationService.sendReturnToClientEmail(dossier, pendingRequests);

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
