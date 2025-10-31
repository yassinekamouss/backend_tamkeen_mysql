const asyncHandler = require("../utils/asyncHandler");
const { Op, fn, col, where } = require("sequelize");
const News = require("../models/News");
const { logActivity } = require("../utils/activity");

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
    image,
    category,
    author,
    featured,
    externalUrl,
    published = true,
    publishedAt,
  } = req.body;

  if (!title || !excerpt || !content || !category || !author) {
    return res.status(400).json({
      success: false,
      message:
        "Les champs title, excerpt, content, category et author sont requis",
    });
  }

  const created = await News.create({
    title,
    excerpt,
    content,
    image: image || "",
    category,
    author,
    featured: !!featured,
    externalUrl: externalUrl || "",
    published: !!published,
    // Utiliser la date fournie sinon maintenant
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
  } catch {}
});

// PUT - Mettre à jour une actualité (Admin)
exports.updateNews = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const numId = parseInt(id);
  if (Number.isNaN(numId)) {
    return res.status(400).json({ success: false, message: "ID invalide" });
  }

  const update = { ...req.body };
  if (update.publishedAt) update.publishedAt = new Date(update.publishedAt);

  await News.update(update, { where: { id: numId } });
  const updated = await News.findByPk(numId);

  if (!updated) {
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé" });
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
  } catch {}
});

// DELETE - Supprimer une actualité (Admin)
exports.deleteNews = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const numId = parseInt(id);
  if (Number.isNaN(numId)) {
    return res.status(400).json({ success: false, message: "ID invalide" });
  }

  const deleted = await News.findByPk(numId);
  if (deleted) {
    await News.destroy({ where: { id: numId } });
  }
  if (!deleted) {
    return res
      .status(404)
      .json({ success: false, message: "Article non trouvé" });
  }
  res.json({
    success: true,
    data: deleted,
    message: "Actualité supprimée avec succès",
  });
  try {
    await logActivity(req, {
      type: "news_deleted",
      title: "Actualité supprimée",
      message: deleted.title,
      entity: { kind: "news", id: String(deleted.id) },
      meta: { category: deleted.category },
      actor: req.admin || null,
    });
  } catch {}
});
