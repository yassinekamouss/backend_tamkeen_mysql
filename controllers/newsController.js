const asyncHandler = require("../utils/asyncHandler");
const { Op, fn, col, where,json: sequelizeJson } = require("sequelize");
const News = require("../models/News");
const { logActivity } = require("../utils/activity");
const fs = require('fs');
const path = require('path');
const BASE_UPLOAD_PATH = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "../../public_html/uploads/news")
  : path.join(__dirname, "../uploads/news");


/**
 * Pour réduire la complexité côté serveur on stocke désormais uniquement le filename
 * dans la base de données. Le frontend préfixera ce filename par l'URL publique.
 */
const buildNewsImageUrl = (filename /*, req */) => {
  // Renvoie seulement le filename pour stockage en base.
  return filename;
};

// GET - Obtenir toutes les actualités avec filtres et pagination (MongoDB)
exports.getAllNews = asyncHandler(async (req, res) => {
  const { category, featured, limit = 10, page = 1 } = req.query;

  const whereClause = {};

  // Filtrage multilingue correct
  if (category && typeof category === "object") {
    const conditions = [];
    if (category.fr)
      conditions.push(where(sequelizeJson("category.fr"), category.fr));
    if (category.ar)
      conditions.push(where(sequelizeJson("category.ar"), category.ar));

    if (conditions.length > 0) {
      whereClause[Op.and] = conditions;
    }
  }

  if (featured === "true") whereClause.featured = true;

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
  // On récupère TOUTES les catégories JSON
  const rows = await News.findAll({
    attributes: ["category"],
    where: { published: { [Op.ne]: false } },
  });

  // On extrait les objets JSON
  const allCategories = rows.map((r) => r.category);

  // On supprime les doublons via JSON.stringify
  const uniqueCategories = Array.from(
    new Map(allCategories.map((cat) => [JSON.stringify(cat), cat])).values()
  );

  res.json({ success: true, data: uniqueCategories });
});


// GET - Obtenir uniquement les actualités publiées (filtrage + pagination)
exports.getPublishedNews = asyncHandler(async (req, res) => {
  const { category, featured, limit = 10, page = 1 } = req.query;

  const whereClause = { published: true };

  if (category && typeof category === "object") {
    const conditions = [];

    if (category.fr)
      conditions.push(where(sequelizeJson("category.fr"), category.fr));
    if (category.ar)
      conditions.push(where(sequelizeJson("category.ar"), category.ar));

    if (conditions.length > 0) {
      whereClause[Op.or] = conditions;
    }
  }

  if (featured === "true") whereClause.featured = true;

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
  // On ne stocke que le filename. Si le client a fourni une URL, on en prend le dernier segment.
  let imageFilename = req.body.image || "";

  if (file) {
    // Si un fichier est uploadé, on stocke son filename
    imageFilename = file.filename;
  } else if (imageFilename) {
    // Si client a fourni une URL ou un path, garder seulement le nom du fichier
    imageFilename = String(imageFilename).split('/').pop();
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

  // Convertir les champs JSON si nécessaire
  const parsedTitle = typeof title === "string" ? JSON.parse(title) : title;
  const parsedExcerpt = typeof excerpt === "string" ? JSON.parse(excerpt) : excerpt;
  const parsedContent = typeof content === "string" ? JSON.parse(content) : content;
   const parsedCategory = typeof category === "string" ? JSON.parse(category) : category;

  const created = await News.create({
    title: parsedTitle,
    excerpt: parsedExcerpt,
    content: parsedContent,
    image: imageFilename,
    category: parsedCategory,
    author,
    featured: featured === 'true',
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
    // Un nouveau fichier est uploadé -> stocker uniquement le filename
    update.image = file.filename;

    // Si une ancienne image locale existait, la préparer à la suppression.
    try {
      const prev = existingNews.image ? String(existingNews.image) : "";
      const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/news/`;
      if (prev) {
        if (prev.startsWith(hostPrefix) || prev.includes('/uploads/news/')) {
          oldFilenameToDelete = prev.split('/').pop();
        } else if (!prev.includes('/')) {
          // valeur déjà stockée comme filename
          oldFilenameToDelete = prev;
        }
      }
    } catch (e) { }
  } else if (update.image === "") {
    // Utilisateur veut supprimer l'image : préparer suppression de l'ancienne image locale si applicable
    try {
      const prev = existingNews.image ? String(existingNews.image) : "";
      const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/news/`;
      if (prev) {
        if (prev.startsWith(hostPrefix) || prev.includes('/uploads/news/')) {
          oldFilenameToDelete = prev.split('/').pop();
        } else if (!prev.includes('/')) {
          oldFilenameToDelete = prev;
        }
      }
    } catch (e) { }
    // ensure we store empty string
    update.image = "";
  } else {
    // Pas de nouveau fichier: si client a envoyé une URL dans update.image, conserver seulement le filename
    if (update.image && typeof update.image === 'string') {
      if (update.image.includes('/')) update.image = update.image.split('/').pop();
    }
  }

  // --- 2. Conversion des champs du FormData ---
  if (update.publishedAt) update.publishedAt = new Date(update.publishedAt);
  // Convertir les chaînes 'true'/'false' en booléens
  if (update.featured !== undefined) update.featured = update.featured === 'true';
  if (update.published !== undefined) update.published = update.published === 'true';

  // Si update.image est une URL complète, normaliser pour ne garder que le filename
  if (update.image && typeof update.image === 'string' && update.image.includes('/')) {
    update.image = update.image.split('/').pop();
  }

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
    } else if (!imageToDeleteUrl.includes('/')) {
      // valeur déjà stockée comme filename
      oldFilenameToDelete = imageToDeleteUrl;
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
