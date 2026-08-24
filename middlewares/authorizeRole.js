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
        return res.status(401).json({
          success: false,
          from: "authorizeRole",
          message: "Utilisateur non authentifié.",
        });
      }

      if (!roles.includes(currentRole)) {
        console.error(`[authorizeRole] Access denied. Expected one of: ${roles.join(", ")}, but got: ${currentRole}`);
        return res.status(403).json({
          success: false,
          from: "authorizeRole",
          message: `Accès refusé : rôle '${currentRole}' non autorisé (requis : ${roles.join(", ")}).`,
        });
      }

      next();
    } catch (error) {
      console.error("Erreur authorizeRole:", error);
      return res.status(500).json({
        success: false,
        from: "authorizeRole",
        message: "Erreur serveur d'autorisation.",
      });
    }
  };
};

module.exports = authorizeRole;
