const crypto = require("crypto");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { generateRemediationAdvice } = require("../services/agentService");
const AgentConversation = require("../models/AgentConversation");

const MAX_TURNS_PER_SESSION = 5;

exports.consultAgent = asyncHandler(async (req, res) => {
  const { formData, lang = "fr", testId = null, sessionId, userMessage = null } = req.body;

  if (!formData || typeof formData !== "object") {
    return api.error(res, "Profil utilisateur requis.", 400);
  }

  const effectiveSessionId = sessionId || `sess_${crypto.randomUUID().slice(0, 8)}`;

  // 1. Check rate limit per sessionId
  let turnCount = 1;
  const existingConv = await AgentConversation.findAll({
    where: { sessionId: effectiveSessionId },
    order: [["createdAt", "DESC"]],
  });

  if (existingConv && existingConv.length >= MAX_TURNS_PER_SESSION) {
    return api.ok(res, {
      success: true,
      rateLimited: true,
      data: {
        agentMessage: lang === "ar"
          ? "لقد وصلت إلى الحد الأقصى للمحادثة. يسعد مستشارنا البشري التواصل معك مباشرة."
          : "Vous avez atteint la limite de conseils automatisés pour cette session. Un conseiller Tamkeen peut prendre le relais.",
        suggestedActions: [
          {
            actionType: "CONTACT_ADVISOR",
            label: lang === "ar" ? "طلب اتصال من مستشار" : "Parler à un conseiller Tamkeen",
          },
          {
            actionType: "NEW_TEST",
            label: lang === "ar" ? "إعادة إجرائ الاختبار" : "Refaire une évaluation",
          },
        ],
        escalate: true,
      },
    });
  }

  if (existingConv && existingConv.length > 0) {
    turnCount = existingConv.length + 1;
  }

  // 2. Generate remediation advice from LLM service
  const agentResult = await generateRemediationAdvice({
    rawUserProfile: formData,
    lang,
    userMessage,
  });

  // 3. Persist conversation turn
  try {
    await AgentConversation.create({
      sessionId: effectiveSessionId,
      testId: testId ? parseInt(testId, 10) : null,
      lang,
      userPayload: formData,
      llmResponse: agentResult.data,
      turnCount,
      fallbackUsed: agentResult.fallbackUsed,
    });
  } catch (err) {
    console.error("⚠️ Failed to record AgentConversation:", err.message);
  }

  // 4. Return response
  return api.ok(res, {
    success: true,
    sessionId: effectiveSessionId,
    turnCount,
    turnsRemaining: MAX_TURNS_PER_SESSION - turnCount,
    fallbackUsed: agentResult.fallbackUsed,
    programs: agentResult.programs || [],
    data: agentResult.data,
  });
});
