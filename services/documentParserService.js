const fs = require("fs");
const path = require("path");
const pdfParse = require("pdf-parse");
const XLSX = require("xlsx");
const Document = require("../models/Document");
const DocumentRequirement = require("../models/DocumentRequirement");

/**
 * Service de parsing multi-format pour extraire le texte des pièces justificatives d'un dossier
 * @param {number} dossierId
 * @returns {Promise<string>} Texte concaténé et structuré
 */
exports.parseAllDossierDocuments = async (dossierId) => {
  const documents = await Document.findAll({
    where: { dossier_id: dossierId },
    order: [["id", "ASC"]],
  });

  if (!documents || documents.length === 0) {
    return "Aucun document téléversé pour ce dossier.";
  }

  // Récupération des intitules des requirements pour contextualiser la source
  const requirements = await DocumentRequirement.findAll({
    where: { dossier_id: dossierId },
  });

  const reqMap = new Map();
  requirements.forEach((req) => {
    if (req.uploaded_document_id) {
      reqMap.set(req.uploaded_document_id, req.label);
    }
  });

  let concatenatedText = "";

  for (let i = 0; i < documents.length; i++) {
    const doc = documents[i];
    const reqLabel = reqMap.get(doc.id) || "Document complémentaire";

    let filePath = doc.file_path;
    if (!fs.existsSync(filePath) && !path.isAbsolute(filePath)) {
      filePath = path.join(__dirname, "..", doc.file_path);
    }

    let extractedText = "";

    if (!fs.existsSync(filePath)) {
      extractedText = `[Erreur: Fichier physique non trouvé sur le stockage serveur - ${doc.original_name}]`;
    } else {
      try {
        const ext = path.extname(doc.original_name || doc.filename).toLowerCase();
        const buffer = fs.readFileSync(filePath);

        if (ext === ".pdf") {
          const pdfData = await pdfParse(buffer);
          extractedText = pdfData.text || "[Contenu PDF non textuel ou scanné]";
        } else if (ext === ".xlsx" || ext === ".xls") {
          const workbook = XLSX.read(buffer, { type: "buffer" });
          const sheetsText = [];
          workbook.SheetNames.forEach((sheetName) => {
            const sheet = workbook.Sheets[sheetName];
            const csv = XLSX.utils.sheet_to_csv(sheet);
            if (csv && csv.trim()) {
              sheetsText.push(`--- Feuille Excel: ${sheetName} ---\n${csv}`);
            }
          });
          extractedText = sheetsText.join("\n\n") || "[Feuille de calcul vide]";
        } else if (ext === ".txt" || ext === ".csv" || ext === ".json") {
          extractedText = buffer.toString("utf-8");
        } else {
          // Pour les images ou fichiers non-texte direct
          extractedText = `[Pièce justificative ${ext.toUpperCase()} - Fichier: ${doc.original_name}, Taille: ${doc.file_size} octets]`;
        }
      } catch (err) {
        console.error(`[Parser Error] Échec de la lecture du fichier ID #${doc.id}:`, err);
        extractedText = `[Erreur d'extraction sur ${doc.original_name}: ${err.message}]`;
      }
    }

    concatenatedText += `\n\n=== SOURCE DOCUMENT #${i + 1} ===\n`;
    concatenatedText += `Nom du fichier : ${doc.original_name}\n`;
    concatenatedText += `Requirement associé : ${reqLabel}\n`;
    concatenatedText += `Type MIME : ${doc.mime_type || "inconnu"}\n`;
    concatenatedText += `----------------------------------------\n`;
    concatenatedText += `${extractedText.trim()}\n`;
  }

  return concatenatedText.trim();
};
