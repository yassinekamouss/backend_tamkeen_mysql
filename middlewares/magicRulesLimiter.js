const rateLimit = require("express-rate-limit");

/**
 * Rate limiter strict pour protéger le microservice Python FastAPI
 * Limite : 5 requêtes par minute par IP
 */
const magicRulesLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5, // 5 requêtes par minute
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: "Trop de requêtes de génération de règles IA. Veuillez patienter une minute avant de réessayer (limite : 5 requêtes/min)."
  },
  handler: (req, res, next, options) => {
    return res.status(429).json(options.message);
  }
});

module.exports = magicRulesLimiter;
