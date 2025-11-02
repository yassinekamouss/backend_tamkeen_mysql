const asyncHandler = require("../utils/asyncHandler");
const { Op, fn, col, where } = require("sequelize");
const News = require("../models/News");
const { logActivity } = require("../utils/activity");
const fs = require('fs');
const path = require('path');
const BASE_UPLOAD_PATH = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "../../public_html/uploads/news")
  : path.join(__dirname, "../uploads/news");


/**
* Construit l'URL publique complète pour l'image.
*/
const buildNewsImageUrl = (filename, req) => {
  // Utilisation de req.protocol et req.get("host") pour une URL absolue comme dans votre exemple Programme.
  return `${req.protocol}://${req.get("host")}/uploads/news/${filename}`;
};

// GET - Obtenir toutes les actualités avec filtres et pagination (MongoDB)
exports.getAllNews = asyncHandler(async (req, res) => {
  const { category, featured, limit = 10, page = 1 } = req.query;

  // Construire le filtre Sequelize
  const whereClause = {};
  if (category && category !== "all") {
    whereClause.category = String(category);
  }
  if (featured === "true") {
    whereClause.featured = true;
  }
  // published != false
  whereClause.published = { [Op.ne]: false };

  const pageNum = parseInt(page) || 1;
  const limitNum = parseInt(limit) || 10;
  const offset = (pageNum - 1) * limitNum;

  const { rows: items, count: totalItems } = await News.findAndCountAll({
    where: whereClause,
    order: [["publishedAt", "DESC"]],
    limit: limitNum,
    offset,
  });

  res.json({
    success: true,
    data: items,
    pagination: {
      currentPage: pageNum,
      totalPages: Math.ceil(totalItems / limitNum),
      totalItems,
      hasNextPage: pageNum * limitNum < totalItems,
      hasPrevPage: pageNum > 1,
    },
  });
});

// getNewsById et getFeaturedNews retirées car non utilisées par le frontend

// GET - Obtenir les catégories d'actualités
exports.getNewsCategories = asyncHandler(async (_req, res) => {
  const rows = await News.findAll({
    attributes: [[fn("DISTINCT", col("category")), "category"]],
    where: { published: { [Op.ne]: false } },
  });
  const categories = rows.map((r) => r.get("category"));
  res.json({ success: true, data: categories });
});

// GET - Obtenir une actualité par slug ou id numérique
exports.getNewsBySlugOrId = asyncHandler(async (req, res) => {
  const { slugOrId } = req.params;
  const wherePublished = { published: { [Op.ne]: false } };

  let item = null;
  if (slugOrId && isNaN(Number(slugOrId))) {
    item = await News.findOne({ where: { slug: slugOrId, ...wherePublished } });
  }
  if (!item) {
    const numId = parseInt(slugOrId, 10);
    if (!Number.isNaN(numId)) {
      item = await News.findOne({ where: { id: numId, ...wherePublished } });
    }
  }

  if (!item) {
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé" });
  }

  res.json({ success: true, data: item });
});

// POST - Créer une nouvelle actualité (Admin) – conserve le champ id numérique
exports.createNews = asyncHandler(async (req, res) => {
  const {
    title,
    excerpt,
    content,
    // Retire 'image' du destructuring initial, on la gère séparément
    category,
    author,
    featured,
    externalUrl,
    published = true,
    publishedAt,
  } = req.body;

  const file = req.file; // Fichier uploadé par Multer

  // --- LOGIQUE D'UPLOAD D'IMAGE ---
  let imageUrl = req.body.image || ""; // Par défaut, tente de prendre l'URL si elle existe

  if (file) {
    // Si un fichier est uploadé, construire l'URL publique
    imageUrl = buildNewsImageUrl(file.filename, req);
  } else if (!imageUrl) {
    // Optionnel : Forcer l'image pour la création si aucune n'est fournie (upload ou URL)
    // Si c'est obligatoire :
    // return res.status(400).json({ success: false, message: "L'image (upload ou URL) est requise." });
  }
  // ---------------------------------

  // Validation des champs requis
  if (!title || !excerpt || !content || !category || !author) {
    // Nettoyer le fichier s'il a été uploadé mais que d'autres champs manquent
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
    return res.status(400).json({
      success: false,
      message:
        "Les champs title, excerpt, content, category et author sont requis",
    });
  }

  // Création en base de données
  const created = await News.create({
    title,
    excerpt,
    content,
    image: imageUrl, // <-- Utiliser l'URL construite
    category,
    author,
    featured: featured === 'true', // Multer met les booléens en chaînes
    externalUrl: externalUrl || "",
    published: published === 'true',
    publishedAt: publishedAt ? new Date(publishedAt) : new Date(),
  });

  res.status(201).json({
    success: true,
    data: created,
    message: "Actualité créée avec succès",
  });
  // Log activity (best effort)
  try {
    await logActivity(req, {
      type: "news_created",
      title: "Actualité créée",
      message: created.title,
      entity: { kind: "news", id: String(created.id) },
      meta: { category: created.category },
      actor: req.admin || null,
    });
  } catch { }
});

