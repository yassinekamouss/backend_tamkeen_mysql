const Dossier = require("../models/Dossier");
const DossierRequest = require("../models/DossierRequest");
const RequestMessage = require("../models/RequestMessage");
const DocumentType = require("../models/DocumentType");

// Récupérer toutes les requêtes (et leurs messages) d'un dossier
exports.getRequests = async (req, res) => {
  try {
    const { dossierId } = req.params;
    const userId = req.user.id;

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier || dossier.client_id !== userId) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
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
        }
      ],
      order: [
        ["createdAt", "DESC"],
        [{ model: RequestMessage, as: "messages" }, "createdAt", "ASC"],
      ],
    });

    return res.status(200).json({ success: true, data: requests });
  } catch (error) {
    console.error("❌ Erreur getRequests :", error);
    return res.status(500).json({ success: false, message: "Erreur serveur." });
  }
};

// Le client crée une NOUVELLE demande (TEXT uniquement) vers le consultant
exports.createRequest = async (req, res) => {
  try {
    const { dossierId } = req.params;
    const { message } = req.body;
    const userId = req.user.id;

    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, message: "Message requis." });
    }

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier || dossier.client_id !== userId) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
    }

    if (dossier.plan_type !== "PLAN_2") {
      return res.status(403).json({ success: false, message: "Réservé au Plan 2." });
    }

    // Créer la requête globale (initée par le client)
    const newRequest = await DossierRequest.create({
      dossier_id: dossierId,
      creator_type: "CLIENT",
      input_type: "TEXT",
      message: message.trim(),
      status: "PENDING",
    });

    // Ajouter le message initial dans la table RequestMessage
    await RequestMessage.create({
      request_id: newRequest.id,
      sender_type: "CLIENT",
      message: message.trim(),
    });

    const requestWithMessages = await DossierRequest.findByPk(newRequest.id, {
      include: [{ model: RequestMessage, as: "messages" }],
    });

    return res.status(201).json({ success: true, data: requestWithMessages });
  } catch (error) {
    console.error("❌ Erreur createRequest :", error);
    return res.status(500).json({ success: false, message: "Erreur serveur." });
  }
};

// Le client répond à une requête existante
exports.replyToRequest = async (req, res) => {
  try {
    const { dossierId, requestId } = req.params;
    const { message } = req.body;
    const userId = req.user.id;
    // Si l'utilisateur envoie un fichier (via multer)
    const file = req.file;

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier || dossier.client_id !== userId) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
    }

    const request = await DossierRequest.findOne({
      where: { id: requestId, dossier_id: dossierId },
    });

    if (!request) {
      return res.status(404).json({ success: false, message: "Requête introuvable." });
    }

    // Sécurité: Si la requête n'attend pas de fichier, on ignore le fichier potentiellement envoyé
    let finalAttachmentUrl = null;
    if (file && request.input_type === "FILE" && request.creator_type === "CONSULTANT") {
      finalAttachmentUrl = file.filename;
    }

    // Créer le message
    const newMessage = await RequestMessage.create({
      request_id: request.id,
      sender_type: "CLIENT",
      message: message ? message.trim() : null,
      attachment_url: finalAttachmentUrl, // Géré par multer et sécurité
    });

    // Optionnel : on peut auto-résoudre la requête si c'était une demande de l'admin
    // et que le client vient d'y répondre (ex: avec un fichier).
    if (request.status === "PENDING" && request.creator_type === "CONSULTANT") {
      request.status = "FULFILLED";
      await request.save();
    }

    return res.status(201).json({ success: true, data: newMessage });
  } catch (error) {
    console.error("❌ Erreur replyToRequest :", error);
    return res.status(500).json({ success: false, message: "Erreur serveur." });
  }
};
