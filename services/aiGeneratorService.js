const fs = require("fs");
const path = require("path");
const fetch = require("node-fetch");
const handlebars = require("handlebars");
const { LlmServiceError } = require("../utils/customErrors");

/**
 * Service d'Extraction LLM & Hydratation Handlebars
 * @param {string} extractedText Texte brut issu des documents
 * @param {object} dossierInfo Informations contextuelles sur le dossier
 * @returns {Promise<{ extractedJson: object, htmlContent: string }>}
 */
exports.generateReportDataAndHtml = async (extractedText, dossierInfo = {}) => {
  const apiKey = process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new LlmServiceError("Clé d'API LLM non configurée (DEEPSEEK_API_KEY ou OPENAI_API_KEY absente).");
  }

  const rawBaseUrl = process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";
  const baseUrl = rawBaseUrl.replace(/\/$/, "");
  const apiUrl = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const modelName = process.env.DEEPSEEK_MODEL || "deepseek-chat";

  const systemPrompt = `Tu es un Expert Financial Analyst & MLOps Engineer spécialisé dans l'analyse de dossiers d'investissement et de subventions pour les TPME au Maroc (Charte d'Investissement).

DIRECTIVES STRICTES DE FORMATTAGE & CONFORMITÉ MLOPS :
1. Tu DOIS répondre EXCLUSIVEMENT avec un objet JSON PUR valide.
2. N'utilise AUCUN bloc de code Markdown (Interdiction stricte de mettre des balises \`\`\`json ou \`\`\`).
3. Ne rajoute AUCUN texte, commentaire ou explication avant ou après le JSON.
4. Si certaines informations numériques manquent dans le texte fourni, effectue des estimations financières réalistes ou indique des valeurs par défaut cohérentes (ex: 0 ou "N/A"), sans laisser de valeurs undefined ou null.

STRUCTURE DU SCHÉMA JSON ATTENDU :
{
  "presentation_generale": {
    "entreprise": {
      "nom": "Raison sociale",
      "forme_juridique": "Forme juridique (ex: SARL, SA, SARL AU)",
      "date_creation": "YYYY-MM-DD ou Année",
      "branche_activite": "Secteur / Branche d'activité",
      "activite_detaillee": "Description précise des activités",
      "capital_social": "Montant du capital social en MAD",
      "actionnaires": "Noms des actionnaires et répartition",
      "rc": "Numéro de Registre de Commerce",
      "ice": "Identifiant Commun de l'Entreprise (15 chiffres)",
      "cnss": "Numéro d'affiliation CNSS",
      "identifiant_fiscal": "Numéro IF",
      "representant_legal": "Nom et fonction du représentant légal",
      "adresse_siege": "Adresse du siège social",
      "ca_historique": {
        "ca_2023": 0,
        "ca_2024": 0,
        "ca_2025": 0
      }
    },
    "projet": {
      "description": "Synthèse détaillée du projet d'investissement",
      "lieu_realisation": "Ville / Zone industrielle",
      "region": "Région du Maroc",
      "info_terrain": "Détails sur le local / terrain / bail",
      "mode_financement": "Apport personnel vs Emprunt bancaire",
      "banque_partenaire": "Nom de la banque partenaire"
    }
  },
  "programme_investissement": {
    "rubriques": {
      "frais_etudes": 0,
      "foncier_loyer": 0,
      "amenagements": 0,
      "equipements": 0,
      "autres": 0
    },
    "total_mad": 0
  },
  "cpc": {
    "ca": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "achats": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "charges_externes": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "personnel": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "resultat_exploitation": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "resultat_net": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 }
  },
  "impacts_socio_economiques": {
    "emplois_directs": 0,
    "emplois_indirects": 0,
    "role_regional": "Description de l'impact local et régional",
    "role_balance_commerciale": "Impact sur l'import-substitution ou l'export",
    "directs": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 },
    "indirects": { "2026": 0, "2027": 0, "2028": 0, "2029": 0, "2030": 0, "2031": 0 }
  }
}`;

  const userPrompt = `Dossier ID #${dossierInfo.id || "N/A"}.
Voici les éléments textuels extraits des pièces justificatives fournies par le client :

${extractedText}

Veuillez analyser ces pièces et générer l'objet JSON correspondant au schéma strict demandé.`;

  // Directive 2 MLOps : Déterminisme LLM (temperature: 0, response_format: { type: "json_object" })
  const requestBody = {
    model: modelName,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0,
    response_format: { type: "json_object" },
  };

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new LlmServiceError(`Échec de la requête API LLM (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const rawContent = data.choices?.[0]?.message?.content;

  if (!rawContent) {
    throw new LlmServiceError("L'API LLM a renvoyé un contenu vide.");
  }

  // Directive 1 MLOps : Sécurisation absolue de l'output JSON (Sanitization par Regex)
  let cleanJsonStr = rawContent
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  // Extraction entre la première '{' et la dernière '}' pour une sécurité optimale
  const firstBrace = cleanJsonStr.indexOf("{");
  const lastBrace = cleanJsonStr.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleanJsonStr = cleanJsonStr.substring(firstBrace, lastBrace + 1);
  }

  let parsedJson = {};
  try {
    parsedJson = JSON.parse(cleanJsonStr);
  } catch (parseErr) {
    console.error("[LLM Sanitization Error] Échec du parse JSON. Contenu brut:", rawContent);
    throw new LlmServiceError(`Format JSON invalide généré par le LLM: ${parseErr.message}`);
  }

  // Hydratation du template Handlebars
  const templatePath = path.join(
    __dirname,
    "..",
    "templates",
    "rapport_investissement.hbs"
  );

  if (!fs.existsSync(templatePath)) {
    throw new LlmServiceError(`Template Handlebars introuvable à la racine: ${templatePath}`);
  }

  const templateSource = fs.readFileSync(templatePath, "utf-8");
  const template = handlebars.compile(templateSource);
  const htmlContent = template(parsedJson);

  return {
    extractedJson: parsedJson,
    htmlContent,
  };
};
