// controllers/adminController.js
const { Op } = require("sequelize");
const Admin = require("../models/Admin");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const sendEmail = require("../utils/email");
const asyncHandler = require("../utils/asyncHandler");
const {
  ValidationError,
  UnauthorizedError,
  NotFoundError,
  ConflictError,
} = require("../utils/customErrors");

// POST /api/admin/register
exports.registerAdmin = asyncHandler(async (req, res) => {
  const { email, password, username, role } = req.body;

  if (!email || !password) {
    throw new ValidationError("L'email et le mot de passe sont obligatoires.");
  }

  // Vérifier si l'admin existe déjà
  const exists = await Admin.findOne({ where: { email } });
  if (exists) {
    throw new ConflictError("Un compte administrateur avec cet email existe déjà.");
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

  return res.status(201).json({
    success: true,
    message: "Admin créé avec succès.",
    admin: {
      _id: newAdmin.id,
      email: newAdmin.email,
      username: newAdmin.username,
      role: newAdmin.role,
    },
  });
});

// PUT /api/admin/:id
exports.updateAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { email, username, role } = req.body;

  const admin = await Admin.findByPk(id);
  if (!admin) {
    throw new NotFoundError("Admin non trouvé.");
  }

  if (email && email !== admin.email) {
    const duplicate = await Admin.findOne({ where: { email, id: { [Op.ne]: id } } });
    if (duplicate) {
      throw new ConflictError("Cet email est déjà attribué à un autre administrateur.");
    }
    admin.email = email;
  }

  if (username) admin.username = username;
  if (role) admin.role = role;

  await admin.save();

  return res.status(200).json({
    success: true,
    message: "Admin modifié avec succès.",
    admin: {
      _id: admin.id,
      email: admin.email,
      username: admin.username,
      role: admin.role,
    },
  });
});

// POST /api/admin/login
exports.loginAdmin = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new ValidationError("Email et mot de passe requis.");
  }

  const admin = await Admin.findOne({ where: { email } });
  if (!admin) {
    throw new UnauthorizedError("Email ou mot de passe incorrect.");
  }

  const isMatch = await bcrypt.compare(password, admin.password);
  if (!isMatch) {
    throw new UnauthorizedError("Email ou mot de passe incorrect.");
  }

  const token = jwt.sign(
    { id: admin.id, role: admin.role, isAdminTable: true },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );

  const isProd = process.env.NODE_ENV === "production";
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? "lax" : "lax");
  res.cookie("adminToken", token, {
    httpOnly: true,
    secure: isProd,
    sameSite: sameSite,
    partitioned: sameSite === "none",
    maxAge: 24 * 60 * 60 * 1000,
  });

  return res.status(200).json({
    success: true,
    message: "Connexion réussie.",
    admin: {
      _id: admin.id,
      email: admin.email,
      username: admin.username,
      role: admin.role,
    },
  });
});

// GET /api/admin/
exports.getAllAdmins = asyncHandler(async (req, res) => {
  const admins = await Admin.findAll({
    attributes: ["id", "email", "username", "role"],
  });

  const formattedAdmins = admins.map((admin) => ({
    _id: admin.id,
    email: admin.email,
    username: admin.username,
    role: admin.role,
  }));

  return res.status(200).json(formattedAdmins);
});

// GET /api/admin/others
exports.getOtherAdmins = asyncHandler(async (req, res) => {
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

  return res.status(200).json(formattedAdmins);
});

// DELETE /api/admin/:id
exports.deleteAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const admin = await Admin.findByPk(id);
  if (!admin) {
    throw new NotFoundError("Admin non trouvé.");
  }

  await Admin.destroy({ where: { id } });

  return res.status(200).json({ success: true, message: "Admin supprimé avec succès." });
});

// POST /api/admin/logout
exports.logoutAdmin = (req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? "lax" : "lax");

  res.clearCookie("adminToken", {
    httpOnly: true,
    secure: isProd,
    sameSite: sameSite,
    partitioned: sameSite === "none",
  });

  return res.status(200).json({ success: true, message: "Déconnecté avec succès." });
};

// GET /api/admin/me
exports.getAdminProfile = asyncHandler(async (req, res) => {
  const admin = await Admin.findByPk(req.admin.id, {
    attributes: ["id", "username", "email", "role"],
  });

  if (!admin) {
    throw new NotFoundError("Admin non trouvé.");
  }

  return res.json({ admin: { ...admin.toJSON(), _id: admin.id, id: undefined } });
});

// POST /api/admin/:id/reset-password
exports.resetPassword = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const admin = await Admin.findByPk(id);
  if (!admin) {
    throw new NotFoundError("Admin non trouvé.");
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

  return res.status(200).json({ success: true, message: "Mot de passe réinitialisé et envoyé par email." });
});

