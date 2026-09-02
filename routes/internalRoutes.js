const express = require("express");
const router = express.Router();
const internalController = require("../controllers/internalController");

// Route sécurisée pour la réception des résultats du microservice Python
router.post("/webhook/dossier-completed", internalController.handleDossierCompletedWebhook);

module.exports = router;
