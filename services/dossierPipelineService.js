const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const documentParserService = require("./documentParserService");
const aiGeneratorService = require("./aiGeneratorService");

/**
 * Worker / Orchestrateur de Pipeline FSM (Asynchrone et Non-Bloquant)
 */
exports.processDossier = async (dossierId, io = null) => {
  console.log(`[Pipeline MLOps] Démarrage du traitement asynchrone pour le dossier #${dossierId}...`);

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    console.error(`[Pipeline Error] Dossier #${dossierId} introuvable.`);
    return;
  }

  try {
    // 1. Parsing multi-format des pièces justificatives
    console.log(`[Pipeline MLOps] Étape 1/3: Parsing des documents du dossier #${dossierId}...`);
    const extractedText = await documentParserService.parseAllDossierDocuments(dossierId);

    // 2. Extraction structurée LLM & Hydratation Handlebars
    console.log(`[Pipeline MLOps] Étape 2/3: Extraction LLM & Hydratation du rapport pour le dossier #${dossierId}...`);
    const { extractedJson } = await aiGeneratorService.generateReportDataAndHtml(
      extractedText,
      dossier
    );

    // 3. Persistance dans la table dossier_data (Upsert)
    console.log(`[Pipeline MLOps] Étape 3/3: Sauvegarde des données extraites (DossierData)...`);
    let dossierData = await DossierData.findOne({
      where: { dossier_id: dossierId },
    });

    if (dossierData) {
      dossierData.extracted_json = extractedJson;
      dossierData.is_validated_by_consultant = false;
      await dossierData.save();
    } else {
      dossierData = await DossierData.create({
        dossier_id: dossierId,
        extracted_json: extractedJson,
        is_validated_by_consultant: false,
      });
    }

    // 4. Transition d'état FSM vers CONSULTANT_REVIEW
    dossier.status = "CONSULTANT_REVIEW";
    dossier.current_step_progress = 3;
    await dossier.save();

    console.log(
      `[Pipeline MLOps] Succès ! Dossier #${dossierId} passé au statut 'CONSULTANT_REVIEW' (Étape 3).`
    );

    // 5. Émission d'événement Socket.IO pour rafraîchissement temps réel
    if (io) {
      io.emit("dossier:ai_draft_completed", {
        dossierId: dossier.id,
        clientId: dossier.client_id,
        status: dossier.status,
        step: dossier.current_step_progress,
      });
    }
  } catch (err) {
    console.error(
      `[Pipeline MLOps Error] Échec du traitement du dossier #${dossierId}:`,
      err
    );

    // Capture d'erreur et repli FSM sécurisé sans crasher le serveur
    try {
      // Émission socket en cas d'erreur
      if (io) {
        io.emit("dossier:ai_draft_failed", {
          dossierId: dossier.id,
          error: err.message,
        });
      }
    } catch (e) {
      console.warn("Émission socket d'erreur échouée:", e?.message);
    }
  }
};
