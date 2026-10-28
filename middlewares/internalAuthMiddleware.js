const crypto = require("crypto");
const api = require("../utils/apiResponse");

/**
 * Middleware d'authentification pour les endpoints internes inter-services (ex: Webhook MLOps).
 * Vérifie la présence d'un secret partagé via l'en-tête X-Internal-Secret ou Authorization Bearer.
 * Utilise crypto.timingSafeEqual pour prévenir les attaques par canal auxiliaire (timing attacks).
 */
function internalAuthMiddleware(req, res, next) {
  const configuredSecret = process.env.INTERNAL_WEBHOOK_SECRET;

  if (!configuredSecret) {
    if (process.env.NODE_ENV === "production") {
      console.error("[SECURITY CRITICAL] INTERNAL_WEBHOOK_SECRET non configuré en production ! Requête bloquée.");
      return api.error(res, "Configuration de sécurité du serveur incomplète.", 500);
    }
    console.warn("[SECURITY WARNING] INTERNAL_WEBHOOK_SECRET non configuré dans .env. Passage autorisé uniquement en environnement de développement.");
    return next();
  }

  // Extraction du secret depuis les en-têtes X-Internal-Secret ou Authorization
  let incomingSecret = req.headers["x-internal-secret"];

  if (!incomingSecret && req.headers["authorization"]) {
    const authHeader = req.headers["authorization"];
    if (authHeader.startsWith("Bearer ")) {
      incomingSecret = authHeader.slice(7).trim();
    } else {
      incomingSecret = authHeader.trim();
    }
  }

  if (!incomingSecret) {
    return api.error(
      res,
      "Accès refusé : jeton d'authentification interne manquant (en-tête X-Internal-Secret ou Authorization requis).",
      401
    );
  }

  try {
    const incomingBuffer = Buffer.from(String(incomingSecret), "utf8");
    const configuredBuffer = Buffer.from(String(configuredSecret), "utf8");

    // Vérification de longueur et comparaison en temps constant
    if (
      incomingBuffer.length !== configuredBuffer.length ||
      !crypto.timingSafeEqual(incomingBuffer, configuredBuffer)
    ) {
      return api.error(res, "Accès refusé : jeton d'authentification interne invalide.", 403);
    }
  } catch (err) {
    return api.error(res, "Accès refusé : échec de validation du jeton interne.", 403);
  }

  next();
}

module.exports = internalAuthMiddleware;
