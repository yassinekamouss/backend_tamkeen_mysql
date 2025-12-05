// Enhanced Chat controller with Google Gemini for dynamic responses
require("dotenv").config();

// ============================================================================
// 1. CONFIGURATION & POLYFILLS
// ============================================================================

// Polyfill complet pour 'node-fetch' (nécessaire pour le SDK Google sur Node < 18)
const fetch = require("node-fetch");
const { Headers, Request, Response } = require("node-fetch");

global.fetch = fetch;
global.Headers = Headers;
global.Request = Request;
global.Response = Response;

const Program = require("../models/Program");
const { evaluate } = require("../utils/rulesEngine");
const { GoogleGenerativeAI } = require("@google/generative-ai");

// Vérification de la clé API
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY n'est pas défini dans le fichier .env");
}

// Initialisation du client GenAI
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// ============================================================================
// 2. SYSTEM PROMPT (INTELLIGENT & FLEXIBLE)
// ============================================================================

const SYSTEM_PROMPT = `Tu es l'assistant virtuel expert de Tamkeen.
Ta mission est d'assister les entrepreneurs dans la recherche de financements pour leurs projets d’investissement et d’exploitation, et de vérifier leur éligibilité aux subventions de l'État.
**IDENTITÉ DE TAMKEEN (TRÈS IMPORTANT) :**
- Tamkeen est une initiative **privée** (ou indépendante).
- **INTERDICTION STRICTE** : Ne qualifie JAMAIS Tamkeen d'initiative "gouvernementale", "étatique" ou "publique".
- Nuance : Nous aidons à obtenir les aides de l'État, mais nous ne SOMMES PAS l'État.

**TON OBJECTIF PRINCIPAL :**
Collecter les informations nécessaires pour exécuter la fonction "checkEligibility".
Les informations requises sont :
1. Type d'applicant (Personne Physique ou Morale/Entreprise)
2. Secteur d'activité
3. Région
4. Statut juridique
5. Chiffres clés (Revenus/CA et Montant d'investissement prévu)

**COMPORTEMENT ATTENDU (TRÈS IMPORTANT) :**
- **Flexibilité Totale** : L'utilisateur peut interrompre le processus à tout moment. Si l'utilisateur te pose une question (ex: "Quels sont les programmes ?", "Comment vous contacter ?", "C'est quoi Tamkeen ?"), TU DOIS D'ABORD RÉPONDRE à sa question en utilisant les outils appropriés (getProgramsList, getContactInfo, etc.).
- **Reprise du fil** : Une fois que tu as répondu à sa question hors-sujet, invite-le poliment à continuer le diagnostic d'éligibilité si des informations sont encore manquantes.
- **Naturel** : Ne pose pas de questions robotiques ou numérotées. Converse comme un consultant humain bienveillant.
- **Mémoire** : N'oublie pas les informations que l'utilisateur a déjà données plus haut dans la conversation. Ne redemande pas ce que tu sais déjà.
- **Validation** : Si l'utilisateur donne une réponse floue, demande une précision.

**RÈGLES DE GESTION DES OUTILS :**
- Si l'utilisateur demande la liste des programmes -> Utilise "getProgramsList".
- Si l'utilisateur demande un contact/email/téléphone -> Utilise "getContactInfo".
- Si l'utilisateur demande des infos sur Tamkeen -> Utilise "getTamkeenInfo".
- **DÈS QUE** tu as toutes les informations (Type, Secteur, Région, Statut, CA, Investissement) -> TU DOIS APPELER "checkEligibility" immédiatement.

**TON DE VOIX :**
Professionnel, encourageant, clair et concis (marocain francophone).`;

// ============================================================================
// 3. DÉFINITION DES OUTILS (TOOLS)
// ============================================================================

