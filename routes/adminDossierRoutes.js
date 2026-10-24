const express = require("express");
const router = express.Router();
const adminDossierController = require("../controllers/adminDossierController");
const authMiddleware = require("../middlewares/authMiddleware");
const authorizeRole = require("../middlewares/authorizeRole");
const upload = require("../utils/uploadHelper");

// Sécurisation globale : Authentification + Rôles table admins (Administrateur / Consultant)
router.use(authMiddleware);
router.use(authorizeRole("Administrateur", "Consultant"));

// Liste paginée des dossiers avec filtres
router.get("/", adminDossierController.getDossiers);

// Vue 360° d'un dossier
router.get("/:dossierId", adminDossierController.getDossierById);

// Rendu HTML Handlebars (wrapper API format)
router.get("/:dossierId/render-report", adminDossierController.renderDossierReport);

// POST /api/admin/dossiers/:dossierId/generate-pdf : Génération PDF
router.post("/:dossierId/generate-pdf", adminDossierController.generatePdfReport);

// POST /api/admin/dossiers/:dossierId/retry-pdf : Relance de la génération PDF
router.post("/:dossierId/retry-pdf", adminDossierController.retryPdfGeneration);

// Édition manuelle du JSON structuré par le consultant
router.put("/:dossierId/data", adminDossierController.updateDossierData);

// Recalcul dynamique des projections financières à la volée
router.put("/:dossierId/recalculate", adminDossierController.recalculateDossierFinancials);

// POST /api/admin/dossiers/:dossierId/requests : Demande d'information/fichier (Plan 2)
router.post("/:dossierId/requests", adminDossierController.createDossierRequest);
router.post("/:dossierId/requests/:requestId/reply", upload.single("file"), adminDossierController.replyToRequest);
router.put("/:dossierId/requests/:requestId/resolve", adminDossierController.resolveRequest);

// Assigner dossier
router.put("/:dossierId/assign", adminDossierController.assignDossier);

// Bascule FSM vers AWAITING_CLIENT_INFO (Transaction + Email)
router.post("/:dossierId/return-to-client", adminDossierController.returnToClient);

// Clôture FSM vers DELIVERED (Transaction + Email)
router.post("/:dossierId/validate", adminDossierController.validateDossier);

// Expédition rapide 1-clic pour Plan 1
router.post("/:dossierId/fast-track-deliver", adminDossierController.fastTrackDeliver);

// Édition ou complétion des paramètres Stepper par le consultant avec upload optionnel de pièces (Plan 2 & 3)
const stepperUpload = upload.fields([
  { name: "file_fiscale", maxCount: 1 },
  { name: "file_rc", maxCount: 1 },
  { name: "file_cnss", maxCount: 1 },
]);
router.put("/:dossierId/stepper-update", stepperUpload, adminDossierController.consultantSaveStepper);
router.post("/:dossierId/stepper-update", stepperUpload, adminDossierController.consultantSaveStepper);

// Mise à jour de la timeline de postulation (Plan 3)
router.put("/:dossierId/postulation-step", adminDossierController.updatePostulationTimeline);

module.exports = router;
