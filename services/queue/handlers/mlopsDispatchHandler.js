const axios = require("axios");
const path = require("path");
const Dossier = require("../../../models/Dossier");
const User = require("../../../models/User");
const Document = require("../../../models/Document");
const DocumentRequirement = require("../../../models/DocumentRequirement");
const TpmeStepperInput = require("../../../models/TpmeStepperInput");
const TestElegibilite = require("../../../models/TestElegibilite");
const Program = require("../../../models/Program");
const financialEngineService = require("../../financialEngineService");

/**
 * Handler de tâche MLOPS_DISPATCH
 * Exécute l'appel HTTP vers le microservice FastAPI Python avec garanties de reprise sur incident.
 */
async function mlopsDispatchHandler(payload, context = {}) {
  const { dossierId } = payload;
  if (!dossierId) {
    throw new Error("Payload invalide : dossierId manquant.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new Error(`Dossier #${dossierId} introuvable en base de données.`);
  }

  // Idempotence : si le dossier a déjà été traité par l'IA et est passé aux étapes ultérieures
  if (["CONSULTANT_REVIEW", "DELIVERED"].includes(dossier.status)) {
    console.log(
      `[JobQueue -> MLOps] Dossier #${dossierId} déjà en statut '${dossier.status}'. Appel FastAPI ignoré par idempotence.`
    );
    return {
      success: true,
      dossierId,
      status: dossier.status,
      skipped: true,
    };
  }

  // 1. Résolution des chemins de fichiers réels sur le disque
  const resolveDiskPath = async (label) => {
    const reqItem = await DocumentRequirement.findOne({
      where: { dossier_id: dossierId, label },
      include: [{ model: Document, as: "uploadedDocument" }],
    });
    if (reqItem?.uploadedDocument?.file_path) {
      const cleanRel = reqItem.uploadedDocument.file_path.replace(/\\/g, "/");
      return path.isAbsolute(cleanRel) ? cleanRel : path.join(__dirname, "../../..", cleanRel);
    }
    return "";
  };

  const files = payload.files || {
    file_fiscale: await resolveDiskPath("Attestation de Régularité Fiscale"),
    file_rc: await resolveDiskPath("Registre de Commerce (RC)"),
    file_cnss: await resolveDiskPath("Attestation d'Affiliation CNSS"),
  };

  // 2. Récupération des données fraîches si non fournies
  let clientInfo = payload.client_info;
  if (!clientInfo) {
    const clientUser = await User.findByPk(dossier.client_id);
    if (clientUser) {
      clientInfo = {
        id: clientUser.id,
        nom: clientUser.nom,
        prenom: clientUser.prenom,
        email: clientUser.email,
        telephones: clientUser.telephones,
        nomEntreprise: clientUser.nomEntreprise,
      };
    }
  }

  let testData = payload.test_data;
  if (!testData && dossier.test_id) {
    const testRecord = await TestElegibilite.findByPk(dossier.test_id);
    if (testRecord) {
      testData = testRecord.toJSON ? testRecord.toJSON() : testRecord;
    }
  }

  let stepperData = payload.stepper_data;
  if (!stepperData) {
    const stepperRecord = await TpmeStepperInput.findOne({ where: { dossier_id: dossierId } });
    if (stepperRecord) {
      stepperData = stepperRecord.toJSON ? stepperRecord.toJSON() : stepperRecord;
    }
  }

  let financialData = payload.financial_data;
  if (!financialData && stepperData) {
    let program = null;
    if (dossier.test_id && testData?.programmesEligibles) {
      const progs = testData.programmesEligibles;
      const firstProgId = Array.isArray(progs) && progs.length > 0 ? (typeof progs[0] === "object" ? progs[0].id : progs[0]) : null;
      if (firstProgId) program = await Program.findByPk(firstProgId);
    }
    if (!program) {
      program = (await Program.findOne({ where: { has_volets: true } })) || (await Program.findOne());
    }
    const mathConfig = program?.math_config || null;
    financialData = financialEngineService.calculateCompleteProjections(stepperData, mathConfig);
  }

  // 3. Appel HTTP vers FastAPI avec authentification interne, timeout et détection d'erreur
  const mlopsBaseUrl = (process.env.MLOPS_SERVICE_URL || process.env.FASTAPI_URL || "http://localhost:8000").replace(/\/+$/, "");
  const requestUrl = `${mlopsBaseUrl}/api/v1/extract`;
  const internalSecret = process.env.INTERNAL_WEBHOOK_SECRET || process.env.INTERNAL_API_SECRET || "";

  if (!internalSecret) {
    console.warn(
      "[JobQueue -> MLOps] ATTENTION : INTERNAL_WEBHOOK_SECRET non configuré dans le backend Express."
    );
  }

  const headers = {
    "Content-Type": "application/json",
  };
  if (internalSecret) {
    headers["X-Internal-Secret"] = internalSecret;
    headers["Authorization"] = `Bearer ${internalSecret}`;
  }

  console.log(`[JobQueue -> MLOps] Envoi du dossier #${dossierId} vers ${requestUrl}...`);

  let response;
  try {
    response = await axios.post(
      requestUrl,
      {
        dossierId,
        files,
        financial_data: financialData || {},
        stepper_data: stepperData || {},
        test_data: testData || null,
        client_info: clientInfo || null,
      },
      {
        timeout: 60000,
        headers,
      }
    );
    console.log(`[JobQueue -> MLOps] Dossier #${dossierId} accepté avec succès par FastAPI (Statut: ${response.status}).`);
  } catch (error) {
    console.error(`[JobQueue -> MLOps] Erreur lors de l'appel FastAPI pour le dossier #${dossierId} :`, error.message);
    if (error.response) {
      console.error(`[JobQueue -> MLOps] FastAPI a répondu avec le statut ${error.response.status} :`, error.response.data);
    }
    throw error;
  }

  return {
    success: true,
    dossierId,
    status: response.data?.status || "processing",
    statusCode: response.status,
  };

}

module.exports = mlopsDispatchHandler;
