const fs = require("fs");
const path = require("path");
const Program = require("../models/Program");
const { anonymizeUserProfile } = require("../utils/anonymize");
const { serializeProgramsForLLM } = require("../utils/programSerializer");
const { callDeepSeekLLM } = require("../utils/llmClient");

const SYSTEM_PROMPT_PATH = path.join(__dirname, "../prompts/agent_persona.md");

/**
 * Generates a structured remediation message using LLM or deterministic fallback.
 * @param {Object} rawUserProfile - Raw user profile from form
 * @param {string} lang - Language code ("fr" | "ar")
 * @param {Array} history - Previous conversation turn messages (for multi-turn)
 */
async function generateRemediationAdvice({ rawUserProfile, lang = "fr", userMessage = null }) {
  // 1. Anonymize user profile
  const anonymizedProfile = anonymizeUserProfile(rawUserProfile);

  // 2. Fetch and serialize active programs
  const activePrograms = await Program.findAll({ where: { isActive: true } });
  const serializedPrograms = serializeProgramsForLLM(activePrograms);

  // Build lean program reference list for frontend enrichment (id + name + link only)
  const programRefs = activePrograms.map((p) => {
    let name = p.name;
    try { name = typeof p.name === "string" ? JSON.parse(p.name) : p.name; } catch (_) {}
    return { id: p.id, name, link: p.link || "#" };
  });

  // 3. Load System Prompt template
  let systemPromptTemplate = "";
  try {
    systemPromptTemplate = fs.readFileSync(SYSTEM_PROMPT_PATH, "utf-8");
  } catch (err) {
    console.error("❌ Failed to read system prompt file:", err.message);
    return buildFallbackResponse(lang);
  }

  // 4. Inject variables into system prompt
  const systemPrompt = systemPromptTemplate
    .replace("{{LANG}}", lang === "ar" ? "arabe marocain professionnel" : "français")
    .replace("{{USER_PROFILE}}", JSON.stringify(anonymizedProfile, null, 2))
    .replace("{{PROGRAMS_CONTEXT}}", JSON.stringify(serializedPrograms, null, 2));

  // 5. Build user prompt
  const userPromptContent = userMessage
    ? `L'utilisateur répond : "${userMessage}". Analyse sa réponse par rapport à son profil et redonne des conseils de remédiation adaptés.`
    : `Veuillez analyser le profil anonymisé ci-joint contre le catalogue des programmes et fournir le diagnostic et les conseils de remédiation en JSON.`;

  // 6. Call LLM
  const result = await callDeepSeekLLM({
    systemPrompt,
    userMessage: userPromptContent,
  });

  if (result.fallback || !result.data) {
    console.warn("⚠️ LLM call failed or returned fallback. Returning graceful fallback UI payload.");
    return buildFallbackResponse(lang);
  }

  return {
    success: true,
    programs: programRefs,
    data: result.data,
    fallbackUsed: false,
  };
}

/**
 * Deterministic Fallback response if LLM is down, key invalid, or times out.
 * Ensures strict system reliability and zero downtime.
 */
function buildFallbackResponse(lang = "fr") {
  const isAr = lang === "ar";
  return {
    success: true,
    fallbackUsed: true,
    data: {
      agentMessage: isAr
        ? "أهلاً بك. يبدو أن معلومات مشروعك الحالية لا تتطابق تمامًا مع شروط البرامج المتاحة اليوم. يمكنك التواصل مباشرة مع أحد مستشارينا لتوجيهك."
        : "Bonjour. D'après les informations saisies, votre projet ne répond pas actuellement à 100% aux critères des programmes ouverts. Vous pouvez contacter un conseiller Tamkeen ou réévaluer votre projet.",
      analysis: {
        closestPrograms: [],
        profileStrengths: [
          isAr ? "مبادرة تقديم الطلب" : "Démarche entrepreneuriale active",
        ],
        generalAdvice: isAr
          ? "تواصل مع فريق الدعم لبحث البدائل المتاحة."
          : "N'hésitez pas à demander un rappel gratuit par un expert Tamkeen.",
      },
      suggestedActions: [
        {
          actionType: "EDIT_FORM",
          label: isAr ? "تعديل وتصحيح المعلومات" : "Corriger les informations",
          metadata: { fieldsToClear: ["montantInvestissement", "numberOfEmployees"] },
        },
        {
          actionType: "VISIT_PROGRAM",
          label: isAr ? "زيارة واستكشاف البرامج" : "Visiter les programmes",
          metadata: { programLink: "https://masubvention.ma/programs" },
        },
        {
          actionType: "CONTACT_ADVISOR",
          label: isAr ? "طلب اتصال من مستشار" : "Parler à un conseiller Tamkeen",
        },
      ],
      followUpQuestion: null,
      escalate: true,
    },
  };
}

module.exports = {
  generateRemediationAdvice,
  buildFallbackResponse,
};
