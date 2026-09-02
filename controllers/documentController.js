const fs = require("fs");
const path = require("path");
const Dossier = require("../models/Dossier");
const Document = require("../models/Document");
const DocumentRequirement = require("../models/DocumentRequirement");
const DocumentType = require("../models/DocumentType");
const dossierPipelineService = require("../services/dossierPipelineService");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");
const axios = require("axios");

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

  if (req.user.role === "CLIENT" && dossier.status !== "AWAITING_INPUTS") {
    return api.error(
      res,
      `Action impossible : Le dossier est au statut '${dossier.status}'.`,
      400
    );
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
  const documentTypeId = req.body.document_type_id
    ? parseInt(req.body.document_type_id, 10)
    : null;

  if (requirementId) {
    requirement = await DocumentRequirement.findOne({
      where: { id: requirementId, dossier_id: dossierId },
    });

    if (requirement) {
      requirement.uploaded_document_id = document.id;
      requirement.status = "UPLOADED";
      await requirement.save();
    }
  } else if (documentTypeId) {
    const docType = await DocumentType.findByPk(documentTypeId);
    if (!docType || !docType.is_active) {
      // Nettoyage en cas d'erreur
      await document.destroy();
      return api.error(res, "Type de document invalide ou inactif.", 400);
    }

    requirement = await DocumentRequirement.create({
      dossier_id: dossierId,
      label: docType.name,
      is_required: false,
      status: "UPLOADED",
      uploaded_document_id: document.id,
    });
  } else {
    // Si ni requirement_id ni document_type_id n'est fourni, on supprime le doc et on renvoie une erreur
    await document.destroy();
    return api.error(res, "Vous devez spécifier un requirement_id ou un document_type_id.", 400);
  }

  return api.created(res, {
    message: "Fichier téléversé avec succès.",
    document,
    requirement,
  });
});

// 3. Bascule manuelle (Déclencheur) : Validation stricte, passage à AI_DRAFTING & Lancement du Pipeline Asynchrone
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
  const io = req.app.get("io");
  try {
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

  // Déclenchement asynchrone non-bloquant du pipeline MLOps (Parsing -> LLM -> Hydratation -> FSM)
  setImmediate(() => {
    dossierPipelineService.processDossier(dossier.id, io).catch((err) => {
      console.error(`[Pipeline Async Trigger Error] Dossier #${dossier.id}:`, err);
    });
  });

  return api.ok(res, {
    message: "Dossier soumis avec succès. L'analyse et la génération par l'IA ont été démarrées.",
    dossier,
  });
});

