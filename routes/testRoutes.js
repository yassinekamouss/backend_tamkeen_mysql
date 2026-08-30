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
router.get("/eligibilite/personne/:id", testController.getTestsByPersonneId);
router.get("/eligibilite/user/:id", testController.getTestsByPersonneId);
// Liste globale des tests avec filtres/pagination
router.get("/eligibilite", testController.getAllTests);
router.get("/eligibilite/phones", getPhonesByEmail);

// PATCH /test/eligibilite/:id/contact
router.patch(
  "/eligibilite/:id/contact",
  testController.updateContactPreference
);

const agentController = require("../controllers/agentController");

// Agent IA Consultant (Conseils de remédiation)
router.post("/eligibilite/agent", agentController.consultAgent);

module.exports = router;

