const authMiddleware = require("./authMiddleware");
const { ForbiddenError } = require("../utils/customErrors");

const authAdmin = (req, res, next) => {
  return authMiddleware(req, res, (err) => {
    if (err) return next(err);
    const isAdmin =
      req.user?.isAdminTable === true ||
      req.admin?.isAdminTable === true ||
      req.user?.role === "Administrateur" ||
      req.user?.role === "Consultant" ||
      req.admin?.role === "Administrateur" ||
      req.admin?.role === "Consultant";

    if (!isAdmin) {
      return next(new ForbiddenError("Accès réservé aux administrateurs."));
    }
    next();
  });
};

module.exports = authAdmin;
