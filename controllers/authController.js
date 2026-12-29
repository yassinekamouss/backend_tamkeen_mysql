const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const TestElegibilite = require("../models/TestElegibilite");
const Dossier = require("../models/Dossier");
const Document = require("../models/Document");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");
const {
  requestClientPasswordReset,
  confirmClientPasswordReset,
} = require("../services/passwordResetService");

const {
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
} = require("../utils/customErrors");

// Configuration centralisée des cookies conformément à la Directive 2 (CORS & Sécurité)
const isProdAuth = process.env.NODE_ENV === "production";
const authSameSite = process.env.COOKIE_SAMESITE || (isProdAuth ? "lax" : "lax");
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProdAuth,
  sameSite: authSameSite,
  partitioned: authSameSite === "none",
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 jours
};

// Poser les cookies selon le rôle (la table users ne contient que des CLIENT)
function setAuthCookies(res, token, role) {
  res.cookie("authToken", token, COOKIE_OPTIONS);
  if (role === "CLIENT") {
    res.cookie("clientToken", token, COOKIE_OPTIONS);
  }
}

// Effacer tous les cookies d'authentification
function clearAuthCookies(res) {
  res.clearCookie("authToken", COOKIE_OPTIONS);
  res.clearCookie("clientToken", COOKIE_OPTIONS);
  res.clearCookie("adminToken", COOKIE_OPTIONS);
}

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    throw new ValidationError("Email et mot de passe requis.");
  }

  const emailNormalized = email.toLowerCase().trim();
  const user = await User.findOne({ where: { email: emailNormalized } });

  if (!user || !user.password_hash) {
    throw new UnauthorizedError("Identifiants incorrects ou compte non initialisé.");
  }

  if (!user.isActive) {
    throw new ForbiddenError("Ce compte a été désactivé.");
  }

  const isMatch = await bcrypt.compare(password, user.password_hash);
  if (!isMatch) {
    throw new UnauthorizedError("Identifiants incorrects.");
  }

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured on the server.");
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  setAuthCookies(res, token, user.role);

  const tests = await TestElegibilite.findAll({
    where: { client_id: user.id },
    order: [["createdAt", "DESC"]],
  });

  const dossiers = await Dossier.findAll({
    where: { client_id: user.id },
    include: [{ model: Document, as: "documents" }],
    order: [["createdAt", "DESC"]],
  });

  return api.ok(res, {
    message: "Connexion réussie.",
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    },
    client: {
      id: user.id,
      email: user.email,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    },
    tests,
    dossiers,
  });
});

exports.setupPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;

  if (!token || !password) {
    throw new ValidationError("Token et mot de passe requis.");
  }

  const user = await User.findOne({ where: { registrationToken: token } });

  if (!user) {
    throw new ValidationError("Lien d'invitation invalide ou expiré.");
  }

  const salt = await bcrypt.genSalt(10);
  user.password_hash = await bcrypt.hash(password, salt);
  user.registrationToken = null; // Invalidation du token après utilisation
  await user.save();

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured on the server.");
  }

  const authToken = jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  setAuthCookies(res, authToken, user.role);

  const tests = await TestElegibilite.findAll({
    where: { client_id: user.id },
    order: [["createdAt", "DESC"]],
  });

  const dossiers = await Dossier.findAll({
    where: { client_id: user.id },
    include: [{ model: Document, as: "documents" }],
    order: [["createdAt", "DESC"]],
  });

  return api.ok(res, {
    message: "Mot de passe configuré avec succès. Votre espace est prêt.",
    token: authToken,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    },
    client: {
      id: user.id,
      email: user.email,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    },
    tests,
    dossiers,
  });
});

exports.getMe = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const user = await User.findByPk(userId, {
    attributes: {
      exclude: [
        "password_hash",
        "registrationToken",
        "reset_password_token_hash",
        "reset_password_expires_at",
      ],
    },
  });

  if (!user) {
    throw new NotFoundError("Utilisateur introuvable.");
  }

  const tests = await TestElegibilite.findAll({
    where: { client_id: userId },
    order: [["createdAt", "DESC"]],
  });

  const dossiers = await Dossier.findAll({
    where: { client_id: userId },
    include: [{ model: Document, as: "documents" }],
    order: [["createdAt", "DESC"]],
  });

  return api.ok(res, {
    user,
    client: {
      id: user.id,
      email: user.email,
      nom: user.nom,
      prenom: user.prenom,
      nomEntreprise: user.nomEntreprise,
      applicantType: user.applicantType,
      telephones: user.telephones,
      age: user.age,
      sexe: user.sexe,
    },
    tests,
    dossiers,
  });
});

exports.logout = asyncHandler(async (req, res) => {
  clearAuthCookies(res);
  return api.ok(res, { message: "Déconnexion réussie." });
});

exports.forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body || {};
  const result = await requestClientPasswordReset(email);
  return api.ok(res, { message: result.message });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body || {};
  const result = await confirmClientPasswordReset(token, password);
  clearAuthCookies(res);
  return api.ok(res, { message: result.message });
});
