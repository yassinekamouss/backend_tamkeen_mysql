const authController = require("./authController");
const User = require("../models/User");
const api = require("../utils/apiResponse");
const asyncHandler = require("../utils/asyncHandler");

const { NotFoundError } = require("../utils/customErrors");

exports.setupPassword = authController.setupPassword;
exports.login = authController.login;
exports.getMe = authController.getMe;
exports.logout = authController.logout;
exports.forgotPassword = authController.forgotPassword;
exports.resetPassword = authController.resetPassword;

/**
 * PUT /api/auth/me
 * Mise à jour du profil de l'utilisateur connecté.
 * L'email est exclu : il ne peut pas être modifié via cette route.
 */
exports.updateProfile = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  // Champs autorisés à la modification (email intentionnellement exclu)
  const { nom, prenom, nomEntreprise, sexe, age, telephones } = req.body;

  const user = await User.findByPk(userId);
  if (!user) {
    throw new NotFoundError("Utilisateur introuvable.");
  }

  if (nom !== undefined) user.nom = nom;
  if (prenom !== undefined) user.prenom = prenom;
  if (nomEntreprise !== undefined) user.nomEntreprise = nomEntreprise;
  if (sexe !== undefined) user.sexe = sexe;
  if (age !== undefined) user.age = age ? parseInt(age, 10) : null;

  // Téléphones : on accepte un tableau et on déduplique
  if (Array.isArray(telephones)) {
    user.telephones = [...new Set(telephones.filter(Boolean))];
  }

  await user.save();

  return api.ok(res, {
    message: "Profil mis à jour avec succès.",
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
  });
});
