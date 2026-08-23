const jwt = require("jsonwebtoken");
const User = require("../models/User");

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

  const token =
    bearerToken ||
    req.cookies?.authToken ||
    req.cookies?.clientToken ||
    req.cookies?.adminToken;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Accès refusé : Token d'authentification manquant.",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "default_secret");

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
    return res.status(403).json({
      success: false,
      message: "Jeton d'authentification invalide ou expiré.",
    });
  }
};

module.exports = authMiddleware;
