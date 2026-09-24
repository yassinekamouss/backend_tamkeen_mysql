const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const User = require("../models/User");
const { generatePdfInternal } = require("./adminDossierController");
const sendEmail = require("../utils/email");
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
    return api.error(res, "dossierId et result_json (données du projet) sont requis.", 400);
  }

  const numericDossierId = parseInt(dossierId, 10);
  if (isNaN(numericDossierId) || numericDossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(numericDossierId, {
    include: [{ model: User, as: "client" }],
  });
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

  const io = req.app.get("io");

  // 2. Vérification de dossier.plan_type
  if (dossier.plan_type === "PLAN_1") {
    // --- VOLET 1 (Automatisé Low-Cost) : Génération PDF Puppeteer asynchrone avec filigrane brouillon ---
    console.log(`[Webhook Internal] Plan 1 détecté pour dossier #${dossier.id} - Lancement génération PDF Volet 1...`);

    // Répondre immédiatement au microservice appelant
    res.status(200).json({
      success: true,
      message: "Webhook reçu. Génération PDF Volet 1 initiée.",
      dossierId: dossier.id,
      planType: dossier.plan_type,
    });

    // Exécution asynchrone sécurisée
    setImmediate(async () => {
      try {
        const result = await generatePdfInternal(dossier.id, { is_draft_volet_1: true });

        console.log(`[Webhook Internal] PDF Volet 1 généré avec succès pour le dossier #${dossier.id}`);

        // Émission Socket.IO dossier:delivered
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
            console.warn("[Webhook Internal] Échec notification socket delivered:", socketErr?.message);
          }
        }

        // Log d'activité
        try {
          await logActivity(req, {
            type: "dossier_delivered",
            title: "Livrable PDF Volet 1 prêt",
            message: `Le rapport d'investissement (Volet 1) du dossier #${dossier.id} a été généré et délivré avec succès.`,
            entity: { kind: "dossier", id: String(dossier.id) },
            actor: { id: "SYSTEM", type: "SYSTEM" },
          });
        } catch (logErr) {
          console.warn("[Webhook Internal] Erreur logActivity delivered:", logErr?.message);
        }

        // Envoi de l'email au client
        try {
          const clientEmail = dossier.client?.email;
          if (clientEmail) {
            const emailHtml = `
              <div style="font-family: Arial, sans-serif; color: #1e293b;">
                <h2 style="color: #1e3a8a;">Votre Rapport d'Investissement est Prêt ! 🎉</h2>
                <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
                <p>Votre dossier d'investissement (#${dossier.id}) a été instruit et structuré avec succès par notre équipe d'experts.</p>
                <p>Vous pouvez dès à présent consulter et télécharger votre rapport prévisionnel directement depuis votre espace client.</p>
                <hr/>
                <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
              </div>
            `;
            await sendEmail(
              clientEmail,
              `[masubvention.ma] Votre Rapport d'Investissement #${dossier.id} est disponible !`,
              emailHtml
            );
          }
        } catch (emailErr) {
          console.warn("[Webhook Internal] Échec envoi email client:", emailErr?.message);
        }
      } catch (pdfErr) {
        console.error(`[Webhook Internal Error] Échec génération PDF dossier #${dossier.id}:`, pdfErr);

        try {
          dossier.status = "GENERATION_FAILED";
          await dossier.save();

          if (io) {
            io.to("admins").emit("dossier:generation_failed", {
              dossierId: dossier.id,
              clientId: dossier.client_id,
              status: "GENERATION_FAILED",
              error: pdfErr?.message || "Erreur de génération PDF Puppeteer",
            });
            io.emit("dossier:status_updated", {
              dossierId: dossier.id,
              status: "GENERATION_FAILED",
            });
          }

          await logActivity(req, {
            type: "dossier_generation_failed",
            title: "Échec de génération PDF (Volet 1)",
            message: `La génération automatique du PDF pour le dossier #${dossier.id} a échoué: ${pdfErr?.message}`,
            entity: { kind: "dossier", id: String(dossier.id) },
            actor: { id: "SYSTEM", type: "SYSTEM" },
          });
        } catch (cleanupErr) {
          console.error("[Webhook Internal] Erreur lors du marquage GENERATION_FAILED:", cleanupErr);
        }
      }
    });

    return;
  } else {
    // --- VOLET 2 (Premium Expert) : Passage en revue consultant ---
    dossier.status = "CONSULTANT_REVIEW";
    dossier.current_step_progress = 3;
    await dossier.save();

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

    try {
      await logActivity(req, {
        type: "dossier_ai_draft_completed",
        title: "Instruction préliminaire finalisée (Volet 2)",
        message: `L'instruction préliminaire et la structuration des données pour le dossier #${dossier.id} sont terminées. Statut passé à CONSULTANT_REVIEW pour validation et finalisation par le consultant expert.`,
        entity: { kind: "dossier", id: String(dossier.id) },
        actor: { id: "MLOPS_PIPELINE", type: "SYSTEM" },
      });
    } catch (logErr) {
      console.warn("[Webhook Internal] Erreur logActivity:", logErr?.message);
    }

    console.log(`[Webhook Internal] Dossier #${dossier.id} mis à jour vers CONSULTANT_REVIEW.`);

    return api.ok(res, {
      message: "Webhook traité avec succès. Dossier mis à jour en CONSULTANT_REVIEW.",
      dossierId: dossier.id,
      status: dossier.status,
    });
  }
});
