const express = require("express");
const router = express.Router();
const programController = require("../controllers/programController");
const authAdmin = require("../middlewares/authAdmin");
const validate = require("../middlewares/validate");
const authorizeRole = require("../middlewares/authorizeRole");
const upload = require("../middlewares/upload");
const magicRulesLimiter = require("../middlewares/magicRulesLimiter");

const uploadprogramImage = upload("programs");
// Public
router.get("/", programController.getAllPrograms);
router.get("/hero", programController.getHeroPrograms);
router.get("/active", programController.getActivePrograms); // Route pour récupérer les programmes actifs
router.get("/:id", programController.getProgramById);

// Admin protected
router.post(
  "/magic-rules",
  magicRulesLimiter,
  authAdmin,
  authorizeRole("Administrateur"),
  programController.generateMagicRules
);

router.post(
  "/",
  authAdmin,
  authorizeRole("Administrateur"),
  validate({ body: { name: { required: true, type: "object" } } }),
  programController.createProgram
);
router.put(
  "/:id",
  authAdmin,
  authorizeRole("Administrateur"),
  validate({ params: { id: { required: true, type: "string" } } }),
  programController.updateProgram
);
router.delete(
  "/:id",
  authAdmin,
  authorizeRole("Administrateur"),
  validate({ params: { id: { required: true, type: "string" } } }),
  programController.deleteProgram
);
router.patch(
  "/:id/toggle",
  authAdmin,
  authorizeRole("Administrateur"),
  validate({ params: { id: { required: true, type: "string" } } }),
  programController.toggleProgramActive
);
router.put(
  "/:id/hero",
  authAdmin,
  uploadprogramImage.single("image"),
  validate({
    params: { id: { required: true, type: "string" } }
  }),
  programController.updateProgramHero
);

module.exports = router;

