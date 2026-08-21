const jwt = require("jsonwebtoken");
const Personne = require("../models/Personne");

// Middleware d'authentification client
const authClient = async (req, res, next) => {
  const token = req.cookies.clientToken || req.headers.authorization?.split(" ")[1];
  
  if (!token) {
    return res.status(401).json({ success: false, message: "Token manquant." });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const client = await Personne.findByPk(decoded.id, {
      attributes: ["id", "email"],
    });
    
    if (!client) {
      return res.status(401).json({
        success: false,
        message: "Compte client introuvable ou supprimé.",
      });
    }

    req.client = { id: String(client.id), email: client.email };
    next();
  } catch (error) {
    return res.status(403).json({ success: false, message: "Token invalide." });
  }
};

module.exports = authClient;
