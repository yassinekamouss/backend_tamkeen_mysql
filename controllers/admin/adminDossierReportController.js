const Dossier = require("../../models/Dossier");
const User = require("../../models/User");
const { prepareDossierReportData, generatePdfInternal } = require("../../services/pdfReportService");
const dossierNotificationService = require("../../services/dossierNotificationService");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");
const { logActivity } = require("../../utils/activity");

/**
 * 3. GET /api/admin/dossiers/:dossierId/render-report : Rendu HTML Handlebars
 */
exports.renderDossierReport = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const { dossier, htmlContent } = await prepareDossierReportData(dossierId, {
    is_draft_volet_1: false,
  });

  if (dossier && req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  return api.ok(res, {
    htmlContent,
  });
});

/**
 * 3.5 POST /api/admin/dossiers/:dossierId/generate-pdf : Génération PDF et livraison
 */
exports.generatePdfReport = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  try {
    const result = await generatePdfInternal(dossierId, {
      is_draft_volet_1: dossier.plan_type === "PLAN_1",
    });

    return api.ok(res, {
      message: "PDF généré avec succès.",
      document: result.document,
      pdfUrl: result.pdfUrl,
      dossierStatus: result.dossier.status,
    });
  } catch (error) {
    console.error("Erreur génération PDF:", error);
    return api.error(res, error.message || "Erreur lors de la génération du PDF.", 500);
  }
});

/**
 * 3.6 POST /api/admin/dossiers/:dossierId/retry-pdf : Relance manuelle de la génération PDF en échec
 */
exports.retryPdfGeneration = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  if (dossier.status !== "GENERATION_FAILED") {
    return api.error(
      res,
      `Action réservée aux dossiers ayant échoué (statut actuel: '${dossier.status}').`,
      400
    );
  }

  try {
    const isDraftVolet1 = dossier.plan_type === "PLAN_1";
    const result = await generatePdfInternal(dossierId, {
      is_draft_volet_1: isDraftVolet1,
    });

    // Émettre les événements socket
    const io = req.app.get("io");
    if (io) {
      io.emit("dossier:delivered", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
        documentId: result.document?.id,
      });
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
        status: dossier.status,
      });
    }

    // Envoi de notification email au client
    try {
      await dossierNotificationService.sendPdfDeliveredEmail(dossier, { isRetry: true });
    } catch (mailErr) {
      console.warn("[retryPdfGeneration] Notification email non bloquante:", mailErr?.message);
    }

    // Log d'activité
    await logActivity(req, {
      type: "dossier_pdf_retried",
      title: "Génération PDF relancée",
      message: `La génération du PDF pour le dossier #${dossier.id} a été relancée avec succès par l'administrateur.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: String(req.user.id), type: req.user.role },
    });

    return api.ok(res, {
      message: "Génération PDF relancée et terminée avec succès.",
      document: result.document,
      pdfUrl: result.pdfUrl,
      dossierStatus: result.dossier.status,
    });
  } catch (error) {
    console.error("[retryPdfGeneration] Échec lors de la réévaluation PDF:", error);
    dossier.status = "GENERATION_FAILED";
    await dossier.save();

    return api.error(
      res,
      `Nouvel échec de génération PDF: ${error.message}`,
      500
    );
  }
});
