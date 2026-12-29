const { sequelize } = require("../config/db");
const User = require("../models/User");
const Dossier = require("../models/Dossier");
const DocumentRequirement = require("../models/DocumentRequirement");
const TestElegibilite = require("../models/TestElegibilite");
const Program = require("../models/Program");
const getPrograms = require("../utils/eligibilityHelpers");
const sendEmail = require("../utils/email");
const { logActivity } = require("../utils/activity");
const crypto = require("crypto");
const { genererEmailEligible, genererEmailNonEligible } = require("../utils/emailTemplates");
const jwt = require("jsonwebtoken");
const { extractCreationYear } = require("../utils/tpmeReferentiel");

// 🧩 Fonction robuste pour parser les téléphones
function parseTelephones(telephones) {
  if (!telephones) return [];
  try {
    let parsed = telephones;
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// Normalisation de comparaison d'identité (insensible à la casse et aux espaces multiples)
function normalizeIdentityText(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// Vérifier si les informations sont identiques
function verifierInfosIdentiques(user, data) {
  if (user.applicantType && user.applicantType !== data.applicantType) {
    return false;
  }

  if (data.applicantType === "physique") {
    return (
      normalizeIdentityText(user.nom) === normalizeIdentityText(data.nom) &&
      normalizeIdentityText(user.prenom) === normalizeIdentityText(data.prenom) &&
      normalizeIdentityText(user.sexe) === normalizeIdentityText(data.sexe)
    );
  } else if (data.applicantType === "morale") {
    return (
      normalizeIdentityText(user.nomEntreprise) ===
      normalizeIdentityText(data.nomEntreprise)
    );
  }
  return false;
}

// Gérer l'utilisateur existant
async function gererUserExistant(user, data, transaction) {
  if (user.applicantType && user.applicantType !== data.applicantType) {
    const existingLabel =
      user.applicantType === "physique"
        ? "une personne physique"
        : "une entreprise (personne morale)";
    throw new Error(
      `Cet email est déjà utilisé par ${existingLabel}. Par sécurité, une adresse e-mail est réservée à un seul profil client.`
    );
  }

  const infosIdentiques = verifierInfosIdentiques(user, data);

  if (!infosIdentiques) {
    const champDiff =
      data.applicantType === "physique"
        ? "nom, prénom ou sexe"
        : "nom de l'entreprise";

    throw new Error(
      `Cet email est déjà utilisé par une autre ${
        data.applicantType === "physique" ? "personne physique" : "entreprise"
      } avec des informations différentes (${champDiff}). Par sécurité, une adresse e-mail est réservée à un seul client.`
    );
  }

  const parsedAge =
    data.age !== undefined && data.age !== null && data.age !== ""
      ? parseInt(data.age, 10)
      : null;

  if (
    data.applicantType === "physique" &&
    infosIdentiques &&
    parsedAge !== null &&
    !isNaN(parsedAge) &&
    parsedAge !== user.age
  ) {
    user.age = data.age ? parseInt(data.age, 10) : null;
    await user.save({ transaction });
  }

  let currentPhones = parseTelephones(user.telephones);

  if (data.telephone && !currentPhones.includes(data.telephone)) {
    currentPhones.push(data.telephone);
    user.telephones = currentPhones;
    await user.save({ transaction });
  }

  return user;
}

// Créer un nouvel utilisateur avec le rôle CLIENT
async function creerNouveauUser(data, transaction) {
  const telephones = data.telephone ? [data.telephone] : [];
  const parsedAge =
    data.age !== undefined && data.age !== null && data.age !== ""
      ? parseInt(data.age, 10)
      : null;

  return await User.create(
    {
      role: "CLIENT",
      applicantType: data.applicantType,
      nom: typeof data.nom === "string" ? data.nom.trim() : data.nom,
      prenom: typeof data.prenom === "string" ? data.prenom.trim() : data.prenom,
      age: parsedAge !== null && !isNaN(parsedAge) ? parsedAge : null,
      sexe: data.sexe,
      nomEntreprise:
        typeof data.nomEntreprise === "string"
          ? data.nomEntreprise.trim()
          : data.nomEntreprise,
      email: data.email ? data.email.toLowerCase().trim() : "",
      telephones: telephones,
      isActive: true,
    },
    { transaction }
  );
}

// Créer le test d'éligibilité (lié au client_id)
async function creerTestElegibilite(user, data, eligiblePrograms, transaction) {
  const currentYear = new Date().getFullYear();

  // Rassembler uniquement les chiffres d'affaires cohérents avec l'année de création
  const { creationYear } = extractCreationYear(null, data.anneeCreation, currentYear);
  const chiffreAffaires = {};
  Object.keys(data).forEach((k) => {
    const match = k.match(/^chiffreAffaire(\d{4})$/);
    if (match && data[k] !== undefined && data[k] !== "") {
      const yr = parseInt(match[1], 10);
      if (creationYear !== null && yr < creationYear) {
        return;
      }
      const parsed = parseFloat(String(data[k]).replace(/\s+/g, ""));
      if (!isNaN(parsed) && parsed >= 0) {
        chiffreAffaires[k] = parsed;
      }
    }
  });

  // Si aucun CA n'est renseigné pour une entreprise récente, on enregistre 0
  const isDemarrage =
    !data.anneeCreation ||
    data.anneeCreation === "annee-en-cours" ||
    data.anneeCreation === "en-cours-creation" ||
    data.anneeCreation === String(currentYear) ||
    data.anneeCreation === String(currentYear - 1);

  if (Object.keys(chiffreAffaires).length === 0 && isDemarrage) {
    chiffreAffaires[`chiffreAffaire${currentYear}`] = 0;
  }

  return await TestElegibilite.create(
    {
      client_id: user.id,
      secteurTravail: data.secteurTravail,
      branche: data.branche || null,
      region: data.region,
      statutJuridique: data.statutJuridique,
      anneeCreation: data.anneeCreation,
      chiffreAffaires,
      montantInvestissement: data.montantInvestissement,
      numberOfEmployees: data.numberOfEmployees || null,
      programmesEligibles: eligiblePrograms.map((p) => p.name.fr),
    },
    { transaction }
  );
}

// Émettre l'événement Socket.IO
function emettreEvenementSocket(req, created, user, eligiblePrograms) {
  try {
    const io = req.app.get("io");
    if (io) {
      io.to("admins").emit("form:submitted", {
        id: String(created.id),
        createdAt: created.createdAt,
        applicant: {
          id: String(user.id),
          type: user.applicantType,
          name:
            user.applicantType === "morale"
              ? user.nomEntreprise
              : `${user.nom || ""} ${user.prenom || ""}`.trim(),
          email: user.email,
        },
        formType: "eligibility",
        region: created.region,
        eligible: eligiblePrograms.length > 0,
        summary: eligiblePrograms.length
          ? `${eligiblePrograms.length} programme(s) éligible(s)`
          : "Aucun programme éligible",
      });
    }
  } catch (e) {
    console.warn("Socket emit failed:", e?.message || e);
  }
}

// Logger l'activité
async function loggerActivite(req, created, user, eligiblePrograms) {
  try {
    const applicantName =
      user.applicantType === "morale"
        ? user.nomEntreprise
        : `${user.nom || ""} ${user.prenom || ""}`.trim();
    await logActivity(req, {
      type: "test_submitted",
      title: "Nouveau test d'éligibilité",
      message: `${applicantName || "Utilisateur"} • ${created.region} • ${
        eligiblePrograms.length
          ? `${eligiblePrograms.length} programme(s) éligible(s)`
          : "Aucun programme éligible"
      }`,
      entity: { kind: "test", id: String(created.id) },
      meta: {
        region: created.region,
        eligible: eligiblePrograms.length > 0,
        applicant: {
          id: String(user.id),
          type: user.applicantType,
          name: applicantName,
          email: user.email,
        },
      },
      actor: null,
    });
  } catch (e) {
    console.warn("Activity log failed (test_submitted):", e?.message || e);
  }
}



// Envoyer l'email de résultat — uniquement si l'utilisateur est éligible
async function envoyerEmailResultat(user, data, created, eligiblePrograms) {
  // On n'envoie un email que si l'utilisateur est éligible à au moins un programme.
  // Aucun email n'est envoyé pour les profils non éligibles.
  if (eligiblePrograms.length > 0) {
    const emailSubject = "Résultat de votre test d'éligibilité";
    const emailEligible = genererEmailEligible(user, data, created);
    await sendEmail(data.email, emailSubject, emailEligible);
  }
}

// Service principal enveloppé dans une Transaction Sequelize Atomique
// options.authenticatedUser : User Sequelize — si fourni, on bypass le blocage
// "ACCOUNT_EXISTS" car l'utilisateur est déjà authentifié et veut un nouveau test.
async function verifierElegibilite(req, data, options = {}) {
  const transaction = await sequelize.transaction();

  try {
    const emailNormalized = data.email ? data.email.toLowerCase().trim() : "";

    // 1. Recherche ou utilisation du User
    let user;

    if (options.authenticatedUser) {
      // Chemin authentifié : l'utilisateur est connecté, on utilise son compte directement.
      // Aucune création ni vérification de doublon nécessaire.
      user = options.authenticatedUser;
    } else {
      // Chemin public : vérification de l'email dans la base
      user = await User.findOne({
        where: { email: emailNormalized },
        transaction,
      });

      if (user) {
        // Bloquer les utilisateurs ayant déjà un compte actif (mot de passe défini).
        // Ils doivent effectuer leurs tests depuis leur espace personnel.
        if (user.password_hash) {
          const err = new Error("ACCOUNT_EXISTS");
          err.code = "ACCOUNT_EXISTS";
          throw err;
        }
        user = await gererUserExistant(user, data, transaction);
      } else {
        user = await creerNouveauUser(data, transaction);
      }
    }

    // 2. Évaluation des programmes éligibles
    const activePrograms = await Program.findAll({
      where: { isActive: true },
      transaction,
    });
    const eligibleProgramNamesAndLinks = getPrograms(activePrograms, data);

    // 3. Attribuer un registrationToken si le client est éligible et n'a pas encore de mot de passe
    if (eligibleProgramNamesAndLinks.length > 0 && !user.password_hash) {
      if (!user.registrationToken) {
        user.registrationToken = crypto.randomBytes(32).toString("hex");
        await user.save({ transaction });
      }
    }

    // 4. Enregistrement du TestElegibilite avec client_id
    const createdTest = await creerTestElegibilite(
      user,
      data,
      eligibleProgramNamesAndLinks,
      transaction
    );

    // 5. Initialisation du Dossier V2 si ÉLIGIBLE (uniquement pour les NOUVEAUX utilisateurs)
    let createdDossier = null;
    if (eligibleProgramNamesAndLinks.length > 0 && !options.authenticatedUser) {
      createdDossier = await Dossier.create(
        {
          client_id: user.id,
          test_id: createdTest.id,
          plan_type: "PLAN_1",
          status: "PLAN_SELECTION",
          current_step_progress: 1,
        },
        { transaction }
      );

      // Instanciation de la checklist par défaut (3 requirements obligatoires)
      await DocumentRequirement.bulkCreate(
        [
          {
            dossier_id: createdDossier.id,
            label: "Attestation de Régularité Fiscale",
            is_required: true,
            status: "PENDING",
          },
          {
            dossier_id: createdDossier.id,
            label: "Registre de Commerce (RC)",
            is_required: true,
            status: "PENDING",
          },
          {
            dossier_id: createdDossier.id,
            label: "Attestation d'Affiliation CNSS",
            is_required: true,
            status: "PENDING",
          },
        ],
        { transaction }
      );
    }

    // 6. Envoi de l'email de résultat — uniquement si éligible
    await envoyerEmailResultat(
      user,
      data,
      createdTest,
      eligibleProgramNamesAndLinks
    );

    // Valider définitivement toutes les modifications DB
    await transaction.commit();

    // Effets de bord asynchrones post-commit
    emettreEvenementSocket(req, createdTest, user, eligibleProgramNamesAndLinks);
    await loggerActivite(req, createdTest, user, eligibleProgramNamesAndLinks);

    let testToken = null;
    if (process.env.JWT_SECRET) {
      testToken = jwt.sign(
        { testId: createdTest.id, type: "test_access" },
        process.env.JWT_SECRET,
        { expiresIn: "2h" }
      );
    }

    return {
      programs: eligibleProgramNamesAndLinks,
      testId: createdTest.id,
      dossierId: createdDossier ? createdDossier.id : null,
      testToken,
    };
  } catch (error) {
    await transaction.rollback();
    console.error(
      "❌ Erreur lors du test d'éligibilité, rollback effectué :",
      error.message
    );
    throw error;
  }
}

module.exports = {
  verifierElegibilite,
  parseTelephones,
  normalizeIdentityText,
  verifierInfosIdentiques,
  gererUserExistant,
};