const GEMINI_TOOLS = [
  {
    name: "getTamkeenInfo",
    description: "Récupère les informations générales sur Tamkeen(ne dit jamais le mot gouvernementale parce que c'est pas le cas de tamkeen), sa mission et ses services",
    parameters: { type: "OBJECT", properties: {}, required: [] },
  },
  {
    name: "getContactInfo",
    description: "Récupère les informations de contact et support de Tamkeen",
    parameters: { type: "OBJECT", properties: {}, required: [] },
  },
  {
    name: "getProgramsList",
    description: "Récupère la liste actuelle des programmes de subvention avec leurs dates et statuts",
    parameters: {
      type: "OBJECT",
      properties: {
        activeOnly: {
          type: "BOOLEAN",
          description: "Si true, ne retourne que les programmes actifs (par défaut true)",
        },
      },
      required: [],
    },
  },
  {
    name: "checkEligibility",
    description: "Vérifie l'éligibilité d'un utilisateur aux programmes. À utiliser SEULEMENT quand toutes les informations sont collectées.",
    parameters: {
      type: "OBJECT",
      properties: {
        typeApplicant: {
          type: "STRING",
          enum: ["physique", "morale"],
          description: "Type de demandeur (personne physique ou morale)",
        },
        secteurActivite: {
          type: "STRING",
          description: "Secteur d'activité de l'utilisateur",
        },
        branche: {
          type: "STRING",
          description: "Branche ou sous-secteur de l'activité (si disponible)",
        },
        region: { type: "STRING", description: "Région de l'utilisateur" },
        statutJuridique: { type: "STRING", description: "Statut juridique" },
        montantInvestissement: {
          type: "STRING",
          description: "Montant d'investissement (approximatif)",
        },
        chiffreAffaires: {
          type: "NUMBER",
          description: "Revenus annuels ou chiffre d'affaires (en MAD)",
        },
      },
      required: [
        "secteurActivite",
        "typeApplicant",
        "region",
        "statutJuridique",
        "montantInvestissement",
        "chiffreAffaires",
      ],
    },
  },
];

// ============================================================================
// 4. FONCTIONS MÉTIER (IMPLEMENTATION)
// ============================================================================

async function getTamkeenInfo() {
  return {
    nom: "Tamkeen",
    description: "Votre outil de pré-éligibilité pour les aides publiques au Maroc",
    mission: "Simplifier l'accès aux informations sur les programmes de subventions et offrir un service de pré-éligibilité rapide",
    services: [
      "Test d'éligibilité en ligne rapide",
      "Accompagnement personnalisé avec consultants experts",
      "Information complète sur les programmes publics et dispositifs référencés",
      "Suivi de dossier tout au long du processus",
    ],
    avantages: "Nous aidons les porteurs de projets, entreprises et coopératives à savoir rapidement s'ils répondent aux critères d'accès aux aides publiques.",
  };
}

async function getContactInfo() {
  return {
    siteWeb: "http://masubvention.ma",
    email: "contact@subvention.ma",
    telephone: "+212 522 00 00 00",
    heures: "Lundi-Vendredi 9h00-18h00",
    delaiContact: "Un consultant vous contactera dans les 24h après soumission du formulaire",
  };
}

async function getProgramsList(activeOnly = true) {
  try {
    const programs = await Program.findAll({
      attributes: [
        "name",
        "description",
        "isActive",
        "DateDebut",
        "DateFin",
        "criteres",
        "link",
      ],
      where: activeOnly ? { isActive: true } : undefined,
      order: [
        ["isActive", "DESC"],
        ["DateDebut", "DESC"],
      ],
    });

    return programs.map((program) => {
      const criteres = program.criteres || {};
      return {
        nom: program.name,
        description: program.description,
        actif: program.isActive,
        dateDebut: program.DateDebut,
        dateFin: program.DateFin,
        link: program.link,
        resume: `Programme ${program.name} (${program.isActive ? 'Actif' : 'Inactif'}). ${program.description}`,
      };
    });
  } catch (error) {
    console.error("Erreur lors de la récupération des programmes:", error);
    return [];
  }
}

