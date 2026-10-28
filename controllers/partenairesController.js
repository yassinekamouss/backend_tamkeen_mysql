const Partenaire = require("../models/Partenaires");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const fs = require('fs');
const path = require('path');
const { ValidationError, NotFoundError } = require("../utils/customErrors");

const BASE_UPLOAD_PATH = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "../../public_html/uploads/partenaires")
  : path.join(__dirname, "../uploads/partenaires");

// We store only the filename in DB; the frontend will prefix the public URL.
const buildPartenaireImageUrl = (filename /*, req */) => {
  return filename;
};

exports.createPartenaire = asyncHandler(async (req, res) => {
  const { nom, url } = req.body;
  const file = req.file;

  let imageUrl = "";
  if (file) {
    // store only filename
    imageUrl = file.filename;
  }

  if (!nom || !nom.trim()) {
    if (file) {
      fs.unlink(path.join(BASE_UPLOAD_PATH, file.filename), (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
    throw new ValidationError("Le nom du partenaire est requis.");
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
    throw new NotFoundError("Partenaire non trouvé.");
  }

  let update = { ...req.body };
  let oldFilenameToDelete = null;

  if (file) {
    // store only filename
    update.img = file.filename;

    try {
      const prev = existingPartenaire.img ? String(existingPartenaire.img) : "";
      const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/partenaires/`;
      if (prev) {
        if (prev.startsWith(hostPrefix) || prev.includes('/uploads/partenaires/')) {
          oldFilenameToDelete = prev.split('/').pop();
        } else if (!prev.includes('/')) {
          oldFilenameToDelete = prev;
        }
      }
    } catch (e) { }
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
    throw new NotFoundError("Partenaire non trouvé.");
  }

  if (deletedPartenaire.img) {
    let filename = null;
    try {
      const img = String(deletedPartenaire.img);
      if (img.includes('/uploads/partenaires/') || img.startsWith(`${req.protocol}://${req.get("host")}/uploads/partenaires/`)) {
        filename = img.split('/').pop();
      } else if (!img.includes('/')) {
        // valeur stockée comme filename
        filename = img;
      }
    } catch (e) { }

    if (filename) {
      const filePath = path.join(BASE_UPLOAD_PATH, filename);
      fs.unlink(filePath, (err) => {
        if (err) console.error("Erreur lors de la suppression du fichier:", err);
      });
    }
  }

  await Partenaire.destroy({ where: { id } });

  return api.ok(res, { 
    partenaire: { 
      ...deletedPartenaire.get({ plain: true }), 
      _id: deletedPartenaire.id 
    } 
  });
});