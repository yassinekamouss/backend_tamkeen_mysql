/**
 * Utilitaires d'assainissement et de normalisation textuelle
 * Garantit la conformité typographique et stylistique des données avant injection
 * dans les templates Handlebars et les livrables PDF.
 */

/**
 * Nettoie récursivement tous les champs textes d'un objet ou d'un tableau
 * pour éliminer strictement tout caractère arabe et ponctuation orpheline.
 * @param {any} obj - Objet, tableau ou chaîne à nettoyer
 * @returns {any} Données assainies
 */
function deepSanitizeArabic(obj) {
  if (typeof obj === "string") {
    let cleaned = obj.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g, "");
    cleaned = cleaned.replace(/\(\s*[:\-]*\s*\)/g, "");
    cleaned = cleaned.replace(/-\s*-+/g, "-");
    cleaned = cleaned.replace(/[ \t]+/g, " ").trim();
    return cleaned.length >= 2 ? cleaned : "Non renseigné";
  } else if (Array.isArray(obj)) {
    return obj.map(deepSanitizeArabic);
  } else if (obj && typeof obj === "object") {
    const res = {};
    for (const k of Object.keys(obj)) {
      res[k] = deepSanitizeArabic(obj[k]);
    }
    return res;
  }
  return obj;
}

/**
 * Supprime les balises Markdown, en-têtes préambules parasites et formatages
 * pour produire un texte brut pur adapté aux rapports officiels.
 * @param {string} text - Texte markdown à nettoyer
 * @returns {string} Texte brut épuré
 */
function stripMarkdown(text) {
  if (!text || typeof text !== "string") return text || "";
  const lines = text.split("\n");
  const cleanedLines = [];
  for (let line of lines) {
    let l = line.trim();
    if (!l) continue;
    // Supprimer les balises de titres et numérotation
    l = l.replace(/^#{1,6}\s*/, "");
    l = l.replace(/^\d+\.\d+\.?\s*/, "");
    // Supprimer uniquement les lignes courtes d'en-têtes préambules parasites
    if (l.length < 140) {
      if (/^\*?DOSSIER D'ARGUMENTATION/i.test(l)) continue;
      if (/^Soumis à la Commission Régionale/i.test(l)) continue;
      if (/^Cadre de référence\s*:/i.test(l)) continue;
    }
    if (/^[-=_*]{3,}$/.test(l)) continue;
    // Supprimer les lignes de tableau markdown
    if (l.startsWith("|") && l.endsWith("|")) {
      if (/^\|[\s\-:|]+\|$/.test(l)) continue;
      const parts = l.split("|").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        if (/critère|réponse|indicateur/i.test(parts[0])) continue;
        l = `${parts[0]} : ${parts[1]}`;
      } else if (parts.length === 1) {
        l = parts[0];
      }
    }
    // Supprimer gras et italique markdown
    l = l.replace(/\*\*([^*]+)\*\*/g, "$1");
    l = l.replace(/\*([^*]+)\*/g, "$1");
    l = l.replace(/\*\*/g, "").replace(/\*/g, "");
    // Supprimer puces début de ligne
    l = l.replace(/^[-+•]\s*/, "");
    if (l) cleanedLines.push(l);
  }
  return cleanedLines.join("\n\n").replace(/[ \t]+/g, " ").trim();
}

module.exports = {
  deepSanitizeArabic,
  stripMarkdown,
};
