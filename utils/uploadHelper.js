const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { ValidationError } = require("./customErrors");

// Types MIME et extensions autorisés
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

const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".jpg",
  ".jpeg",
  ".png",
  ".xlsx",
  ".xls",
  ".docx",
  ".doc",
];

// Signatures binaires magiques (Magic Bytes)
const MAGIC_SIGNATURES = [
  {
    type: "pdf",
    extensions: [".pdf"],
    check: (buf) =>
      buf.length >= 4 &&
      buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46, // "%PDF"
  },
  {
    type: "jpeg",
    extensions: [".jpg", ".jpeg"],
    check: (buf) =>
      buf.length >= 3 &&
      buf[0] === 0xff &&
      buf[1] === 0xd8 &&
      buf[2] === 0xff, // SOI marker
  },
  {
    type: "png",
    extensions: [".png"],
    check: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a, // PNG signature
  },
  {
    type: "zip", // OpenXML formats (.xlsx, .docx)
    extensions: [".xlsx", ".docx"],
    check: (buf) =>
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
      (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08), // "PK\x03\x04"
  },
  {
    type: "cfbf", // Legacy MS Office (.xls, .doc)
    extensions: [".xls", ".doc"],
    check: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1, // OLE CFBF
  },
];

/**
 * Valide les magic bytes d'un fichier écrit sur disque.
 * @throws {ValidationError} si la signature ne correspond pas à l'extension
 */
function verifyFileSignature(filePath, originalname) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, "r");
    const buffer = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buffer, 0, 16, 0);

    if (bytesRead < 4) {
      throw new ValidationError("Fichier vide ou corrompu.");
    }

    const matchedSig = MAGIC_SIGNATURES.find((sig) => sig.check(buffer));
    if (!matchedSig) {
      throw new ValidationError("Signature binaire du fichier invalide ou non reconnue.");
    }

    const ext = path.extname(originalname).toLowerCase();
    if (!matchedSig.extensions.includes(ext)) {
      throw new ValidationError(
        `Incohérence détectée entre l'extension (${ext}) et le contenu réel du fichier (${matchedSig.type}).`
      );
    }
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch (_) {}
    }
  }
}

// Configuration du stockage Multer avec nommage aléatoire
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const rawDossierId = req.params.dossierId || req.body.dossier_id;
    const dossierId = parseInt(rawDossierId, 10);

    if (isNaN(dossierId) || dossierId <= 0) {
      return cb(new ValidationError("ID de dossier invalide."));
    }

    const baseUploads = process.env.UPLOADS_DIR
      ? path.resolve(process.env.UPLOADS_DIR)
      : path.join(__dirname, "..", "uploads");

    const uploadPath = path.join(
      baseUploads,
      "dossiers",
      String(dossierId)
    );

    try {
      fs.mkdirSync(uploadPath, { recursive: true });
      cb(null, uploadPath);
    } catch (err) {
      cb(err);
    }
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const randomHex = crypto.randomBytes(16).toString("hex");
    const rawExt = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.includes(rawExt) ? rawExt : ".bin";

    cb(null, `${timestamp}_${randomHex}${safeExt}`);
  },
});

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new ValidationError(
        "Format de fichier non supporté. Formats acceptés : PDF, JPG, PNG, XLSX, DOCX."
      ),
      false
    );
  }
};

const rawMulter = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 Mo max
  },
});

/**
 * Middleware wrappers injectant la validation de signature binaire
 * et le nettoyage immédiat des fichiers orphelins en cas d'échec
 */
const upload = {
  single: (fieldName) => {
    const middleware = rawMulter.single(fieldName);
    return (req, res, next) => {
      middleware(req, res, (err) => {
        if (err) return next(err);
        if (!req.file) return next();

        try {
          verifyFileSignature(req.file.path, req.file.originalname);
          next();
        } catch (valErr) {
          try { fs.unlinkSync(req.file.path); } catch (_) {}
          next(valErr);
        }
      });
    };
  },

  fields: (fieldsArray) => {
    const middleware = rawMulter.fields(fieldsArray);
    return (req, res, next) => {
      middleware(req, res, (err) => {
        if (err) return next(err);
        if (!req.files) return next();

        const allFiles = [];
        for (const field of Object.keys(req.files)) {
          allFiles.push(...req.files[field]);
        }

        try {
          for (const f of allFiles) {
            verifyFileSignature(f.path, f.originalname);
          }
          next();
        } catch (valErr) {
          for (const f of allFiles) {
            try { fs.unlinkSync(f.path); } catch (_) {}
          }
          next(valErr);
        }
      });
    };
  },

  array: (fieldName, maxCount) => {
    const middleware = rawMulter.array(fieldName, maxCount);
    return (req, res, next) => {
      middleware(req, res, (err) => {
        if (err) return next(err);
        if (!req.files) return next();

        try {
          for (const f of req.files) {
            verifyFileSignature(f.path, f.originalname);
          }
          next();
        } catch (valErr) {
          for (const f of req.files) {
            try { fs.unlinkSync(f.path); } catch (_) {}
          }
          next(valErr);
        }
      });
    };
  },

  verifyFileSignature,
  ALLOWED_MIME_TYPES,
  ALLOWED_EXTENSIONS,
  rawMulter,
};

module.exports = upload;
