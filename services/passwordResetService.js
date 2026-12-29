const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { Op } = require("sequelize");

const User = require("../models/User");
const Admin = require("../models/Admin");
const sendEmail = require("../utils/email");
const {
  getPrimaryFrontendUrl,
  getAdminFrontendPrefix,
  genererEmailResetPassword,
} = require("../utils/emailTemplates");
const { ValidationError } = require("../utils/customErrors");

const RESET_TOKEN_TTL_MINUTES = 60;
const RESET_TOKEN_TTL_MS = RESET_TOKEN_TTL_MINUTES * 60 * 1000;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const GENERIC_FORGOT_MESSAGE =
  "Si un compte correspond à cette adresse e-mail, un lien de réinitialisation vous a été envoyé.";
const INVALID_OR_EXPIRED_TOKEN_MESSAGE =
  "Ce lien de réinitialisation est invalide ou a expiré. Veuillez effectuer une nouvelle demande.";
const RESET_SUCCESS_MESSAGE =
  "Votre mot de passe a été réinitialisé avec succès. Vous pouvez maintenant vous connecter.";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeAndValidateEmail(email) {
  if (typeof email !== "string") {
    throw new ValidationError("Veuillez saisir une adresse e-mail valide.");
  }
  const normalized = email.trim().toLowerCase();
  if (!normalized || normalized.length > 255 || !EMAIL_REGEX.test(normalized)) {
    throw new ValidationError("Veuillez saisir une adresse e-mail valide.");
  }
  return normalized;
}

function validateRawResetToken(rawToken) {
  if (typeof rawToken !== "string") {
    throw new ValidationError(INVALID_OR_EXPIRED_TOKEN_MESSAGE);
  }
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 256 || !/^[a-f0-9]+$/i.test(trimmed)) {
    throw new ValidationError(INVALID_OR_EXPIRED_TOKEN_MESSAGE);
  }
  return trimmed;
}

function validateNewPassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(
      `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(
      `Le mot de passe ne doit pas dépasser ${MAX_PASSWORD_LENGTH} caractères.`
    );
  }
  return password;
}

function hashResetToken(rawToken) {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function generateResetToken(now = Date.now()) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(now + RESET_TOKEN_TTL_MS);
  return { rawToken, tokenHash, expiresAt };
}

async function issuePasswordReset({
  model,
  email,
  buildResetUrl,
  getDisplayName,
  isAdmin,
  checkActive,
  sendEmailFn = sendEmail,
}) {
  const normalizedEmail = normalizeAndValidateEmail(email);
  const account = await model.findOne({ where: { email: normalizedEmail } });

  // Réponse volontairement identique pour éviter l'énumération des comptes
  if (!account || (checkActive && account.isActive === false)) {
    return { message: GENERIC_FORGOT_MESSAGE, dispatched: false };
  }

  const { rawToken, tokenHash, expiresAt } = generateResetToken();

  account.reset_password_token_hash = tokenHash;
  account.reset_password_expires_at = expiresAt;
  await account.save();

  const resetUrl = buildResetUrl(rawToken);
  const html = genererEmailResetPassword({
    displayName: getDisplayName(account),
    resetUrl,
    expirationMinutes: RESET_TOKEN_TTL_MINUTES,
    isAdmin,
  });

  const subject = isAdmin
    ? "Réinitialisation de votre mot de passe — Administration Tamkeen"
    : "Réinitialisation de votre mot de passe — Tamkeen Center";

  const emailResult = await sendEmailFn(account.email, subject, html);

  if (process.env.NODE_ENV !== "production" && emailResult && emailResult.simulated) {
    console.info(
      `[DEV RESET LINK] (${isAdmin ? "ADMIN" : "CLIENT"}) ${account.email} -> ${resetUrl}`
    );
  }

  return { message: GENERIC_FORGOT_MESSAGE, dispatched: true };
}

async function applyPasswordReset({
  model,
  rawToken,
  newPassword,
  passwordField,
  checkActive,
  clearRegistrationToken,
}) {
  const token = validateRawResetToken(rawToken);
  const validPassword = validateNewPassword(newPassword);
  const tokenHash = hashResetToken(token);

  const where = {
    reset_password_token_hash: tokenHash,
    reset_password_expires_at: { [Op.gt]: new Date() },
  };
  if (checkActive) {
    where.isActive = true;
  }

  const account = await model.findOne({ where });
  if (!account) {
    throw new ValidationError(INVALID_OR_EXPIRED_TOKEN_MESSAGE);
  }

  const salt = await bcrypt.genSalt(10);
  account[passwordField] = await bcrypt.hash(validPassword, salt);
  account.reset_password_token_hash = null;
  account.reset_password_expires_at = null;
  if (clearRegistrationToken) {
    account.registrationToken = null;
  }

  await account.save();

  return { message: RESET_SUCCESS_MESSAGE };
}

function getClientDisplayName(user) {
  if (user.applicantType === "morale" && user.nomEntreprise) {
    return user.nomEntreprise;
  }
  return [user.prenom, user.nom].filter(Boolean).join(" ").trim();
}

async function requestClientPasswordReset(email, deps = {}) {
  const userModel = deps.User || User;
  const sendEmailFn = deps.sendEmail || sendEmail;
  const frontendUrl = getPrimaryFrontendUrl();

  return issuePasswordReset({
    model: userModel,
    email,
    buildResetUrl: (rawToken) => `${frontendUrl}/reset-password?token=${rawToken}`,
    getDisplayName: getClientDisplayName,
    isAdmin: false,
    checkActive: true,
    sendEmailFn,
  });
}

async function confirmClientPasswordReset(rawToken, newPassword, deps = {}) {
  const userModel = deps.User || User;

  return applyPasswordReset({
    model: userModel,
    rawToken,
    newPassword,
    passwordField: "password_hash",
    checkActive: true,
    clearRegistrationToken: true,
  });
}

async function requestAdminPasswordReset(email, deps = {}) {
  const adminModel = deps.Admin || Admin;
  const sendEmailFn = deps.sendEmail || sendEmail;
  const frontendUrl = getPrimaryFrontendUrl();
  const adminPrefix = getAdminFrontendPrefix();

  return issuePasswordReset({
    model: adminModel,
    email,
    buildResetUrl: (rawToken) =>
      `${frontendUrl}${adminPrefix}/reset-password?token=${rawToken}`,
    getDisplayName: (admin) => admin.username || "",
    isAdmin: true,
    checkActive: false,
    sendEmailFn,
  });
}

async function confirmAdminPasswordReset(rawToken, newPassword, deps = {}) {
  const adminModel = deps.Admin || Admin;

  return applyPasswordReset({
    model: adminModel,
    rawToken,
    newPassword,
    passwordField: "password",
    checkActive: false,
    clearRegistrationToken: false,
  });
}

module.exports = {
  RESET_TOKEN_TTL_MINUTES,
  RESET_TOKEN_TTL_MS,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  GENERIC_FORGOT_MESSAGE,
  INVALID_OR_EXPIRED_TOKEN_MESSAGE,
  RESET_SUCCESS_MESSAGE,
  normalizeAndValidateEmail,
  validateRawResetToken,
  validateNewPassword,
  hashResetToken,
  generateResetToken,
  requestClientPasswordReset,
  confirmClientPasswordReset,
  requestAdminPasswordReset,
  confirmAdminPasswordReset,
};
