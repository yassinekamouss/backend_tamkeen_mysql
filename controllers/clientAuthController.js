const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Personne = require("../models/Personne");
const TestElegibilite = require("../models/TestElegibilite");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");

exports.setupPassword = asyncHandler(async (req, res) => {
  const { token, password } = req.body;

  if (!token || !password) {
    return api.error(res, "Token et mot de passe requis.", 400);
  }

  const personne = await Personne.findOne({ where: { registrationToken: token } });

  if (!personne) {
    return api.error(res, "Lien d'invitation invalide ou expiré.", 400);
  }

  const salt = await bcrypt.genSalt(10);
  personne.password = await bcrypt.hash(password, salt);
  personne.registrationToken = null; // Consume the token
  await personne.save();

  // Generate JWT
  const clientToken = jwt.sign(
    { id: personne.id, email: personne.email },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.cookie("clientToken", clientToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  const tests = await TestElegibilite.findAll({
    where: { personneId: personne.id },
    order: [["createdAt", "DESC"]]
  });

  return api.ok(res, {
    message: "Mot de passe configuré avec succès.",
    clientToken,
    client: {
      id: personne.id,
      email: personne.email,
      nom: personne.nom,
      prenom: personne.prenom,
      nomEntreprise: personne.nomEntreprise,
      etat: personne.etat,
      applicantType: personne.applicantType,
      telephones: personne.telephones,
      age: personne.age,
      sexe: personne.sexe
    },
    tests
  });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return api.error(res, "Email et mot de passe requis.", 400);
  }

  const personne = await Personne.findOne({ where: { email } });

  if (!personne || !personne.password) {
    return api.error(res, "Identifiants incorrects ou compte non créé.", 401);
  }

  const isMatch = await bcrypt.compare(password, personne.password);

  if (!isMatch) {
    return api.error(res, "Identifiants incorrects.", 401);
  }

  const clientToken = jwt.sign(
    { id: personne.id, email: personne.email },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.cookie("clientToken", clientToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  const tests = await TestElegibilite.findAll({
    where: { personneId: personne.id },
    order: [["createdAt", "DESC"]]
  });

  return api.ok(res, {
    message: "Connexion réussie.",
    clientToken,
    client: {
      id: personne.id,
      email: personne.email,
      nom: personne.nom,
      prenom: personne.prenom,
      nomEntreprise: personne.nomEntreprise,
      etat: personne.etat,
      applicantType: personne.applicantType,
      telephones: personne.telephones,
      age: personne.age,
      sexe: personne.sexe
    },
    tests
  });
});

exports.getMe = asyncHandler(async (req, res) => {
  const clientId = req.client.id;

  const personne = await Personne.findByPk(clientId);

  if (!personne) {
    return api.error(res, "Compte introuvable.", 404);
  }

  const tests = await TestElegibilite.findAll({
    where: { personneId: clientId },
    order: [["createdAt", "DESC"]]
  });

  return api.ok(res, {
    client: {
      id: personne.id,
      email: personne.email,
      nom: personne.nom,
      prenom: personne.prenom,
      nomEntreprise: personne.nomEntreprise,
      etat: personne.etat,
      telephones: personne.telephones,
      applicantType: personne.applicantType,
      age: personne.age,
      sexe: personne.sexe
    },
    tests
  });
});

exports.logout = asyncHandler(async (req, res) => {
  res.clearCookie("clientToken");
  return api.ok(res, { message: "Déconnexion réussie." });
});
