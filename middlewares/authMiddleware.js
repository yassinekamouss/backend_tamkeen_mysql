const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Admin = require("../models/Admin");

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

  const isAdminRoute =
    req.originalUrl.includes(process.env.ADMIN_URL_PREFIX || "/api/admin") ||
    req.originalUrl.includes("/api/admin");

  let token = bearerToken;

  if (!token) {
    if (isAdminRoute) {
      token = req.cookies?.adminToken || req.cookies?.authToken || req.cookies?.clientToken;
    } else {
      token = req.cookies?.authToken || req.cookies?.clientToken || req.cookies?.adminToken;
    }
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Accès refusé : Token d'authentification manquant.",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "default_secret");

    // Si le token provient de la table Admin
    if (decoded.isAdminTable) {
      const admin = await Admin.findByPk(decoded.id);

      if (!admin) {
        return res.status(401).json({
          success: false,
          message: "Compte administrateur introuvable ou désactivé.",
        });
      }

      req.admin = {
        id: String(admin.id),
        email: admin.email,
        role: admin.role,
        isAdminTable: true,
      };
      
      // Alias pour compatibilité
      req.user = req.admin;

      return next();
    }

    // Comportement par défaut : table User
    const user = await User.findByPk(decoded.id, {
      attributes: { exclude: ["password_hash"] },
    });

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "Compte utilisateur introuvable ou désactivé.",
      });
    }

    // Pointeur d'utilisateur unifié
    req.user = user;

    // Alias pour rétrocompatibilité ascendante avec les anciens contrôleurs/middlewares
    req.client = {
      id: String(user.id),
      email: user.email,
      role: user.role,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    };

    req.admin = {
      id: String(user.id),
      email: user.email,
      role: user.role,
    };

    next();
  } catch (error) {
    console.error("[authMiddleware] JWT Verification Failed:", error.message, "Token:", token);
    return res.status(403).json({
      success: false,
      message: "Jeton d'authentification invalide ou expiré.",
    });
  }
};

module.exports = authMiddleware;
