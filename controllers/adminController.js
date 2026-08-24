// controllers/adminController.js
const { Op } = require("sequelize");
const Admin = require("../models/Admin");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const sendEmail = require("../utils/email");

// POST /api/admin/register
exports.registerAdmin = async (req, res) => {
  const { email, password, username, role } = req.body;

  try {
    // Vérifier si l'admin existe déjà
    const exists = await Admin.findOne({ where: { email } });
    if (exists) {
      return res.status(400).json({ message: "Admin déjà existant." });
    }

    // Hacher le mot de passe
    const hashedPassword = await bcrypt.hash(password, 10);

    // Créer un nouvel admin
    const newAdmin = await Admin.create({
      email,
      password: hashedPassword,
      username,
      role: role || "Consultant",
    });

    res.status(201).json({
      message: "Admin créé avec succès.",
      admin: {
        _id: newAdmin.id,
        email: newAdmin.email,
        username: newAdmin.username,
        role: newAdmin.role,
      },
    });
  } catch (err) {
    console.error("Erreur registerAdmin:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// PUT /api/admin/:id
exports.updateAdmin = async (req, res) => {
  const { id } = req.params;
  const { email, username, role } = req.body;

  try {
    // Vérifier si l'admin existe
    const admin = await Admin.findByPk(id);
    if (!admin) {
      return res.status(404).json({ message: "Admin non trouvé." });
    }

    // Mettre à jour les champs
    if (email) admin.email = email;
    if (username) admin.username = username;
    if (role) admin.role = role;

    // Sauvegarder les modifications
    await admin.save();

    res.status(200).json({
      message: "Admin modifié avec succès.",
      admin: {
        _id: admin.id,
        email: admin.email,
        username: admin.username,
        role: admin.role,
      },
    });
  } catch (err) {
    console.error("Erreur editAdmin:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// POST /api/admin/login
exports.loginAdmin = async (req, res) => {
  const { email, password } = req.body;

  try {
    // Vérifier si l'admin existe
    const admin = await Admin.findOne({ where: { email } });
    if (!admin) {
      return res.status(401).json({ message: "Email invalide." });
    }

    // Vérifier le mot de passe
    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Mot de passe incorrect." });
    }

    // Générer un token JWT
    const token = jwt.sign(
      { id: admin.id, role: admin.role, isAdminTable: true },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );
    const isProd = process.env.NODE_ENV === "production";
    res.cookie("adminToken", token, {
      httpOnly: true,
      secure: isProd, // HTTPS seulement en prod
      sameSite: isProd ? "Strict" : "Lax",
      maxAge: 24 * 60 * 60 * 1000, // 1 jour
    });

    res.status(200).json({
      message: "Connexion réussie.",
      admin: {
        _id: admin.id,
        email: admin.email,
        username: admin.username,
        role: admin.role,
      },
    });
  } catch (err) {
    console.error("Erreur loginAdmin:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// GET /api/admin/

// GET /api/admin/
exports.getAllAdmins = async (req, res) => {
  try {
    const admins = await Admin.findAll({
      attributes: ["id", "email", "username", "role"],
    });

    // Reformater la réponse pour utiliser _id
    const formattedAdmins = admins.map((admin) => ({
      _id: admin.id,
      email: admin.email,
      username: admin.username,
      role: admin.role,
    }));

    res.status(200).json(formattedAdmins);
  } catch (err) {
    console.error("Erreur getAllAdmins:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// GET /api/admin/others
exports.getOtherAdmins = async (req, res) => {
  try {
    const admins = await Admin.findAll({
      where: { id: { [Op.ne]: req.admin.id } },
      attributes: ["id", "email", "username", "role"],
    });

    const formattedAdmins = admins.map((admin) => ({
      _id: admin.id,
      email: admin.email,
      username: admin.username,
      role: admin.role,
    }));

    res.status(200).json(formattedAdmins);
  } catch (err) {
    console.error("Erreur getOtherAdmins:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// DELETE /api/admin/
exports.deleteAdmin = async (req, res) => {
  const { id } = req.params;

  try {
    const admin = await Admin.findByPk(id);
    if (!admin) {
      return res.status(404).json({ message: "Admin non trouvé." });
    }

    await Admin.destroy({ where: { id } });

    res.status(200).json({ message: "Admin supprimé avec succès." });
  } catch (err) {
    console.error("Erreur deleteAdmin:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

// POST /api/admin/logout
exports.logoutAdmin = (req, res) => {
  const isProd = process.env.NODE_ENV === "production";

  res.clearCookie("adminToken", {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "Strict" : "Lax",
  });

  res.status(200).json({ message: "Déconnecté avec succès." });
};

// GET /api/admin/me
exports.getAdminProfile = async (req, res) => {
  try {
    const admin = await Admin.findByPk(req.admin.id, {
      attributes: ["id", "username", "email", "role"],
    });

    if (!admin) {
      return res.status(404).json({ message: "Admin non trouvé." });
    }

    res.json({ admin: { ...admin.toJSON(), _id: admin.id, id: undefined } });

  } catch (error) {
    console.error("Erreur getAdminProfile:", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};
// POST /api/admin/:id/reset-password
exports.resetPassword = async (req, res) => {
  const { id } = req.params;

  try {
    const admin = await Admin.findByPk(id);
    if (!admin) {
      return res.status(404).json({ message: "Admin non trouvé." });
    }

    const newPassword = crypto.randomBytes(6).toString("hex");
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    admin.password = hashedPassword;
    await admin.save();

    const logoUrl = `${process.env.FRONTEND_ORIGIN}/tamkeen.png`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; background-color:#f4f4f4; padding: 30px;">
        <div style="max-width: 600px; margin: 0 auto; background:#ffffff; border-radius:10px; padding: 20px; box-shadow:0 3px 8px rgba(0,0,0,0.1);">

          <div style="text-align:center; margin-bottom:20px;">
            <img src="${logoUrl}" alt="Tamkeen Center" style="width:150px;"/>
          </div>

          <h2 style="color:#333; text-align:center;">Réinitialisation de Mot de Passe</h2>

          <p style="color:#555; font-size:15px;">
            Bonjour <strong>${admin.username || ""}</strong>,
          </p>

          <p style="color:#555; font-size:15px; line-height:1.6;">
            Votre mot de passe a été réinitialisé avec succès.  
            Voici votre nouveau mot de passe sécurisé :
          </p>

          <div style="margin: 25px 0; text-align:center;">
            <div style="display:inline-block; padding:12px 20px; background:#007bff; color:#fff; font-size:18px; border-radius:8px; font-weight:bold;">
              ${newPassword}
            </div>
          </div>

        <p style="color:#555; font-size:15px; line-height:1.6;">
        Veuillez utiliser ce nouveau mot de passe pour accéder à votre compte.
      </p>


          <div style="text-align:center; margin-top:30px;">
            <a href="${process.env.FRONTEND_ORIGIN}/admin/login"
               style="background:#28a745; color:white; padding:12px 18px; border-radius:6px; text-decoration:none; font-size:16px;">
              Se connecter
            </a>
          </div>

          <p style="text-align:center; color:#999; margin-top:30px; font-size:13px;">
            Tamkeen Center • Support automatique
          </p>

        </div>
      </div>
    `;

    await sendEmail(
      admin.email,
      "Réinitialisation de votre mot de passe",
      htmlContent
    );

    res.status(200).json({ message: "Mot de passe réinitialisé et envoyé par email." });

  } catch (err) {
    console.error("Erreur resetPassword:", err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

