const fs = require("fs");
const path = require("path");

const BASE_UPLOAD_PATH_PROGRAMS =
  process.env.NODE_ENV === "production"
    ? path.join(__dirname, "../../public_html/uploads/programs")
    : path.join(__dirname, "../uploads/programs");

/**
 * Extracts the raw filename from a program's hero image URL.
 */
function extractFilenameFromImageUrl(req, imageUrl) {
  if (!imageUrl) return null;
  try {
    const urlStr = String(imageUrl);
    const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/programs/`;
    if (urlStr.startsWith(hostPrefix) || urlStr.includes("/uploads/programs/")) {
      return urlStr.split("/").pop();
    } else if (!urlStr.includes("/")) {
      return urlStr;
    }
  } catch (e) {
    // Ignore parsing errors
  }
  return null;
}

/**
 * Asynchronously deletes a program's hero image from the filesystem.
 */
function deleteProgramImageAsync(req, imageUrl) {
  const filename = extractFilenameFromImageUrl(req, imageUrl);
  if (filename) {
    const oldFilePath = path.join(BASE_UPLOAD_PATH_PROGRAMS, filename);
    fs.unlink(oldFilePath, (err) => {
      if (err) {
        console.error(
          `Erreur lors de la suppression du fichier du programme: ${oldFilePath}`,
          err
        );
      } else {
        console.log(`Fichier de programme supprimé: ${oldFilePath}`);
      }
    });
  }
}

module.exports = {
  deleteProgramImageAsync,
};
