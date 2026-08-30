const DocumentType = require("../models/DocumentType");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");

// Liste tous les types de documents (pour l'admin)
exports.getAllDocumentTypes = asyncHandler(async (req, res) => {
  const documentTypes = await DocumentType.findAll({
    order: [["name", "ASC"]],
  });
  return api.ok(res, { data: documentTypes });
});

// Liste seulement les actifs (pour les clients)
exports.getActiveDocumentTypes = asyncHandler(async (req, res) => {
  const documentTypes = await DocumentType.findAll({
    where: { is_active: true },
    order: [["name", "ASC"]],
  });
  return api.ok(res, { data: documentTypes });
});

// Créer un nouveau type de document
exports.createDocumentType = asyncHandler(async (req, res) => {
  const { name, is_active } = req.body;
  if (!name) {
    return api.error(res, "Le nom du type de document est requis.", 400);
  }

  const existing = await DocumentType.findOne({ where: { name: name.trim() } });
  if (existing) {
    return api.error(res, "Ce type de document existe déjà.", 400);
  }

  const documentType = await DocumentType.create({
    name: name.trim(),
    is_active: is_active !== undefined ? is_active : true,
  });

  return api.created(res, { data: documentType, message: "Type de document créé avec succès." });
});

// Mettre à jour
exports.updateDocumentType = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { name, is_active } = req.body;

  const documentType = await DocumentType.findByPk(id);
  if (!documentType) {
    return api.error(res, "Type de document introuvable.", 404);
  }

  if (name) {
    const existing = await DocumentType.findOne({ where: { name: name.trim() } });
    if (existing && existing.id !== id) {
      return api.error(res, "Ce type de document existe déjà.", 400);
    }
    documentType.name = name.trim();
  }

  if (is_active !== undefined) {
    documentType.is_active = is_active;
  }

  await documentType.save();
  return api.ok(res, { data: documentType, message: "Type de document mis à jour." });
});

// Supprimer
exports.deleteDocumentType = asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const documentType = await DocumentType.findByPk(id);
  if (!documentType) {
    return api.error(res, "Type de document introuvable.", 404);
  }

  // TODO: vérifier s'il est utilisé avant de supprimer si on lie fortement par FK (ici c'est juste un libellé pour l'instant)
  await documentType.destroy();
  return api.ok(res, { message: "Type de document supprimé." });
});
