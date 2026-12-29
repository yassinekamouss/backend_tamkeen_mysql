const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const authMiddleware = require("../middlewares/authMiddleware");

// Routes publiques
router.post("/login", authController.login);
router.post("/setup-password", authController.setupPassword);
router.post("/forgot-password", authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);
router.post("/logout", authController.logout);

// Route protégée
router.get("/me", authMiddleware, authController.getMe);

module.exports = router;
