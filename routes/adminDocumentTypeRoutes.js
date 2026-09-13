const express = require("express");
const router = express.Router();
const documentTypeController = require("../controllers/documentTypeController");
const authAdmin = require("../middlewares/authAdmin");
const authorizeRole = require("../middlewares/authorizeRole");

// Les gestionnaires de types de documents nécessitent d'être connecté à l'espace admin/consultant
router.use(authAdmin);

// Lecture accessible pour les administrateurs et les consultants
router.get("/", documentTypeController.getAllDocumentTypes);
router.get("/active", documentTypeController.getActiveDocumentTypes);

// Seul un Administrateur peut créer, modifier ou supprimer un type de document
router.use(authorizeRole("Administrateur"));

router.post("/", documentTypeController.createDocumentType);
router.put("/:id", documentTypeController.updateDocumentType);
router.delete("/:id", documentTypeController.deleteDocumentType);

module.exports = router;
