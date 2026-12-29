// controllers/adminController.js
const { Op } = require("sequelize");
const Admin = require("../models/Admin");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const {
  requestAdminPasswordReset,
  confirmAdminPasswordReset,
} = require("../services/passwordResetService");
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

  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : email;
  const admin = await Admin.findOne({ where: { email: normalizedEmail } });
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

// POST <adminPath>/forgot-password (Public — demande autonome)
exports.forgotPasswordAdmin = asyncHandler(async (req, res) => {
  const { email } = req.body || {};
  const result = await requestAdminPasswordReset(email);
  return res.status(200).json({ success: true, message: result.message });
});

// POST <adminPath>/reset-password (Public — validation du jeton + nouveau mot de passe)
exports.confirmResetPasswordAdmin = asyncHandler(async (req, res) => {
  const { token, password } = req.body || {};
  const result = await confirmAdminPasswordReset(token, password);

  const isProd = process.env.NODE_ENV === "production";
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? "lax" : "lax");
  res.clearCookie("adminToken", {
    httpOnly: true,
    secure: isProd,
    sameSite,
    partitioned: sameSite === "none",
  });

  return res.status(200).json({ success: true, message: result.message });
});