// 3.5 Soumission Stricte (Nouveau Flow V2) : 4 fichiers exacts -> API Python
exports.submitAllDocuments = asyncHandler(async (req, res) => {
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

  // Vérification de la présence des 4 fichiers
  const files = req.files || {};
  const fileFiscale = files["file_fiscale"]?.[0];
  const fileRC = files["file_rc"]?.[0];
  const fileCNSS = files["file_cnss"]?.[0];
  const fileExcel = files["file_excel"]?.[0];

  if (!fileFiscale || !fileRC || !fileCNSS || !fileExcel) {
    return api.error(
      res,
      "Veuillez fournir les 4 documents obligatoires (Fiscale, RC, CNSS, Excel).",
      400
    );
  }

  // Fonction utilitaire pour enregistrer un document et son requirement
  const saveDocumentAndRequirement = async (fileObj, label) => {
    const document = await Document.create({
      dossier_id: dossierId,
      filename: fileObj.filename,
      original_name: fileObj.originalname,
      mime_type: fileObj.mimetype,
      file_size: fileObj.size,
      file_path: fileObj.path ? (
        fileObj.path.replace(/\\/g, "/").indexOf("uploads/") !== -1
          ? fileObj.path.replace(/\\/g, "/").substring(fileObj.path.replace(/\\/g, "/").indexOf("uploads/"))
          : fileObj.path.replace(/\\/g, "/")
      ) : "",
      uploader_id: req.user.id,
    });

    // Cherche un requirement existant avec ce label, sinon le crée
    let requirement = await DocumentRequirement.findOne({
      where: { dossier_id: dossierId, label: label },
    });

    if (requirement) {
      requirement.uploaded_document_id = document.id;
      requirement.status = "UPLOADED";
      requirement.is_required = true;
      await requirement.save();
    } else {
      await DocumentRequirement.create({
        dossier_id: dossierId,
        label: label,
        is_required: true,
        status: "UPLOADED",
        uploaded_document_id: document.id,
      });
    }

    return document;
  };

  // Enregistrement des 4 fichiers
  const docFiscale = await saveDocumentAndRequirement(fileFiscale, "Attestation de Régularité Fiscale");
  const docRC = await saveDocumentAndRequirement(fileRC, "Registre de Commerce (RC)");
  const docCNSS = await saveDocumentAndRequirement(fileCNSS, "Attestation d'Affiliation CNSS");
  const docExcel = await saveDocumentAndRequirement(fileExcel, "Détails du Projet et Prévisions Financières");

  // Bascule du statut vers AI_DRAFTING
  dossier.status = "AI_DRAFTING";
  dossier.current_step_progress = 2;
  await dossier.save();

  // Émission socket et log d'activité post-soumission
  const io = req.app.get("io");
  try {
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

  const userId = req.user?.id || req.client?.id || dossier.client_id || 0;
  const userRole = req.user?.role || req.client?.role || "CLIENT";

  try {
    await logActivity(req, {
      type: "dossier_inputs_submitted",
      title: "Pièces téléversées & Dossier soumis pour analyse IA",
      message: `Le client a soumis les 4 documents requis pour le dossier #${dossier.id}. Statut passé à AI_DRAFTING.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: String(userId), type: userRole },
    });
  } catch (logErr) {
    console.warn("[submitAllDocuments] logActivity non-blocking warning:", logErr?.message || logErr);
  }

  // Déclenchement asynchrone vers le microservice Python (Axios)
  setImmediate(async () => {
    try {
      console.log(`[Pipeline MLOps V2] Envoi du dossier #${dossier.id} au microservice Python...`);
      await axios.post("http://localhost:8000/api/v1/extract", {
        dossierId: dossier.id,
        files: {
          file_fiscale: fileFiscale.path,
          file_rc: fileRC.path,
          file_cnss: fileCNSS.path,
          file_excel: fileExcel.path
        }
      });
      console.log(`[Pipeline MLOps V2] Dossier #${dossier.id} envoyé avec succès au service Python.`);
    } catch (err) {
      console.error(`[Pipeline MLOps V2 Error] Échec de la requête vers le microservice Python pour le dossier #${dossier.id}:`, err?.message || "Service Python indisponible");
    }
  });

  // Retourne immédiatement 202 Accepted
  return api.ok(res, {
    message: "Dossier soumis avec succès. L'analyse par l'IA a démarré.",
    dossier
  }, 202);
});

// 4. Supprimer un document et le supprimer du disque + BDD + réinitialiser/supprimer la requirement associée
exports.deleteDocument = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const documentId = parseInt(req.params.documentId, 10);

  if (isNaN(dossierId) || dossierId <= 0 || isNaN(documentId) || documentId <= 0) {
    return api.error(res, "Paramètres d'identifiant invalides.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  if (req.user.role === "CLIENT" && dossier.client_id !== req.user.id) {
    return api.error(res, "Accès non autorisé à ce dossier.", 403);
  }

  if (req.user.role === "CLIENT" && dossier.status !== "AWAITING_INPUTS") {
    return api.error(
      res,
      `Modifications impossibles : Le dossier est au statut '${dossier.status}'.`,
      400
    );
  }

  const document = await Document.findOne({
    where: { id: documentId, dossier_id: dossierId },
  });

  if (!document) {
    return api.error(res, "Document introuvable.", 404);
  }

  // 1. Chercher le DocumentRequirement associé à ce document
  const requirement = await DocumentRequirement.findOne({
    where: { uploaded_document_id: documentId, dossier_id: dossierId },
  });

  // 2. Suppression physique du fichier sur le disque (répertoire uploads)
  if (document.file_path) {
    let filePathToDelete = document.file_path;
    if (!fs.existsSync(filePathToDelete) && !path.isAbsolute(filePathToDelete)) {
      filePathToDelete = path.join(__dirname, "..", document.file_path);
    }

    if (fs.existsSync(filePathToDelete)) {
      try {
        fs.unlinkSync(filePathToDelete);
      } catch (err) {
        console.error("Erreur lors de la suppression physique du fichier sur le disque:", err);
      }
    }
  }

  // 3. Mise à jour ou suppression du DocumentRequirement
  if (requirement) {
    if (requirement.is_required) {
      // Pour une pièce obligatoire pré-définie, réinitialiser le statut
      requirement.uploaded_document_id = null;
      requirement.status = "PENDING";
      await requirement.save();
    } else {
      // Pour un document optionnel / libre (custom upload), supprimer la ligne de checklist
      await requirement.destroy();
    }
  }

  // 4. Supprimer l'enregistrement Document de la base de données
  await document.destroy();

  // Log de l'activité
  await logActivity(req, {
    type: "document_deleted",
    title: "Pièce justificative supprimée",
    message: `Le document '${document.original_name}' (ID #${document.id}) du dossier #${dossierId} a été supprimé définitivement.`,
    entity: { kind: "document", id: String(document.id) },
    actor: { id: String(req.user.id), type: req.user.role },
  });

  return api.ok(res, {
    message: "Le fichier et ses enregistrements associés ont été supprimés avec succès.",
    documentId,
  });
});
