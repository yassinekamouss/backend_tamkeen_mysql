const Dossier = require("../models/Dossier");
const Document = require("../models/Document");
const DocumentRequirement = require("../models/DocumentRequirement");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");

// 1. Récupérer la checklist dynamique d'un dossier
exports.getDossierRequirements = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  // Vérification des droits d'accès
  if (req.user.role === "CLIENT" && dossier.client_id !== req.user.id) {
    return api.error(res, "Accès non autorisé à ce dossier.", 403);
  }

  const requirements = await DocumentRequirement.findAll({
    where: { dossier_id: dossierId },
    include: [
      {
        model: Document,
        as: "uploadedDocument",
      },
    ],
    order: [["id", "ASC"]],
  });

  return api.ok(res, {
    dossierId,
    requirements,
  });
});

// 2. Téléverser un document et lier à un requirement (ou créer un custom_label)
exports.uploadDocument = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  if (!req.file) {
    return api.error(res, "Aucun fichier téléversé.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  if (req.user.role === "CLIENT" && dossier.client_id !== req.user.id) {
    return api.error(res, "Accès non autorisé à ce dossier.", 403);
  }

  // Enregistrer le document dans la table Documents
  const document = await Document.create({
    dossier_id: dossierId,
    filename: req.file.filename,
    original_name: req.file.originalname,
    mime_type: req.file.mimetype,
    file_size: req.file.size,
    file_path: req.file.path,
    uploader_id: req.user.id,
  });

  let requirement = null;

  const requirementId = req.body.requirement_id
    ? parseInt(req.body.requirement_id, 10)
    : null;
  const customLabel = req.body.custom_label ? req.body.custom_label.trim() : null;

  if (requirementId) {
    requirement = await DocumentRequirement.findOne({
      where: { id: requirementId, dossier_id: dossierId },
    });

    if (requirement) {
      requirement.uploaded_document_id = document.id;
      requirement.status = "UPLOADED";
      await requirement.save();
    }
  } else if (customLabel) {
    requirement = await DocumentRequirement.create({
      dossier_id: dossierId,
      label: customLabel,
      is_required: false,
      status: "UPLOADED",
      uploaded_document_id: document.id,
    });
  }

  return api.created(res, {
    message: "Fichier téléversé avec succès.",
    document,
    requirement,
  });
});

// 3. Bascule manuelle (Déclencheur) : Validation stricte & passage à AI_DRAFTING
exports.submitInputs = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  if (req.user.role === "CLIENT" && dossier.client_id !== req.user.id) {
    return api.error(res, "Accès non autorisé à ce dossier.", 403);
  }

  if (dossier.status !== "AWAITING_INPUTS") {
    return api.error(
      res,
      `Action impossible : Le dossier est déjà au statut '${dossier.status}'.`,
      400
    );
  }

  // Directive 1 (Validation stricte) : Vérifier que toutes les pièces obligatoires sont UPLOADED
  const requiredItems = await DocumentRequirement.findAll({
    where: {
      dossier_id: dossierId,
      is_required: true,
    },
  });

  const missingItems = requiredItems.filter((item) => item.status !== "UPLOADED");

  if (missingItems.length > 0) {
    const missingLabels = missingItems.map((item) => item.label).join(", ");
    return api.error(
      res,
      `Veuillez fournir tous les documents obligatoires avant de soumettre votre dossier. Pièces manquantes : ${missingLabels}`,
      400,
      { missingRequirements: missingItems }
    );
  }

  // Bascule du statut vers AI_DRAFTING
  dossier.status = "AI_DRAFTING";
  dossier.current_step_progress = 2;
  await dossier.save();

  // Émission socket et log d'activité post-soumission
  try {
    const io = req.app.get("io");
    if (io) {
      io.to("admins").emit("dossier:inputs_submitted", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
      });
    }
  } catch (e) {
    console.warn("Socket notification failed:", e?.message);
  }

  await logActivity(req, {
    type: "dossier_inputs_submitted",
    title: "Pièces téléversées & Dossier soumis pour analyse IA",
    message: `Le client a finalisé le téléversement de ses pièces pour le dossier #${dossier.id}. Statut passé à AI_DRAFTING.`,
    entity: { kind: "dossier", id: String(dossier.id) },
    actor: { id: String(req.user.id), type: req.user.role },
  });

  return api.ok(res, {
    message: "Dossier soumis avec succès. L'analyse et la génération par l'IA ont été démarrées.",
    dossier,
  });
});
