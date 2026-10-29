const { ValidationError } = require("../utils/customErrors");

/**
 * Strict validator for POST /api/test/eligibilite/agent
 */
function validateAgentPayload(req, res, next) {
  const errors = [];
  const body = req.body;

  if (!body || typeof body !== "object") {
    return next(new ValidationError("Corps de requête manquant ou invalide."));
  }

  // 1. Raw body size limit (25 KB)
  try {
    const rawLength = JSON.stringify(body).length;
    if (rawLength > 25600) {
      return next(new ValidationError("Payload trop volumineux (maximum 25 Ko)."));
    }
  } catch (err) {
    return next(new ValidationError("Payload JSON non sérialisable."));
  }

  // 2. Validate formData
  const { formData, lang, testId, sessionId, userMessage } = body;

  if (!formData || typeof formData !== "object" || Array.isArray(formData)) {
    errors.push("formData est requis et doit être un objet.");
  } else {
    // Check applicantType
    if (!formData.applicantType || !["physique", "morale"].includes(formData.applicantType)) {
      errors.push("formData.applicantType doit être 'physique' ou 'morale'.");
    }

    // Limit key count and string length
    const keys = Object.keys(formData);
    if (keys.length > 35) {
      errors.push("formData contient un nombre excessif de champs (max 35).");
    }

    for (const key of keys) {
      const val = formData[key];
      if (typeof val === "string" && val.length > 500) {
        errors.push(`formData.${key} dépasse la longueur maximale de 500 caractères.`);
      }
    }
  }

  // 3. Validate lang
  if (lang !== undefined && lang !== null) {
    if (typeof lang !== "string" || !["fr", "ar"].includes(lang)) {
      errors.push("lang doit être 'fr' ou 'ar'.");
    }
  }

  // 4. Validate sessionId
  if (sessionId !== undefined && sessionId !== null && sessionId !== "") {
    if (typeof sessionId !== "string" || sessionId.length > 64 || !/^[a-zA-Z0-9_\-:]+$/.test(sessionId)) {
      errors.push("sessionId invalide (doit contenir au maximum 64 caractères alphanumériques).");
    }
  }

  // 5. Validate testId
  if (testId !== undefined && testId !== null && testId !== "") {
    const parsedId = Number(testId);
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      errors.push("testId doit être un entier positif.");
    }
  }

  // 6. Validate userMessage
  if (userMessage !== undefined && userMessage !== null && userMessage !== "") {
    if (typeof userMessage !== "string" || userMessage.length > 500) {
      errors.push("userMessage ne doit pas dépasser 500 caractères.");
    }
  }

  if (errors.length > 0) {
    return next(new ValidationError("Validation échouée pour le conseiller IA.", errors));
  }

  next();
}

module.exports = validateAgentPayload;