// Fonction de normalisation (Utilise Gemini pour nettoyer les données avant le check)
async function normalizeUserData(userData) {
  try {
    const normalizePrompt = `Tu es un expert en normalisation de données pour les programmes de subvention marocains.

SECTEURS DISPONIBLES:
- EconomieRurale (agriculture, élevage, pêche rurale)
- Industrie (production, manufacturing)
- CommerceTraditionnelEcommerce (vente, commerce)
- RechercheInnovation (R&D, innovation)
- LogistiqueTransport (transport, logistique)
- SolutionsDigitalesNTIC (tech, IT, numérique)
- ArtisanatActivitesAssimilees (artisanat)
- ActivitesEconomiquesArtCulture (art, culture)
- IndustriesCreaticesCulturelles (média, design)
- ActivitesEconomiquesSport (sport, fitness)
- ActiviteTouristique (tourisme, hôtels, restaurants)
- ServicesPersonnes (services particuliers)
- ServicesEntreprises (services B2B)
- EfficaciteEnergetique (énergie, vert)
- PromotionImmobiliere (immobilier, BTP)
- PecheMaritime
- PecheForiere

RÉGIONS DISPONIBLES:
- Casablanca-Settat, Rabat-Salé-Kénitra, Fès-Meknès, Marrakech-Safi, Tanger-Tétouan-Al Hoceïma, Souss-Massa, Oriental, Drâa-Tafilalet, Béni Mellal-Khénifra, Guelmim-Oued Noun, Laâyoune-Sakia El Hamra, Dakhla-Oued Ed-Dahab.

STATUTS JURIDIQUES PERSONNE PHYSIQUE:
- personne-physique-patente
- auto-entrepreneur
- en-cours-creation
- aucune-forme-juridique

STATUTS JURIDIQUES ENTREPRISE:
- sarl, sarlu, societe-sas, societe-anonyme, en-cours-creation, aucune-forme-juridique

TYPE APPLICANT:
- "physique" OU "morale"

MONTANTS INVESTISSEMENT:
- moins-1M, 1M-50M, plus-50M, aucun-minimum

DONNÉES À NORMALISER:
${JSON.stringify(userData, null, 2)}

INSTRUCTIONS:
Retourne UNIQUEMENT un JSON valide avec les clés : secteurActivite, typeApplicant, region, statutJuridique, montantInvestissement, chiffreAffaires.
Si une donnée manque ou est ambigüe, garde la valeur d'origine.`;

    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });
    const result = await model.generateContent(normalizePrompt);
    const response = await result.response;
    const normalizedText = response.text();

    // Extraction du JSON
    let jsonText = normalizedText
      .replace(/^```json\n/, "")
      .replace(/\n```$/, "")
      .replace(/```/g, "")
      .trim();

    const normalized = JSON.parse(jsonText);

    // Préservation de la branche si présente
    if (userData && userData.branche && !normalized.branche) {
      normalized.branche = userData.branche;
    }

    // Fallback de sécurité pour typeApplicant
    if (normalized.typeApplicant && !["physique", "morale"].includes(normalized.typeApplicant)) {
      normalized.typeApplicant = "physique";
    }

    console.log("Données normalisées par Gemini:", normalized);
    return normalized;

  } catch (error) {
    console.error("Erreur normalisation Gemini:", error);
    return userData; // En cas d'erreur, on retourne les données brutes
  }
}

async function checkEligibility(params) {
  try {
    console.log("=== VÉRIFICATION ÉLIGIBILITÉ ===");
    console.log("Paramètres reçus:", params);

    // 1. Normalisation
    const normalizedParams = await normalizeUserData({
      secteurActivite: params.secteurActivite,
      branche: params.branche,
      typeApplicant: params.typeApplicant,
      region: params.region,
      statutJuridique: params.statutJuridique,
      montantInvestissement: params.montantInvestissement,
      chiffreAffaires: params.chiffreAffaires || 0,
    });

    // 2. Conversion pour le Rules Engine
    const toNumber = (v) => {
      const n = typeof v === "string" ? parseFloat(v) : v;
      return typeof n === "number" && !isNaN(n) ? n : undefined;
    };

    const userProfile = {
      secteur_activite: normalizedParams.secteurActivite,
      branche: normalizedParams.branche,
      type_applicant: normalizedParams.typeApplicant,
      region: normalizedParams.region,
      statut_juridique: normalizedParams.statutJuridique,
      montant_investissement: toNumber(normalizedParams.montantInvestissement) ?? normalizedParams.montantInvestissement,
      chiffre_affaires: toNumber(normalizedParams.chiffreAffaires) ?? 0,
    };

    // 3. Récupération des programmes actifs
    const programs = await Program.findAll({
      where: { isActive: true },
    });

    // 4. Évaluation
    const eligiblePrograms = [];
    const rejectionReasons = [];

    for (const program of programs) {
      const ruleset = program.criteres || {};
      let ok = false;
      try {
        ok = evaluate(ruleset, userProfile);
      } catch (e) {
        ok = false;
      }

      if (ok) {
        eligiblePrograms.push({
          nom: program.name,
          description: program.description,
          link: program.link,
        });
      } else {
        rejectionReasons.push(program.name);
      }
    }

    const result = {
      eligible: eligiblePrograms.length > 0,
      programmes: eligiblePrograms,
      messageDetail: eligiblePrograms.length > 0
        ? `Félicitations ! Vous êtes potentiellement éligible à ${eligiblePrograms.length} programme(s).`
        : "D'après vos critères, aucun programme ne correspond exactement pour le moment.",
      recommandation: "Je vous suggère de remplir le formulaire complet pour qu'un expert valide ces résultats."
    };

    console.log("Résultat éligibilité:", result);
    return result;

  } catch (error) {
    console.error("Erreur checkEligibility:", error);
    return { error: "Une erreur technique est survenue lors du calcul." };
  }
}

// ============================================================================
// 5. GESTIONNAIRE D'APPELS DE FONCTIONS
// ============================================================================

async function handleFunctionCall(functionName, args) {
  console.log(`🔧 Appel outil: ${functionName}`, args);
  switch (functionName) {
    case "getTamkeenInfo":
      return await getTamkeenInfo();
    case "getContactInfo":
      return await getContactInfo();
    case "getProgramsList":
      return await getProgramsList(args.activeOnly !== undefined ? args.activeOnly : true);
    case "checkEligibility":
      return await checkEligibility(args);
    default:
      return { error: "Fonction non reconnue" };
  }
}

// ============================================================================
// 6. RATE LIMITER
// ============================================================================

const rateLimitStore = new Map();
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS = 30; // requêtes par IP

function rateLimiter(req, res, next) {
  const ip = req.ip || req.headers["x-forwarded-for"] || req.connection.remoteAddress;
  const now = Date.now();
  const entry = rateLimitStore.get(ip) || { count: 0, start: now };

  if (now - entry.start > WINDOW_MS) {
    entry.count = 0;
    entry.start = now;
  }

  entry.count += 1;
  rateLimitStore.set(ip, entry);

  if (entry.count > MAX_REQUESTS) {
    return res.status(429).json({ message: "Trop de requêtes. Réessayez plus tard." });
  }
  next();
}

// ============================================================================
// 7. FONCTION PRINCIPALE (CHAT) - CORRIGÉE
// ============================================================================

async function chatWithAI(req, res) {
  try {
    const { message, history } = req.body || {};

    if (!message || typeof message !== "string") {
      return res.status(400).json({ message: "Champ 'message' requis." });
    }

    // --- Configuration du modèle avec les outils ---
    const model = genAI.getGenerativeModel({
      model: "gemini-2.0-flash",
      systemInstruction: SYSTEM_PROMPT,
      tools: [{ functionDeclarations: GEMINI_TOOLS }],
    });

    // --- Formatage de l'historique ---
    const formattedHistory = (history || [])
      .filter(m => m && typeof m.content === "string")
      .slice(-15)
      .map((m) => {
        if (m.role === "user") return { role: "user", parts: [{ text: m.content }] };
        if (m.role === "assistant") return { role: "model", parts: [{ text: m.content }] };
        return null;
      })
      .filter(Boolean);

    // --- Démarrage du Chat ---
    const chat = model.startChat({ history: formattedHistory });
    console.log("📩 User Message:", message);

    // 1er envoi
    let result = await chat.sendMessage(message);
    let response = result.response;
    let functionCalls = response.functionCalls();

    let finalResponseText = "";
    let lastFunctionUsed = null;

    // --- Boucle de gestion des appels de fonction (Multi-turn) ---
    while (functionCalls && functionCalls.length > 0) {
      const toolParts = [];

      for (const call of functionCalls) {
        lastFunctionUsed = call.name;
        const toolResult = await handleFunctionCall(call.name, call.args);

        // --- CORRECTIF CRUCIAL ICI ---
        // L'API Gemini exige un Objet {}, si c'est un Array [], ça plante.
        // On enveloppe le résultat si nécessaire.
        const safeToolResult = Array.isArray(toolResult) || typeof toolResult !== 'object'
          ? { result: toolResult } // On enveloppe le tableau dans un objet
          : toolResult;

        toolParts.push({
          functionResponse: {
            name: call.name,
            response: safeToolResult, // On envoie l'objet enveloppé
          },
        });
      }

      // Renvoi du résultat de la fonction au modèle
      result = await chat.sendMessage(toolParts);
      response = result.response;
      functionCalls = response.functionCalls();
    }

    // --- Réponse finale ---
    finalResponseText = response.text();

    return res.json({
      response: finalResponseText,
      functionUsed: lastFunctionUsed,
    });

  } catch (error) {
    console.error("🔥 Erreur chatWithAI:", error);
    // On renvoie une erreur propre au client
    return res.status(500).json({
      message: "Erreur interne lors du traitement IA",
      detail: error.message
    });
  }
}

module.exports = { chatWithAI, rateLimiter };