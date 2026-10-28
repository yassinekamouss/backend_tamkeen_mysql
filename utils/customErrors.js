// Custom application errors
// Usage:
//   const { ValidationError } = require("../utils/customErrors");
//   throw new ValidationError("Le champ CAPEX est requis", ["body.capex est requis"]);
//
// Each error carries:
//   - status        HTTP status code returned to the client
//   - code          stable machine-readable identifier (useful for the frontend)
//   - details       optional extra payload (field errors, upstream info...)
//   - isOperational true = expected/business error whose message is safe to expose

class AppError extends Error {
  constructor(message, status = 500, code = "INTERNAL_ERROR", details) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.statusCode = status; // compat with code reading err.statusCode
    this.code = code;
    if (details !== undefined) this.details = details;
    this.isOperational = true;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

// 400 - Invalid input sent by the client
class ValidationError extends AppError {
  constructor(message = "Données invalides", details) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

// 404 - Requested resource does not exist
class NotFoundError extends AppError {
  constructor(message = "Ressource introuvable", details) {
    super(message, 404, "NOT_FOUND", details);
  }
}

// 401 - Authentication required or failed
class UnauthorizedError extends AppError {
  constructor(message = "Authentification requise", details) {
    super(message, 401, "UNAUTHORIZED", details);
  }
}

// 403 - Authenticated but forbidden (insufficient permissions / deactivated account)
class ForbiddenError extends AppError {
  constructor(message = "Accès refusé", details) {
    super(message, 403, "FORBIDDEN", details);
  }
}

// 409 - Resource conflict (duplicate email, duplicate key, concurrent modification)
class ConflictError extends AppError {
  constructor(message = "La ressource existe déjà ou est en conflit", details) {
    super(message, 409, "CONFLICT", details);
  }
}

// 422 - PDF received but could not be read/parsed (scanned, encrypted, corrupted...)
class PdfExtractionError extends AppError {
  constructor(message = "Impossible d'extraire les données du document PDF", details) {
    super(message, 422, "PDF_EXTRACTION_FAILED", details);
  }
}

// 502 - Upstream LLM / MLOps service failed or returned an unusable response
class LlmServiceError extends AppError {
  constructor(message = "Le service d'analyse est momentanément indisponible", details) {
    super(message, 502, "LLM_SERVICE_ERROR", details);
  }
}

// 503 - Service temporarily unavailable (downstream database/service outage)
class ServiceUnavailableError extends AppError {
  constructor(message = "Service temporairement indisponible", details) {
    super(message, 503, "SERVICE_UNAVAILABLE", details);
  }
}

module.exports = {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  PdfExtractionError,
  LlmServiceError,
  ServiceUnavailableError,
};

