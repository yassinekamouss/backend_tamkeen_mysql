const multer = require("multer");
const path = require("path");
const fs = require("fs");

// Dossier de destination
const uploadDir = process.env.NODE_ENV === "production"
  ? path.join(__dirname, "../../public_html/uploads/programs") // production cPanel
  : path.join(__dirname, "../uploads/programs");              

  
// Vérifie si le dossier existe, sinon le créer
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configuration du stockage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    cb(null, file.fieldname + "-" + uniqueSuffix + ext);
  },
});

// Filtre pour n'accepter que des images
const fileFilter = (req, file, cb) => {
  const allowed = ["image/jpeg", "image/png", "image/jpg", "image/webp"];
  if (!allowed.includes(file.mimetype)) {
    return cb(new Error("Type d'image non supporté"), false);
  }
  cb(null, true);
};

// Taille max : 5 Mo
const limits = { fileSize: 5 * 1024 * 1024 };

const upload = multer({ storage, fileFilter, limits });

module.exports = upload;
