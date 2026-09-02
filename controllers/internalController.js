const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const { logActivity } = require("../utils/activity");

/**
 * POST /api/internal/webhook/dossier-completed
 * Réception du webhook asynchrone depuis le microservice Python (FastAPI / LangGraph)
 */
exports.handleDossierCompletedWebhook = asyncHandler(async (req, res) => {
  const dossierId = req.body.dossierId || req.body.dossier_id;
  const resultJson = req.body.result_json || req.body.extracted_json;

  console.log(`[Webhook Internal] Webhook reçu pour le dossier #${dossierId}`);

  if (!dossierId || !resultJson) {
    return api.error(res, "dossierId et result_json (données IA) sont requis.", 400);
  }

  const numericDossierId = parseInt(dossierId, 10);
  if (isNaN(numericDossierId) || numericDossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(numericDossierId);
  if (!dossier) {
    return api.error(res, `Dossier #${numericDossierId} introuvable en base.`, 404);
  }

  // 1. Sauvegarde ou mise à jour de la table dossier_data
  let dossierData = await DossierData.findOne({
    where: { dossier_id: numericDossierId },
  });

  if (dossierData) {
    dossierData.extracted_json = resultJson;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: numericDossierId,
      extracted_json: resultJson,
      is_validated_by_consultant: false,
    });
  }

  // 2. Mise à jour du statut du dossier vers CONSULTANT_REVIEW
  dossier.status = "CONSULTANT_REVIEW";
  dossier.current_step_progress = 3;
  await dossier.save();

  // 3. Déclenchement de l'événement Socket.IO pour notifier l'Admin Studio
  const io = req.app.get("io");
  if (io) {
    try {
      io.to("admins").emit("dossier:ai_draft_completed", {
        dossierId: dossier.id,
        status: dossier.status,
        dossierDataId: dossierData.id,
      });
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
        status: dossier.status,
      });
    } catch (socketErr) {
      console.warn("[Webhook Internal] Échec de l'émission Socket.IO:", socketErr?.message);
    }
  }

  // 4. Log d'activité
  try {
    await logActivity(req, {
      type: "dossier_ai_draft_completed",
      title: "Rédaction IA terminée",
      message: `Le microservice Python LangGraph a terminé la génération du JSON structuré pour le dossier #${dossier.id}. Statut passé à CONSULTANT_REVIEW.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: "MLOPS_PIPELINE", type: "SYSTEM" },
    });
  } catch (logErr) {
    console.warn("[Webhook Internal] Erreur logActivity:", logErr?.message);
  }

  console.log(`[Webhook Internal] Dossier #${dossier.id} mis à jour avec succès vers CONSULTANT_REVIEW.`);

  return api.ok(res, {
    message: "Webhook traité avec succès. Dossier mis à jour en CONSULTANT_REVIEW.",
    dossierId: dossier.id,
    status: dossier.status,
  });
});
