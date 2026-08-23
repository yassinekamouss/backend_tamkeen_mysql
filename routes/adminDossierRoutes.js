const express = require("express");
const router = express.Router();
const adminDossierController = require("../controllers/adminDossierController");
const authMiddleware = require("../middlewares/authMiddleware");
const authorizeRole = require("../middlewares/authorizeRole");

// Sécurisation globale : Authentification + Rôles ADMIN / CONSULTANT
router.use(authMiddleware);
router.use(authorizeRole("ADMIN", "CONSULTANT"));

// Liste paginée des dossiers avec filtres
router.get("/", adminDossierController.getDossiers);

// Vue 360° d'un dossier
router.get("/:dossierId", adminDossierController.getDossierById);

// Rendu HTML Handlebars (wrapper API format)
router.get("/:dossierId/render-report", adminDossierController.renderDossierReport);

// Édition manuelle du JSON structuré par le consultant
router.put("/:dossierId/data", adminDossierController.updateDossierData);

// Création d'une demande complémentaire (Plan 2)
router.post("/:dossierId/requests", adminDossierController.createConsultantRequest);

// Bascule FSM vers AWAITING_CLIENT_INFO (Transaction + Email)
router.post("/:dossierId/return-to-client", adminDossierController.returnToClient);

// Clôture FSM vers DELIVERED (Transaction + Email)
router.post("/:dossierId/validate", adminDossierController.validateDossier);

module.exports = router;
