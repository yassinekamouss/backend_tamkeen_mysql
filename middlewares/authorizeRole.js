const { UnauthorizedError, ForbiddenError } = require("../utils/customErrors");

/**
 * Middleware RBAC de validation des rôles utilisateurs
 * @param {...string} allowedRoles - Ex: 'ADMIN', 'CONSULTANT', 'CLIENT'
 */
const authorizeRole = (...allowedRoles) => {
  const roles = Array.isArray(allowedRoles[0]) ? allowedRoles[0] : allowedRoles;

  return (req, res, next) => {
    try {
      const currentRole = req.user?.role || req.admin?.role;

      if (!currentRole) {
        throw new UnauthorizedError("Utilisateur non authentifié.");
      }

      if (!roles.includes(currentRole)) {
        throw new ForbiddenError(
          `Accès refusé : rôle '${currentRole}' non autorisé (requis : ${roles.join(", ")}).`
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};

module.exports = authorizeRole;
