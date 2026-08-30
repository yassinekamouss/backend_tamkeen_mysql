const express = require("express");
const router = express.Router();
const documentTypeController = require("../controllers/documentTypeController");
const authAdmin = require("../middlewares/authAdmin");
const authorizeRole = require("../middlewares/authorizeRole");

// Les gestionnaires de types de documents nécessitent d'être administrateur
router.use(authAdmin);
router.use(authorizeRole("Administrateur"));

router.get("/", documentTypeController.getAllDocumentTypes);
router.post("/", documentTypeController.createDocumentType);
router.put("/:id", documentTypeController.updateDocumentType);
router.delete("/:id", documentTypeController.deleteDocumentType);

module.exports = router;