// PUT - Mettre à jour une actualité (Admin)
exports.updateNews = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const numId = parseInt(id);

  if (Number.isNaN(numId)) {
    return res.status(400).json({ success: false, message: "ID invalide" });
  }

  const file = req.file; // Fichier uploadé par Multer

  const existingNews = await News.findByPk(numId);
  if (!existingNews) {
    // Nettoyer le nouveau fichier si l'article n'existe pas
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé" });
  }

  let update = { ...req.body };
  let oldFilenameToDelete = null; // Nom du fichier à supprimer

  // --- 1. Gestion de l'image ---
  if (file) {
    // Un nouveau fichier est uploadé

    // Construire la nouvelle URL
    const newImageUrl = buildNewsImageUrl(file.filename, req);
    update.image = newImageUrl;

    // Si une ancienne image locale existait, la préparer à la suppression
    if (existingNews.image && existingNews.image.startsWith(`${req.protocol}://${req.get("host")}/uploads/news/`)) {
      // Extraire le nom du fichier de l'URL existante
      oldFilenameToDelete = existingNews.image.split('/').pop();
    }
  } else if (update.image === "") {
    // Cas où l'utilisateur a délibérément vidé le champ image sans uploader de nouveau fichier
    // On prépare l'ancienne image locale à la suppression.
    if (existingNews.image && existingNews.image.startsWith(`${req.protocol}://${req.get("host")}/uploads/news/`)) {
      oldFilenameToDelete = existingNews.image.split('/').pop();
    }
  } else {
    // Pas de nouveau fichier, l'ancienne URL a été renvoyée dans update.image : rien à faire.
    // L'URL existante est conservée via update.image = req.body.image
  }

  // --- 2. Conversion des champs du FormData ---
  if (update.publishedAt) update.publishedAt = new Date(update.publishedAt);
  // Convertir les chaînes 'true'/'false' en booléens
  if (update.featured !== undefined) update.featured = update.featured === 'true';
  if (update.published !== undefined) update.published = update.published === 'true';

  // --- 3. Mise à jour de la Base de Données ---
  await News.update(update, { where: { id: numId } });
  const updated = await News.findByPk(numId); // Récupérer l'entité mise à jour

  if (!updated) {
    // Logique de nettoyage si la mise à jour DB échoue (cas rare mais sécuritaire)
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => { });
    }
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé après mise à jour" });
  }

  // --- 4. Suppression de l'Ancien Fichier (Nettoyage du Disque) ---
  if (oldFilenameToDelete) {
    const oldFilePath = path.join(BASE_UPLOAD_PATH, oldFilenameToDelete);
    fs.unlink(oldFilePath, (err) => {
      if (err) {
        // Notez l'erreur, mais ne bloquez pas la réponse du client
        console.error(`Erreur lors de la suppression de l'ancien fichier: ${oldFilePath}`, err);
      } else {
        console.log(`Ancien fichier supprimé: ${oldFilePath}`);
      }
    });
  }

  res.json({
    success: true,
    data: updated,
    message: "Actualité mise à jour avec succès",
  });
  try {
    await logActivity(req, {
      type: "news_updated",
      title: "Actualité mise à jour",
      message: updated.title,
      entity: { kind: "news", id: String(updated.id) },
      meta: { category: updated.category },
      actor: req.admin || null,
    });
  } catch { }
});

// DELETE - Supprimer une actualité (Admin)
exports.deleteNews = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const numId = parseInt(id);

  if (Number.isNaN(numId)) {
    return res.status(400).json({ success: false, message: "ID invalide" });
  }

  // 1. Trouver l'article AVANT la suppression pour récupérer les données, y compris l'image
  const deleted = await News.findByPk(numId);

  if (!deleted) {
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé" });
  }

  const imageToDeleteUrl = deleted.image;
  let oldFilenameToDelete = null;

  // 2. Déterminer si l'image est un fichier local à supprimer
  // Vérifier si l'URL correspond à une image locale de votre dossier /uploads/news/
  // Utiliser une vérification hôte-complète ou une inclusion du segment /uploads/news/
  if (imageToDeleteUrl) {
    const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/news/`;
    if (imageToDeleteUrl.startsWith(hostPrefix) || imageToDeleteUrl.includes("/uploads/news/")) {
      oldFilenameToDelete = imageToDeleteUrl.split("/").pop();
    }
  }

  // 3. Supprimer l'entrée de la base de données
  await News.destroy({ where: { id: numId } });

  // 4. Suppression du Fichier Physique (Nettoyage du Disque)
  if (oldFilenameToDelete) {
    const oldFilePath = path.join(BASE_UPLOAD_PATH, oldFilenameToDelete);
    fs.unlink(oldFilePath, (err) => {
      if (err) {
        // Noter l'erreur, mais ne pas bloquer la réponse du client.
        console.error(`Erreur lors de la suppression du fichier lié à l'article ${numId}: ${oldFilePath}`, err);
      } else {
        console.log(`Fichier d'actualité supprimé: ${oldFilePath}`);
      }
    });
  }

  // 5. Réponse au client
  res.json({
    success: true,
    data: deleted,
    message: "Actualité supprimée avec succès",
  });

  // Log activity (best effort)
  try {
    await logActivity(req, {
      type: "news_deleted",
      title: "Actualité supprimée",
      message: deleted.title,
      entity: { kind: "news", id: String(deleted.id) },
      meta: { category: deleted.category },
      actor: req.admin || null,
    });
  } catch { }
});
