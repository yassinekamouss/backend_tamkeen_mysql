const express = require("express");
const router = express.Router();
const partenairesController = require("../controllers/partenairesController");
const authAdmin = require("../middlewares/authAdmin");
const authorizeRole = require("../middlewares/authorizeRole");
// add upload middleware
const upload = require("../middlewares/upload");
const uploadPartenaireImage = upload("partenaires");

router.post("/add", authAdmin, authorizeRole("Administrateur"), uploadPartenaireImage.single("image"), partenairesController.createPartenaire);
router.get("/", authAdmin, partenairesController.getAllPartenaires);
router.put("/:id", authAdmin, authorizeRole("Administrateur"), uploadPartenaireImage.single("image"), partenairesController.modifyPartenaire);
router.delete("/:id", authAdmin, authorizeRole("Administrateur"), partenairesController.deletePartenaire);

module.exports = router;
