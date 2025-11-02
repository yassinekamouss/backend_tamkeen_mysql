const Partenaire = require("../models/Partenaires");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const fs = require('fs');
const path = require('path');

const BASE_UPLOAD_PATH = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "../../public_html/uploads/partenaires")
  : path.join(__dirname, "../uploads/partenaires");

const buildPartenaireImageUrl = (filename, req) => {
  return `${req.protocol}://${req.get("host")}/uploads/partenaires/${filename}`;
};

exports.createPartenaire = asyncHandler(async (req, res) => {
  const { nom, url } = req.body;
  const file = req.file;

  let imageUrl = "";
  if (file) {
    imageUrl = buildPartenaireImageUrl(file.filename, req);
  }

  if (!nom) {
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
    return api.error(res, "Le nom est requis");
  }

  const savedPartenaire = await Partenaire.create({
    nom,
    url: url || "",
    img: imageUrl
  });

  return api.created(res, {
    partenaire: { 
      ...savedPartenaire.get({ plain: true }), 
      _id: savedPartenaire.id 
    }
  });
});

exports.getAllPartenaires = asyncHandler(async (req, res) => {
  const partenaires = await Partenaire.findAll();
  const data = partenaires.map((p) => ({
    ...(p.get({ plain: true })),
    _id: p.id,
  }));
  return res.status(200).json(data);
});

exports.modifyPartenaire = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const file = req.file;
  
  const existingPartenaire = await Partenaire.findByPk(id);
  if (!existingPartenaire) {
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
    return api.error(res, "Partenaire non trouvé");
  }

  let update = { ...req.body };
  let oldFilenameToDelete = null;

  if (file) {
    const newImageUrl = buildPartenaireImageUrl(file.filename, req);
    update.img = newImageUrl;

    if (existingPartenaire.img && existingPartenaire.img.startsWith(`${req.protocol}://${req.get("host")}/uploads/partenaires/`)) {
      oldFilenameToDelete = existingPartenaire.img.split('/').pop();
    }
  }

  await Partenaire.update(update, { where: { id } });
  const updatedPartenaire = await Partenaire.findByPk(id);

  if (oldFilenameToDelete) {
    fs.unlink(path.join(BASE_UPLOAD_PATH, oldFilenameToDelete), (err) => {
      if (err) console.error("Erreur lors de la suppression de l'ancien fichier:", err);
    });
  }

  return api.ok(res, { 
    partenaire: { 
      ...updatedPartenaire.get({ plain: true }), 
      _id: updatedPartenaire.id 
    } 
  });
});

exports.deletePartenaire = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deletedPartenaire = await Partenaire.findByPk(id);

  if (!deletedPartenaire) {
    return api.error(res, "Partenaire non trouvé");
  }

  if (deletedPartenaire.img && deletedPartenaire.img.includes("/uploads/partenaires/")) {
    const filename = deletedPartenaire.img.split('/').pop();
    const filePath = path.join(BASE_UPLOAD_PATH, filename);
    fs.unlink(filePath, (err) => {
      if (err) console.error("Erreur lors de la suppression du fichier:", err);
    });
  }

  await Partenaire.destroy({ where: { id } });

  return api.ok(res, { 
    partenaire: { 
      ...deletedPartenaire.get({ plain: true }), 
      _id: deletedPartenaire.id 
    } 
  });
});