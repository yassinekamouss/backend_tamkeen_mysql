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
const { Op } = require("sequelize");
const TpmeStepperInput = require("../models/TpmeStepperInput");
const Program = require("../models/Program");
const TestElegibilite = require("../models/TestElegibilite");
const User = require("../models/User");
const financialEngineService = require("../services/financialEngineService");
const jobQueueEngine = require("../services/queue/jobQueueEngine");
const { resolveIsActivitePrioritaire } = require("../utils/tpmeReferentiel");
const {
  ValidationError,
  NotFoundError,
  ForbiddenError,
  LlmServiceError,
} = require("../utils/customErrors");

// 1. Récupérer la checklist dynamique d'un dossier
exports.getDossierRequirements = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    throw new ValidationError("ID de dossier invalide.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  // Vérification des droits d'accès
  if (req.user.role === "CLIENT" && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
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
    throw new ValidationError("ID de dossier invalide.");
  }

  if (!req.file) {
    throw new ValidationError("Aucun fichier téléversé.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  if (req.user.role === "CLIENT" && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (req.user.role === "CLIENT" && dossier.status !== "AWAITING_INPUTS") {
    throw new ValidationError(
      `Action impossible : Le dossier est au statut '${dossier.status}'.`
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
      throw new ValidationError("Type de document invalide ou inactif.");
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
    throw new ValidationError("Vous devez spécifier un requirement_id ou un document_type_id.");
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
    throw new ValidationError("ID de dossier invalide.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  if (req.user.role === "CLIENT" && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (dossier.status !== "AWAITING_INPUTS") {
    throw new ValidationError(
      `Action impossible : Le dossier est déjà au statut '${dossier.status}'.`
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
    throw new ValidationError(
      `Veuillez fournir tous les documents obligatoires avant de soumettre votre dossier. Pièces manquantes : ${missingLabels}`,
      missingItems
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
    title: "Pièces téléversées & Dossier transmis pour instruction",
    message: `Le client a finalisé le téléversement de ses pièces pour le dossier #${dossier.id}. Phase d'instruction initiée.`,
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
    message: "Dossier soumis avec succès. L'instruction technique et la modélisation financière ont été initiées.",
    dossier,
  });
});

// 3.5 Soumission Stepper + Documents (Flow V3) : 3 fichiers PDF + Données Stepper -> Grille Financière -> FastAPI
exports.submitStepperWithDocuments = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    throw new ValidationError("ID de dossier invalide.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  // Vérification des droits d'accès
  if (req.user && req.user.role === "CLIENT" && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  // Statut AWAITING_INPUTS ou GENERATION_FAILED si reprise
  if (dossier.status !== "AWAITING_INPUTS" && dossier.status !== "GENERATION_FAILED") {
    throw new ValidationError(
      `Action impossible : Le dossier est au statut '${dossier.status}'. Seuls les statuts AWAITING_INPUTS ou GENERATION_FAILED autorisent la soumission.`
    );
  }

  // Vérification de la présence des 3 fichiers PDF
  const files = req.files || {};
  const fileFiscale = files["file_fiscale"]?.[0];
  const fileRC = files["file_rc"]?.[0];
  const fileCNSS = files["file_cnss"]?.[0];

  // Pour PLAN_1 (Formule Découverte / Curieux), les justificatifs ne sont pas bloquants
  const isPlan1 = dossier.plan_type === "PLAN_1";
  if (!isPlan1 && (!fileFiscale || !fileRC || !fileCNSS)) {
    throw new ValidationError(
      "Veuillez fournir les 3 documents PDF obligatoires (Attestation Fiscale, Registre de Commerce, CNSS)."
    );
  }

  // Récupération des données du Stepper : soit dans req.body.stepper_data (JSON parsé), soit directement depuis req.body
  let stepperData = req.body.stepper_data;
  if (typeof stepperData === "string") {
    try {
      stepperData = JSON.parse(stepperData);
    } catch (e) {
      // Ignorer si ce n'est pas une chaîne JSON
    }
  }
  if (!stepperData || typeof stepperData !== "object") {
    stepperData = req.body || {};
  }

  // Sauvegarde ou mise à jour de TpmeStepperInput
  // La prime d'activité prioritaire est déterminée automatiquement par le système à partir de la branche officielle
  const resolvedSecteur = stepperData.secteur_activite || "MANUF";
  const resolvedBranche = stepperData.branche_activite || "MANUF-19";
  const autoIsPrioritaire = resolveIsActivitePrioritaire({
    brancheCode: resolvedBranche,
    secteurCode: resolvedSecteur,
  });

  const stepperFields = {
    dossier_id: dossier.id,
    region_id: stepperData.region_id || "Casablanca-Settat",
    province_id: stepperData.province_id || "Casablanca",
    adresse_projet: stepperData.adresse_projet || "N/A",
    gps_coordinates: stepperData.gps_coordinates || "N/A",
    regime_foncier: stepperData.regime_foncier || "ACQUISITION",
    titre_foncier: stepperData.titre_foncier || null,
    nature_projet: stepperData.nature_projet || "CREATION",
    secteur_activite: resolvedSecteur,
    branche_activite: resolvedBranche,
    emplois_directs: stepperData.emplois_directs !== undefined ? parseInt(stepperData.emplois_directs, 10) : 1,
    is_activite_prioritaire: autoIsPrioritaire,
    banque_partenaire: stepperData.banque_partenaire || "AWB",
    capex_etudes: stepperData.capex_etudes !== undefined ? Number(stepperData.capex_etudes) : 0,
    capex_foncier: stepperData.capex_foncier !== undefined ? Number(stepperData.capex_foncier) : 0,
    capex_immeuble: stepperData.capex_immeuble !== undefined ? Number(stepperData.capex_immeuble) : 0,
    capex_infrastructures: stepperData.capex_infrastructures !== undefined ? Number(stepperData.capex_infrastructures) : 0,
    capex_amenagement: stepperData.capex_amenagement !== undefined ? Number(stepperData.capex_amenagement) : 0,
    capex_materiel: stepperData.capex_materiel !== undefined ? Number(stepperData.capex_materiel) : 0,
    capex_divers: stepperData.capex_divers !== undefined ? Number(stepperData.capex_divers) : 0,
    mode_financement: stepperData.mode_financement || "100_FONDS_PROPRES",
    part_fonds_propres: stepperData.part_fonds_propres !== undefined ? Number(stepperData.part_fonds_propres) : 100,
    montant_dette: stepperData.montant_dette !== undefined ? Number(stepperData.montant_dette) : 0,
    annee_demarrage: stepperData.annee_demarrage !== undefined ? parseInt(stepperData.annee_demarrage, 10) : 2026,
    ca_cible_croisiere: stepperData.ca_cible_croisiere !== undefined ? Number(stepperData.ca_cible_croisiere) : 0,
    profil_montee_charge: stepperData.profil_montee_charge || "STANDARD",
    ratio_cogs: stepperData.ratio_cogs !== undefined ? Number(stepperData.ratio_cogs) : 25,
    salaire_moyen_brut: stepperData.salaire_moyen_brut !== undefined ? Number(stepperData.salaire_moyen_brut) : 0,
    part_export: stepperData.part_export !== undefined ? Number(stepperData.part_export) : 0,
    dette_taux: stepperData.dette_taux !== undefined && stepperData.dette_taux !== null && stepperData.dette_taux !== "" ? Number(stepperData.dette_taux) : null,
    dette_duree: stepperData.dette_duree !== undefined && stepperData.dette_duree !== null && stepperData.dette_duree !== "" ? parseInt(stepperData.dette_duree, 10) : null,
  };

  let stepperInputRecord = await TpmeStepperInput.findOne({
    where: { dossier_id: dossier.id },
  });

  if (stepperInputRecord) {
    await stepperInputRecord.update(stepperFields);
  } else {
    stepperInputRecord = await TpmeStepperInput.create(stepperFields);
  }

  // Enregistrement des 3 documents dans Document et association des DocumentRequirement respectifs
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
      uploader_id: req.user?.id || dossier.client_id || 1,
    });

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

  if (fileFiscale) await saveDocumentAndRequirement(fileFiscale, "Attestation de Régularité Fiscale");
  if (fileRC) await saveDocumentAndRequirement(fileRC, "Registre de Commerce (RC)");
  if (fileCNSS) await saveDocumentAndRequirement(fileCNSS, "Attestation d'Affiliation CNSS");

  // Récupérer le programme associé (via test_id ou programme lié) pour obtenir math_config
  let program = null;
  if (dossier.test_id) {
    const test = await TestElegibilite.findByPk(dossier.test_id);
    if (test && test.programmesEligibles) {
      const progs = test.programmesEligibles;
      let firstProgId = null;
      if (Array.isArray(progs) && progs.length > 0) {
        firstProgId = typeof progs[0] === "object" ? progs[0].id : progs[0];
      }
      if (firstProgId) {
        program = await Program.findByPk(firstProgId);
      }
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

  // Calcul déterministe des projections financières
  const stepperPayload = stepperInputRecord.toJSON ? stepperInputRecord.toJSON() : stepperInputRecord;
  const projections = financialEngineService.calculateCompleteProjections(stepperPayload, mathConfig);

  // Bascule du statut vers AI_DRAFTING, current_step_progress = 2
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
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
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
      title: "Données du projet & Documents transmis pour instruction",
      message: `Le client a soumis les données du projet et les documents requis pour le dossier #${dossier.id}. Instruction et modélisation financière en cours.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: String(userId), type: userRole },
    });
  } catch (logErr) {
    console.warn("[submitStepperWithDocuments] logActivity non-blocking warning:", logErr?.message || logErr);
  }

  // Initialisation immédiate et déterministe de DossierData (garantit que le rapport et le studio sont disponibles sans délai)
  try {
    await dossierPipelineService.ensureDossierDataInitialized(dossier.id);
  } catch (initErr) {
    console.warn("[submitStepperWithDocuments] ensureDossierDataInitialized warning:", initErr?.message || initErr);
  }

  // Déclenchement via la file d'attente persistante MySQL (Transactional Outbox)
  await jobQueueEngine.dispatch(
    "MLOPS_DISPATCH",
    {
      dossierId: dossier.id,
      files: {
        file_fiscale: fileFiscale?.path || "",
        file_rc: fileRC?.path || "",
        file_cnss: fileCNSS?.path || "",
      },
      financial_data: projections,
      stepper_data: stepperFields,
    },
    {
      priority: 10,
      idempotencyKey: `mlops_${dossier.id}_${Date.now()}`,
    }
  );

  // Retourne immédiatement 202 Accepted
  return api.ok(
    res,
    {
      message: "Dossier et pièces soumis avec succès. Instruction technique et financière en cours.",
      dossier,
    },
    202
  );
});

// Délégation de submitAllDocuments vers submitStepperWithDocuments
exports.submitAllDocuments = asyncHandler(async (req, res, next) => {
  return exports.submitStepperWithDocuments(req, res, next);
});

// 4. Supprimer un document et le supprimer du disque + BDD + réinitialiser/supprimer la requirement associée
exports.deleteDocument = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const documentId = parseInt(req.params.documentId, 10);

  if (isNaN(dossierId) || dossierId <= 0 || isNaN(documentId) || documentId <= 0) {
    throw new ValidationError("Paramètres d'identifiant invalides.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  if (req.user.role === "CLIENT" && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (req.user.role === "CLIENT" && dossier.status !== "AWAITING_INPUTS") {
    throw new ValidationError(
      `Modifications impossibles : Le dossier est au statut '${dossier.status}'.`
    );
  }

  const document = await Document.findOne({
    where: { id: documentId, dossier_id: dossierId },
  });

  if (!document) {
    throw new NotFoundError("Document introuvable.");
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

/**
 * GET /api/dossiers/:dossierId/files/:filename
 * Téléchargement sécurisé d'un fichier privé de dossier avec contrôle d'accès strict
 */
exports.downloadDossierFile = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  if (isNaN(dossierId) || dossierId <= 0) {
    throw new ValidationError("ID de dossier invalide.");
  }

  const rawFilename = req.params.filename;
  if (!rawFilename || typeof rawFilename !== "string") {
    throw new ValidationError("Nom de fichier requis.");
  }

  // Assainissement strict contre le Path Traversal
  const safeFilename = path.basename(rawFilename);
  if (safeFilename !== rawFilename || safeFilename.includes("..") || safeFilename.includes("\0")) {
    throw new ValidationError("Nom de fichier invalide.");
  }

  // 1. Vérification de l'existence du dossier
  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  // 2. Contrôle des droits d'accès
  const isClient = req.user.role === "CLIENT";
  const isAdminOrConsultant =
    req.user.isAdminTable ||
    req.user.role === "Administrateur" ||
    req.user.role === "Consultant";

  if (isClient && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé aux fichiers de ce dossier.");
  }

  if (!isClient && !isAdminOrConsultant) {
    throw new ForbiddenError("Accès non autorisé.");
  }

  // 3. Résolution du chemin sur disque
  const uploadsBaseDir = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(__dirname, "../uploads");

  const dossierFilePath = path.join(uploadsBaseDir, "dossiers", String(dossierId), safeFilename);
  const reportFilePath = path.join(uploadsBaseDir, "reports", safeFilename);

  let targetFilePath = null;
  if (fs.existsSync(dossierFilePath)) {
    targetFilePath = dossierFilePath;
  } else if (safeFilename.startsWith(`Rapport_Investissement_${dossierId}_`) && fs.existsSync(reportFilePath)) {
    targetFilePath = reportFilePath;
  } else {
    // Vérifier si le fichier correspond à un Document en base
    const doc = await Document.findOne({
      where: {
        dossier_id: dossierId,
        [Op.or]: [{ filename: safeFilename }, { original_name: safeFilename }],
      },
    });

    if (doc && doc.file_path) {
      const candidate = path.resolve(uploadsBaseDir, "..", doc.file_path);
      if (candidate.startsWith(path.resolve(uploadsBaseDir)) && fs.existsSync(candidate)) {
        targetFilePath = candidate;
      }
    }
  }

  if (!targetFilePath || !fs.existsSync(targetFilePath)) {
    throw new NotFoundError("Fichier introuvable sur le serveur.");
  }

  // Vérification de confinement de répertoire (Directory Traversal Defense)
  const resolvedTarget = path.resolve(targetFilePath);
  const resolvedBase = path.resolve(uploadsBaseDir);
  if (!resolvedTarget.startsWith(resolvedBase)) {
    throw new ForbiddenError("Accès interdit.");
  }

  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.sendFile(resolvedTarget);
});

/**
 * GET /uploads/reports/:filename
 * Téléchargement sécurisé d'un rapport PDF avec extraction du dossierId et contrôle de propriété
 */
exports.downloadReportFile = asyncHandler(async (req, res) => {
  const rawFilename = req.params.filename;
  const safeFilename = path.basename(rawFilename);

  if (safeFilename !== rawFilename || safeFilename.includes("..") || safeFilename.includes("\0")) {
    throw new ValidationError("Nom de fichier invalide.");
  }

  // Extraction du dossierId à partir de Rapport_Investissement_<dossierId>_...
  const match = safeFilename.match(/^Rapport_Investissement_(\d+)_/i);
  let dossierId = match ? parseInt(match[1], 10) : null;

  if (!dossierId) {
    const doc = await Document.findOne({ where: { filename: safeFilename } });
    if (doc) dossierId = doc.dossier_id;
  }

  if (!dossierId) {
    throw new NotFoundError("Rapport introuvable.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) throw new NotFoundError("Dossier associé introuvable.");

  const isClient = req.user.role === "CLIENT";
  const isAdminOrConsultant =
    req.user.isAdminTable ||
    req.user.role === "Administrateur" ||
    req.user.role === "Consultant";

  if (isClient && String(dossier.client_id) !== String(req.user.id)) {
    throw new ForbiddenError("Accès non autorisé à ce rapport.");
  }

  if (!isClient && !isAdminOrConsultant) {
    throw new ForbiddenError("Accès non autorisé.");
  }

  const uploadsBaseDir = process.env.UPLOADS_DIR
    ? path.resolve(process.env.UPLOADS_DIR)
    : path.join(__dirname, "../uploads");

  const reportFilePath = path.join(uploadsBaseDir, "reports", safeFilename);
  const resolvedTarget = path.resolve(reportFilePath);
  const resolvedBase = path.resolve(uploadsBaseDir);

  if (!resolvedTarget.startsWith(resolvedBase) || !fs.existsSync(resolvedTarget)) {
    throw new NotFoundError("Fichier de rapport introuvable sur le disque.");
  }

  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.sendFile(resolvedTarget);
});
