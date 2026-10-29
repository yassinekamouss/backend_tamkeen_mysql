const express = require("express");
const router = express.Router();
const {
  verifierElegibilite,
  verifierElegibiliteAuth,
  getPhonesByEmail,
} = require("../controllers/testController");
// Importer le contrôleur pour les tests
const testController = require("../controllers/testController");
const validate = require("../middlewares/validate");
const authClient = require("../middlewares/authClient");
const authAdmin = require("../middlewares/authAdmin");
const agentLimiter = require("../middlewares/agentLimiter");
const validateAgentPayload = require("../middlewares/agentValidator");
const protectContactPreference = require("../middlewares/protectContactPreference");

// Route protégée pour les clients authentifiés
router.post(
  "/eligibilite/me",
  authClient,
  validate({
    body: {
      email: { required: true, type: "string" },
      applicantType: {
        required: true,
        type: "string",
        enum: ["physique", "morale"],
      },
      secteurTravail: { required: true, type: "string" },
      region: { required: true, type: "string" },
    },
  }),
  verifierElegibiliteAuth
);

// Route publique
router.post(
  "/eligibilite",
  validate({
    body: {
      email: { required: true, type: "string" },
      applicantType: {
        required: true,
        type: "string",
        enum: ["physique", "morale"],
      },
      secteurTravail: { required: true, type: "string" },
      region: { required: true, type: "string" },
    },
  }),
  verifierElegibilite
);

// Consultation des tests par ID (authClient avec contrôle de propriété ou override admin)
router.get("/eligibilite/personne/:id", authClient, testController.getTestsByPersonneId);
router.get("/eligibilite/user/:id", authClient, testController.getTestsByPersonneId);

// Liste globale des tests avec filtres/pagination (Admin uniquement)
router.get("/eligibilite", authAdmin, testController.getAllTests);

// Récupération des téléphones associés (Client authentifié ou Admin)
router.get("/eligibilite/phones", authClient, getPhonesByEmail);

// PATCH /test/eligibilite/:id/contact (Client propriétaire, Admin ou jeton de test signé)
router.patch(
  "/eligibilite/:id/contact",
  protectContactPreference,
  testController.updateContactPreference
);

const agentController = require("../controllers/agentController");

// Agent IA Consultant (Conseils de remédiation) protégé par Rate Limiting et Validation de Payload
router.post(
  "/eligibilite/agent",
  agentLimiter,
  validateAgentPayload,
  agentController.consultAgent
);

module.exports = router;

