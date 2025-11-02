const multer = require("multer");
const path = require("path");
const fs = require("fs");

/**
 * Crée et configure un middleware Multer pour l'upload de fichiers.
 * @param {string} targetFolder - Le nom du sous-dossier de destination (ex: 'news', 'programs').
 * @returns {object} Le middleware Multer configuré.
 */
const createUploadMiddleware = (targetFolder) => {
  // 1. Définition du chemin de base de l'upload (commun)
  const baseUploadDir = process.env.NODE_ENV === "production"
    ? path.join(__dirname, "../../public_html/uploads") // Base pour la production
    : path.join(__dirname, "../uploads");             // Base pour le développement

  // 2. Définition du chemin spécifique (combiné avec targetFolder)
  // note: we don't create the folder here at app startup anymore.
  // The destination callback will ensure the folder exists when a file is uploaded.
  const uploadDir = path.join(baseUploadDir, targetFolder);

  // 4. Configuration du stockage (utilise le dossier dynamique)
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      // Ensure the upload directory exists at the time of upload (lazy creation).
      try {
        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }
      } catch (err) {
        return cb(err);
      }
      // Le chemin 'uploadDir' est capturé par la closure de la fonction createUploadMiddleware
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      const ext = path.extname(file.originalname);
      // Exemple de nom de fichier: image-1730472000000-123456789.jpg
      cb(null, file.fieldname + "-" + uniqueSuffix + ext);
    },
  });

  // 5. Configuration du filtre et des limites (restent génériques)
  const fileFilter = (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/jpg", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Type d'image non supporté"), false);
    }
    cb(null, true);
  };

  const limits = { fileSize: 5 * 1024 * 1024 }; // 5 Mo

  // 6. Crée et retourne le middleware Multer
  return multer({ storage, fileFilter, limits });
  
};

module.exports = createUploadMiddleware;