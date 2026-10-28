// Centralized error handling middleware
// Usage: throw new ValidationError(...) inside an asyncHandler-wrapped route,
//        or next(err) from any middleware. Must be mounted after all routes.

const {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  PdfExtractionError,
  LlmServiceError,
  ServiceUnavailableError,
} = require("../utils/customErrors");

// Translate well-known third-party errors into a { status, code, message, details } shape.
function normalizeError(err) {
  // 1. Our own business errors (most specific first)
  if (
    err instanceof ValidationError ||
    err instanceof UnauthorizedError ||
    err instanceof ForbiddenError ||
    err instanceof NotFoundError ||
    err instanceof ConflictError ||
    err instanceof PdfExtractionError ||
    err instanceof LlmServiceError ||
    err instanceof ServiceUnavailableError ||
    err instanceof AppError
  ) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
      expose: true,
    };
  }

  // 2. Malformed JSON body / payload too large (body-parser)
  if (err.type === "entity.parse.failed") {
    return { status: 400, code: "INVALID_JSON", message: "Corps de requête JSON invalide", expose: true };
  }
  if (err.type === "entity.too.large") {
    return { status: 413, code: "PAYLOAD_TOO_LARGE", message: "Requête trop volumineuse", expose: true };
  }

  // 3. File uploads (multer)
  if (err.name === "MulterError") {
    const tooLarge = err.code === "LIMIT_FILE_SIZE";
    return {
      status: tooLarge ? 413 : 400,
      code: tooLarge ? "FILE_TOO_LARGE" : "UPLOAD_ERROR",
      message: tooLarge ? "Fichier trop volumineux" : err.message,
      details: err.field ? { field: err.field } : undefined,
      expose: true,
    };
  }

  // 4. Database (Sequelize)
  if (
    err.name === "SequelizeConnectionRefusedError" ||
    err.name === "SequelizeConnectionError" ||
    err.name === "SequelizeTimeoutError" ||
    err.name === "SequelizeHostNotFoundError"
  ) {
    return {
      status: 503,
      code: "DATABASE_UNAVAILABLE",
      message: "Base de données temporairement indisponible",
      expose: true,
    };
  }
  if (err.name === "SequelizeValidationError") {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Données invalides",
      details: err.errors?.map((e) => ({ field: e.path, message: e.message })),
      expose: true,
    };
  }
  if (err.name === "SequelizeUniqueConstraintError") {
    return {
      status: 409,
      code: "CONFLICT",
      message: "Cette ressource existe déjà",
      details: err.errors?.map((e) => ({ field: e.path, message: e.message })),
      expose: true,
    };
  }
  if (err.name === "SequelizeForeignKeyConstraintError") {
    return { status: 409, code: "CONFLICT", message: "Référence invalide ou ressource liée", expose: true };
  }

  // 5. Authentication tokens (jsonwebtoken)
  if (err.name === "TokenExpiredError") {
    return { status: 401, code: "TOKEN_EXPIRED", message: "Session expirée, veuillez vous reconnecter", expose: true };
  }
  if (err.name === "JsonWebTokenError") {
    return { status: 401, code: "INVALID_TOKEN", message: "Jeton d'authentification invalide", expose: true };
  }

  // 6. Legacy errors created with err.status (e.g. http-errors) — keep previous behaviour
  const isProd = process.env.NODE_ENV === "production";
  const status = err.status || err.statusCode || 500;
  return {
    status,
    code: status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR",
    message: err.message || "Erreur serveur",
    details: err.details,
    // Unexpected 5xx: never leak internal messages to clients in production
    expose: status < 500 || !isProd,
  };
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Response already started (e.g. streaming): let Express close the connection
  if (res.headersSent) return next(err);

  const { status, code, message, details, expose } = normalizeError(err);

  if (process.env.NODE_ENV !== "test") {
    // eslint-disable-next-line no-console
    console.error(
      `[ERROR] ${req.method} ${req.originalUrl} -> ${status} ${code}: ${err.message}`,
      details || "",
      status >= 500 ? `\n${err.stack}` : ""
    );
  }

  res.status(status).json({
    success: false,
    message: expose ? message : "Une erreur inattendue est survenue",
    code,
    ...(expose && details !== undefined && { details }),
  });
}

module.exports = errorHandler;
