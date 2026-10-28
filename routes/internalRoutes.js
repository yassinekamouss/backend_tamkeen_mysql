const express = require("express");
const router = express.Router();
const internalController = require("../controllers/internalController");
const internalAuthMiddleware = require("../middlewares/internalAuthMiddleware");

// Route sécurisée pour la réception des résultats du microservice Python
router.post(
  "/webhook/dossier-completed",
  internalAuthMiddleware,
  internalController.handleDossierCompletedWebhook
);

module.exports = router;
