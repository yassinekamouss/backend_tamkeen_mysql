const express = require("express");
const router = express.Router();
const authAdmin = require("../middlewares/authAdmin");
const upload = require("../middlewares/upload");
const uploadNewsImage = upload("news");
const {
  getAllNews,
  getNewsCategories,
  getPublishedNews,
  getNewsBySlugOrId,
  createNews,
  updateNews,
  deleteNews,
} = require("../controllers/newsController");

// GET /api/news - Récupérer toutes les actualités avec filtres optionnels
router.get("/", getAllNews);

// GET /api/news/categories - Récupérer toutes les catégories
router.get("/categories", getNewsCategories);

// GET /api/news/published - Récupérer les actualités publiées (publique)
router.get("/published", getPublishedNews);

// GET /api/news/:slugOrId - Détail d'une actualité
router.get("/:slugOrId", getNewsBySlugOrId);

// Routes admin (CRUD)
// POST /api/news - Créer une nouvelle actualité
router.post("/", authAdmin, uploadNewsImage.single("image"), createNews);

// PUT /api/news/:id - Mettre à jour une actualité
router.put("/:id", authAdmin, uploadNewsImage.single("image"), updateNews);

// DELETE /api/news/:id - Supprimer une actualité
router.delete("/:id", authAdmin, deleteNews);

module.exports = router;
