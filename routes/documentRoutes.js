const express = require("express");
const router = express.Router();
const documentController = require("../controllers/documentController");
const clientDossierController = require("../controllers/clientDossierController");
const clientRequestController = require("../controllers/clientRequestController");
const authMiddleware = require("../middlewares/authMiddleware");
const upload = require("../utils/uploadHelper");

// Toutes les routes de gestion des documents nécessitent une authentification
router.use(authMiddleware);

// Créer un nouveau dossier à partir d'un test
router.post("/", clientDossierController.createDossier);

// Récupérer la checklist dynamique
router.get("/:dossierId/requirements", documentController.getDossierRequirements);

// Télécharger un fichier privé de dossier sous authentification et vérification de propriété
router.get("/:dossierId/files/:filename", documentController.downloadDossierFile);

// Téléverser un fichier et le lier à la checklist
router.post(
  "/:dossierId/documents",
  upload.single("file"),
  documentController.uploadDocument
);

// Supprimer définitivement un document (du disque et de la BDD)
router.delete("/:dossierId/documents/:documentId", documentController.deleteDocument);

// Déclencheur manuel : valider les pièces et passer au statut AI_DRAFTING
router.post("/:dossierId/submit-inputs", documentController.submitInputs);

// Nouvelle méthode de soumission stricte des 4 pièces (rétrocompatibilité)
router.post(
  "/:dossierId/submit-all-documents",
  upload.fields([
    { name: "file_fiscale", maxCount: 1 },
    { name: "file_rc", maxCount: 1 },
    { name: "file_cnss", maxCount: 1 },
    { name: "file_excel", maxCount: 1 },
  ]),
  documentController.submitAllDocuments
);

// Soumission Stepper + 3 documents PDF (Flow V3 sans Excel)
router.post(
  "/:dossierId/stepper-submit",
  upload.fields([
    { name: "file_fiscale", maxCount: 1 },
    { name: "file_rc", maxCount: 1 },
    { name: "file_cnss", maxCount: 1 },
  ]),
  documentController.submitStepperWithDocuments
);

// Sélectionner un plan (Plan 1, Plan 2 ou Plan 3)
router.post("/:dossierId/select-plan", clientDossierController.selectPlan);

// Mettre à niveau le plan (Upgrade)
router.post("/:dossierId/upgrade-plan", clientDossierController.upgradePlan);

// Déléguer le montage du dossier au consultant (Plan 2 & 3)
router.post("/:dossierId/delegate", clientDossierController.delegateStepper);

// --- Système de Requêtes (Plan 2 & 3) ---
router.get("/:dossierId/requests", clientRequestController.getRequests);
router.post("/:dossierId/requests", clientRequestController.createRequest);
router.post("/:dossierId/requests/:requestId/reply", upload.single("file"), clientRequestController.replyToRequest);

module.exports = router;
