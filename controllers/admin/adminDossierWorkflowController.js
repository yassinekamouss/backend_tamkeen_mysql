const Dossier = require("../../models/Dossier");
const User = require("../../models/User");
const DossierData = require("../../models/DossierData");
const Admin = require("../../models/Admin");
const { generatePdfInternal } = require("../../services/pdfReportService");
const dossierNotificationService = require("../../services/dossierNotificationService");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");
const { logActivity } = require("../../utils/activity");

/**
 * 7. POST /api/admin/dossiers/:dossierId/validate : Clôture FSM, Génération du PDF & Bascule à DELIVERED
 */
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
  try {
    await dossierNotificationService.sendPdfDeliveredEmail(dossier);
  } catch (mailErr) {
    console.warn("[validateDossier] Avertissement: échec envoi email client:", mailErr.message);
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

/**
 * 8. PUT /api/admin/dossiers/:dossierId/assign : Assigner un consultant au dossier
 */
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

/**
 * 9. POST /api/admin/dossiers/:dossierId/fast-track-deliver : Expédition rapide 1-clic pour Plan 1
 */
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
  try {
    await dossierNotificationService.sendFastTrackDeliveredEmail(dossier);
  } catch (mailErr) {
    console.warn("[fastTrackDeliver] Notification email échouée:", mailErr.message);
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

/**
 * 11. PUT /api/admin/dossiers/:dossierId/postulation-step : Mise à jour de la timeline administrative (Plan 3)
 */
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
  try {
    await dossierNotificationService.sendPostulationTimelineEmail(dossier, newStep, notes, reference);
  } catch (mailErr) {
    console.warn("[updatePostulationTimeline] Email warning:", mailErr.message);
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
