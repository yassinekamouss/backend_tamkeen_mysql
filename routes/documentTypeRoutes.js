const express = require("express");
const router = express.Router();
const documentTypeController = require("../controllers/documentTypeController");
const authMiddleware = require("../middlewares/authMiddleware");

// Routes accessibles pour les clients authentifiés
router.use(authMiddleware);

// Récupérer les types actifs pour la liste déroulante côté client
router.get("/active", documentTypeController.getActiveDocumentTypes);

module.exports = router;
