const rateLimit = require("express-rate-limit");

/**
 * Dedicated Rate Limiter for LLM Agent endpoint (/api/test/eligibilite/agent)
 * Limit: 15 requests per 15 minutes per IP (production)
 */
const agentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === "production" ? 15 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    rateLimited: true,
    error: "Trop de requêtes au conseiller IA depuis cette adresse IP. Veuillez patienter avant de réessayer.",
  },
  handler: (req, res, next, options) => {
    return res.status(429).json(options.message);
  },
});

module.exports = agentLimiter;
