const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Types MIME autorisés
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
  "application/vnd.ms-excel", // .xls
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
  "application/msword", // .doc
];

// Directive 2 (Sécurité Path Traversal & FS) : Configuration du stockage Multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Cast et assainissement strict du dossier_id pour prévenir tout Path Traversal
    const rawDossierId = req.params.dossierId || req.body.dossier_id;
    const dossierId = parseInt(rawDossierId, 10);

    if (isNaN(dossierId) || dossierId <= 0) {
      return cb(new Error("ID de dossier invalide."));
    }

    const uploadPath = path.join(
      __dirname,
      "..",
      "uploads",
      "dossiers",
      String(dossierId)
    );

    // Utilisation impérative de recursive: true pour éviter tout crash si l'arborescence n'existe pas
    try {
      fs.mkdirSync(uploadPath, { recursive: true });
      cb(null, uploadPath);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const randomHash = Math.round(Math.random() * 1e9);
    const sanitizedExt = path.extname(file.originalname).toLowerCase();
    const sanitizedBaseName = path
      .basename(file.originalname, sanitizedExt)
      .replace(/[^a-zA-Z0-9_-]/g, "_");

    cb(null, `${timestamp}_${randomHash}_${sanitizedBaseName}${sanitizedExt}`);
  },
});

// Filtre de types de fichiers
const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        "Format de fichier non supporté. formats acceptés : PDF, JPG, PNG, XLSX, DOCX."
      ),
      false
    );
  }
};

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 Mo max
  },
});

module.exports = upload;
