const DocumentType = require("../models/DocumentType");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require("../utils/customErrors");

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
  if (!name || !name.trim()) {
    throw new ValidationError("Le nom du type de document est requis.");
  }

  const existing = await DocumentType.findOne({ where: { name: name.trim() } });
  if (existing) {
    throw new ConflictError("Ce type de document existe déjà.");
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
    throw new NotFoundError("Type de document introuvable.");
  }

  if (name) {
    const existing = await DocumentType.findOne({ where: { name: name.trim() } });
    if (existing && existing.id !== id) {
      throw new ConflictError("Ce type de document existe déjà.");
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
    throw new NotFoundError("Type de document introuvable.");
  }

  await documentType.destroy();
  return api.ok(res, { message: "Type de document supprimé." });
});
