const crypto = require("crypto");
const api = require("../utils/apiResponse");

/**
 * In-memory cache for anti-replay nonce tracking within freshness window (300 seconds).
 */
const seenNonces = new Map();

/**
 * Timing-safe string comparison preventing side-channel attacks.
 */
function safeCompare(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Middleware d'authentification pour les endpoints internes inter-services (ex: Webhook MLOps).
 * Vérifie la présence d'un secret partagé via l'en-tête X-Internal-Secret ou Authorization Bearer.
 * Valide l'horodatage anti-rejeu (fenêtre de 300 secondes) et la signature HMAC-SHA256 sur les webhooks.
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

  // Extraction des en-têtes de sécurité Webhook anti-rejeu
  const rawTimestamp = req.headers["x-webhook-timestamp"];
  const incomingSignature = req.headers["x-webhook-signature"];
  const nonce = req.headers["x-webhook-nonce"];

  // Compatibilité ascendante : si aucun en-tête webhook n'est transmis, validation du secret seul pour appelants internes non-webhook
  if (!rawTimestamp && !incomingSignature) {
    return next();
  }

  // 1. Validation de l'horodatage et de la fenêtre de fraîcheur (300 secondes / 5 minutes)
  if (!rawTimestamp) {
    return api.error(res, "Accès refusé : horodatage manquant (en-tête X-Webhook-Timestamp requis).", 401);
  }

  const timestamp = parseInt(rawTimestamp, 10);
  const now = Math.floor(Date.now() / 1000);
  const toleranceSeconds = 300;

  if (isNaN(timestamp) || Math.abs(now - timestamp) > toleranceSeconds) {
    return api.error(
      res,
      "Accès refusé : requête expirée ou horodatage invalide (tolérance 300s).",
      401
    );
  }

  // 2. Présence de la signature HMAC
  if (!incomingSignature) {
    return api.error(
      res,
      "Accès refusé : signature HMAC manquante (en-tête X-Webhook-Signature requis).",
      401
    );
  }

  // 3. Vérification anti-rejeu par nonce unique dans la fenêtre de validité
  if (nonce) {
    if (seenNonces.has(nonce)) {
      return api.error(res, "Accès refusé : jeton anti-rejeu (nonce) déjà utilisé.", 403);
    }
  }

  // 4. Détermination du corps de requête (rawBody ou fallback JSON.stringify)
  const bodyPayload = req.rawBody
    ? (Buffer.isBuffer(req.rawBody) ? req.rawBody.toString("utf8") : String(req.rawBody))
    : (typeof req.body === "string" ? req.body : (req.body ? JSON.stringify(req.body) : ""));

  // Candidats de signature acceptés : ${timestamp}.${nonce}.${body} et ${timestamp}.${body}
  const candidates = [];
  if (nonce) {
    candidates.push(`${timestamp}.${nonce}.${bodyPayload}`);
  }
  candidates.push(`${timestamp}.${bodyPayload}`);

  if (req.body && typeof req.body === "object" && req.rawBody) {
    const stringified = JSON.stringify(req.body);
    if (stringified !== bodyPayload) {
      if (nonce) candidates.push(`${timestamp}.${nonce}.${stringified}`);
      candidates.push(`${timestamp}.${stringified}`);
    }
  }

  let signatureValid = false;
  for (const candidate of candidates) {
    const expectedHex = crypto.createHmac("sha256", configuredSecret).update(candidate).digest("hex");
    const expectedPrefixed = "sha256=" + expectedHex;

    if (safeCompare(incomingSignature, expectedPrefixed) || safeCompare(incomingSignature, expectedHex)) {
      signatureValid = true;
      break;
    }
  }

  if (!signatureValid) {
    return api.error(res, "Accès refusé : signature HMAC de webhook invalide.", 403);
  }

  // Enregistrement du nonce dans le cache anti-rejeu avec expiration
  if (nonce) {
    seenNonces.set(nonce, now + toleranceSeconds);
    if (seenNonces.size > 1000) {
      for (const [k, exp] of seenNonces.entries()) {
        if (exp < now) seenNonces.delete(k);
      }
    }
  }

  next();
}

module.exports = internalAuthMiddleware;

