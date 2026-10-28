const fs = require("fs");
const path = require("path");
const axios = require("axios");

const Dossier = require("../../models/Dossier");
const User = require("../../models/User");
const Document = require("../../models/Document");
const DocumentRequirement = require("../../models/DocumentRequirement");
const TpmeStepperInput = require("../../models/TpmeStepperInput");
const Program = require("../../models/Program");
const TestElegibilite = require("../../models/TestElegibilite");
const financialEngineService = require("../../services/financialEngineService");
const dossierPipelineService = require("../../services/dossierPipelineService");
const jobQueueEngine = require("../../services/queue/jobQueueEngine");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");
const { logActivity } = require("../../utils/activity");

/**
 * 10. PUT /api/admin/dossiers/:dossierId/stepper-update : Sauvegarde ou édition du Stepper par le consultant
 */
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
        const fullFilePath = path.join(__dirname, "..", "..", "uploads", "dossiers", String(dossierId), refInfo.filename);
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
      return path.isAbsolute(cleanRel) ? cleanRel : path.join(__dirname, "..", "..", cleanRel);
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

    // Déclenchement via la file d'attente persistante MySQL (Transactional Outbox)
    if (hasAtLeastOneFile) {
      await jobQueueEngine.dispatch(
        "MLOPS_DISPATCH",
        {
          dossierId: dossier.id,
          files: {
            file_fiscale: resolvedFiscalePath || "",
            file_rc: resolvedRCPath || "",
            file_cnss: resolvedCNSSPath || "",
          },
          financial_data: projections,
          stepper_data: stepperPayload,
        },
        {
          priority: 10,
          idempotencyKey: `mlops_${dossier.id}_${Date.now()}`,
        }
      );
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
