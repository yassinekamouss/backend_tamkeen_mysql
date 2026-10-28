// Standard API JSON response helpers
const isProd = process.env.NODE_ENV === "production";

function defaultCodeForStatus(status) {
  switch (status) {
    case 400: return "VALIDATION_ERROR";
    case 401: return "UNAUTHORIZED";
    case 403: return "FORBIDDEN";
    case 404: return "NOT_FOUND";
    case 409: return "CONFLICT";
    case 413: return "PAYLOAD_TOO_LARGE";
    case 422: return "UNPROCESSABLE_ENTITY";
    case 429: return "RATE_LIMIT_EXCEEDED";
    case 502: return "LLM_SERVICE_ERROR";
    case 503: return "SERVICE_UNAVAILABLE";
    default: return status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";
  }
}

module.exports = {
  ok(res, data = {}, status = 200) {
    return res.status(status).json({ success: true, ...data });
  },
  created(res, data = {}) {
    return res.status(201).json({ success: true, ...data });
  },
  error(res, message = "Erreur serveur", status = 500, extra = {}) {
    const code = extra.code || defaultCodeForStatus(status);
    const safeMessage = (status >= 500 && isProd) ? "Une erreur inattendue est survenue" : message;
    return res.status(status).json({
      success: false,
      message: safeMessage,
      code,
      ...extra,
    });
  },
};
