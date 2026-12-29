const express = require("express");
const router = express.Router();
const clientAuthController = require("../controllers/clientAuthController");
const authClient = require("../middlewares/authClient");

router.post("/setup-password", clientAuthController.setupPassword);
router.post("/login", clientAuthController.login);
router.post("/forgot-password", clientAuthController.forgotPassword);
router.post("/reset-password", clientAuthController.resetPassword);
router.get("/me", authClient, clientAuthController.getMe);
router.put("/me", authClient, clientAuthController.updateProfile);
router.post("/logout", clientAuthController.logout);

module.exports = router;
