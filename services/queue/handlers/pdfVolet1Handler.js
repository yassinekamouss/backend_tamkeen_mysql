const Dossier = require("../../../models/Dossier");
const User = require("../../../models/User");
const { generatePdfInternal } = require("../../pdfReportService");
const dossierNotificationService = require("../../dossierNotificationService");
const { logActivity } = require("../../../utils/activity");

/**
 * Handler de tâche PDF_VOLET_1_DISPATCH
 * Exécute la génération du PDF Volet 1 via le worker pool et notifie le client.
 */
async function pdfVolet1Handler(payload, context = {}) {
  const { dossierId } = payload;
  if (!dossierId) {
    throw new Error("Payload invalide : dossierId manquant.");
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [{ model: User, as: "client" }],
  });

  if (!dossier) {
    throw new Error(`Dossier #${dossierId} introuvable en base.`);
  }

  console.log(`[JobQueue -> PDF Volet 1] Lancement de la génération pour le dossier #${dossierId}...`);

  // Génération régulée via le Worker Pool Puppeteer durci
  const result = await generatePdfInternal(dossierId, { is_draft_volet_1: true });

  console.log(`[JobQueue -> PDF Volet 1] PDF généré avec succès pour le dossier #${dossierId}.`);

  // Émission Socket.IO si l'instance io est disponible dans le contexte
  const io = context.io;
  if (io) {
    try {
      io.emit("dossier:delivered", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: "DELIVERED",
        documentId: result.document?.id,
      });
      io.emit("dossier:status_updated", {
        dossierId: dossier.id,
        status: "DELIVERED",
      });
    } catch (socketErr) {
      console.warn("[JobQueue -> PDF Volet 1] Échec notification socket delivered:", socketErr?.message);
    }
  }

  // Journal d'activité système
  try {
    await logActivity(null, {
      type: "dossier_delivered",
      title: "Livrable PDF Volet 1 prêt (Queue)",
      message: `Le rapport d'investissement (Volet 1) du dossier #${dossier.id} a été généré avec succès via la file d'attente persistante.`,
      entity: { kind: "dossier", id: String(dossier.id) },
      actor: { id: "SYSTEM_QUEUE", type: "SYSTEM" },
    });
  } catch (logErr) {
    console.warn("[JobQueue -> PDF Volet 1] Erreur logActivity delivered:", logErr?.message);
  }

  // Envoi d'email au client (protégé contre les doublons via métadonnées)
  const metadata = dossier.metadata || {};
  if (!metadata.volet1_email_sent_at) {
    try {
      await dossierNotificationService.sendPdfDeliveredEmail(dossier, { isRetry: false });
      metadata.volet1_email_sent_at = new Date().toISOString();
      dossier.metadata = metadata;
      await dossier.save();
    } catch (emailErr) {
      console.warn("[JobQueue -> PDF Volet 1] Échec envoi email client:", emailErr?.message);
    }
  } else {
    console.log(
      `[JobQueue -> PDF Volet 1] Email déjà envoyé le ${metadata.volet1_email_sent_at} pour dossier #${dossier.id}. Ignoré pour idempotence.`
    );
  }

  return {
    success: true,
    dossierId: dossier.id,
    documentId: result.document?.id,
    pdfUrl: result.pdfUrl,
  };
}

module.exports = pdfVolet1Handler;
