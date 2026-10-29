const jwt = require("jsonwebtoken");
const TestElegibilite = require("../models/TestElegibilite");
const {
  ValidationError,
  NotFoundError,
  UnauthorizedError,
} = require("../utils/customErrors");

/**
 * Middleware de protection pour la mise à jour des préférences de contact (F2-5).
 * Autorise :
 * 1. Les administrateurs / consultants (via req.user, req.admin, ou JWT admin)
 * 2. Le client propriétaire du test (req.user.id === test.client_id)
 * 3. Un visiteur public muni d'un jeton signé 'testToken' valide pour ce testId précis.
 * Rejette toute requête non autorisée avec un code HTTP 401.
 */
const protectContactPreference = async (req, res, next) => {
  try {
    const { id } = req.params;
    const testId = parseInt(id, 10);
    if (isNaN(testId) || testId <= 0) {
      throw new ValidationError("ID de test invalide.");
    }

    const test = await TestElegibilite.findByPk(testId);
    if (!test) {
      throw new NotFoundError("Test non trouvé.");
    }

    let authorized = false;

    // 1. Authentification session / JWT classique
    const currentUser = req.user;
    if (!currentUser) {
      const authHeader = req.headers.authorization;
      const bearer =
        authHeader && authHeader.startsWith("Bearer ")
          ? authHeader.split(" ")[1]
          : null;
      const token =
        bearer ||
        req.cookies?.authToken ||
        req.cookies?.clientToken ||
        req.cookies?.adminToken;

      if (token && process.env.JWT_SECRET) {
        try {
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          if (
            decoded.isAdminTable ||
            decoded.role === "admin" ||
            decoded.role === "Administrateur" ||
            decoded.role === "Consultant"
          ) {
            authorized = true;
          } else if (
            decoded.id &&
            ((test.client_id && parseInt(decoded.id, 10) === parseInt(test.client_id, 10)) ||
             (test.userId && parseInt(decoded.id, 10) === parseInt(test.userId, 10)))
          ) {
            authorized = true;
          } else if (
            test.data?.email &&
            decoded.email &&
            test.data.email.toLowerCase() === decoded.email.toLowerCase()
          ) {
            authorized = true;
          }
        } catch (e) {
          // Ignorer pour vérifier ensuite le jeton de test
        }
      }
    } else {
      const isAdmin =
        currentUser.isAdminTable === true ||
        req.admin?.isAdminTable === true ||
        currentUser.role === "admin" ||
        currentUser.role === "Administrateur" ||
        currentUser.role === "Consultant";

      if (
        isAdmin ||
        (test.client_id && parseInt(currentUser.id, 10) === parseInt(test.client_id, 10)) ||
        (test.userId && parseInt(currentUser.id, 10) === parseInt(test.userId, 10))
      ) {
        authorized = true;
      }
    }

    // 2. Jeton temporaire signé de test (header x-test-token, Authorization: Bearer, body ou query)
    if (!authorized) {
      const testToken =
        req.headers["x-test-token"] ||
        (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")
          ? req.headers.authorization.split(" ")[1]
          : null) ||
        req.body?.token ||
        req.body?.testToken ||
        req.query?.token ||
        req.query?.testToken;

      if (testToken && process.env.JWT_SECRET) {
        try {
          const decoded = jwt.verify(testToken, process.env.JWT_SECRET);
          const isMatchingPurpose =
            decoded.type === "test_access" ||
            decoded.purpose === "eligibility_test";
          if (
            decoded &&
            isMatchingPurpose &&
            parseInt(decoded.testId, 10) === testId
          ) {
            authorized = true;
          }
        } catch (err) {
          // Token expiré ou invalide
        }
      }
    }

    if (!authorized) {
      throw new UnauthorizedError(
        "Accès refusé : authentification ou jeton de test valide requis."
      );
    }

    // Attacher le test vérifié pour éviter une double requête DB dans le contrôleur
    req.test = test;
    req.isContactAuthorized = true;

    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = protectContactPreference;
