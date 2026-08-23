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

// Vérifier si les informations sont identiques
function verifierInfosIdentiques(user, data) {
  if (data.applicantType === "physique") {
    return (
      user.nom === data.nom &&
      user.prenom === data.prenom &&
      user.sexe === data.sexe
    );
  } else if (data.applicantType === "morale") {
    return user.nomEntreprise === data.nomEntreprise;
  }
  return false;
}

// Gérer l'utilisateur existant
async function gererUserExistant(user, data, transaction) {
  const infosIdentiques = verifierInfosIdentiques(user, data);

  if (!infosIdentiques) {
    const champDiff =
      data.applicantType === "physique"
        ? "nom, prénom ou sexe"
        : "nom de l'entreprise";

    throw new Error(
      `Cet email est déjà utilisé par une autre ${
        data.applicantType === "physique" ? "personne physique" : "entreprise"
      } avec des informations différentes (${champDiff}).`
    );
  }

  if (
    data.applicantType === "physique" &&
    infosIdentiques &&
    data.age !== user.age
  ) {
    user.age = data.age;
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

  return await User.create(
    {
      role: "CLIENT",
      applicantType: data.applicantType,
      nom: data.nom,
      prenom: data.prenom,
      age: data.age,
      sexe: data.sexe,
      nomEntreprise: data.nomEntreprise,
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
  const y1 = currentYear - 1;
  const y2 = currentYear - 2;
  const y3 = currentYear - 3;

  return await TestElegibilite.create(
    {
      client_id: user.id,
      secteurTravail: data.secteurTravail,
      branche: data.branche || null,
      region: data.region,
      statutJuridique: data.statutJuridique,
      anneeCreation: data.anneeCreation,
      chiffreAffaires: {
        [`chiffreAffaire${y3}`]:
          parseFloat(data[`chiffreAffaire${y3}`]) ||
          parseFloat(data.chiffreAffaire2022) ||
          undefined,
        [`chiffreAffaire${y2}`]:
          parseFloat(data[`chiffreAffaire${y2}`]) ||
          parseFloat(data.chiffreAffaire2023) ||
          undefined,
        [`chiffreAffaire${y1}`]:
          parseFloat(data[`chiffreAffaire${y1}`]) ||
          parseFloat(data.chiffreAffaire2024) ||
          undefined,
      },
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

// Générer le bloc nom pour l'email
function genererBlocNom(user) {
  if (user.applicantType === "morale") {
    return `<li><strong>Nom de l'entreprise :</strong> ${user.nomEntreprise || "—"}</li>`;
  } else {
    return `
      <li><strong>Nom :</strong> ${user.nom || "—"}</li>
      <li><strong>Prénom :</strong> ${user.prenom || "—"}</li>
    `;
  }
}

// Générer le texte des chiffres d'affaires
function genererChiffresAffairesTxt(created) {
  const currentYear = new Date().getFullYear();
  const y1 = currentYear - 1;
  const y2 = currentYear - 2;
  const y3 = currentYear - 3;

  const ca = created.chiffreAffaires || {};
  const display = [
    { year: y3, value: ca[`chiffreAffaire${y3}`] ?? ca.chiffreAffaire2022 },
    { year: y2, value: ca[`chiffreAffaire${y2}`] ?? ca.chiffreAffaire2023 },
    { year: y1, value: ca[`chiffreAffaire${y1}`] ?? ca.chiffreAffaire2024 },
  ];

  if (display.some((d) => d.value != null)) {
    return display.map((d) => `${d.year} : ${d.value ?? "—"} DH`).join("\n");
  } else {
    return "Non renseigné";
  }
}

// Générer l'email éligible
function genererEmailEligible(user, data, created) {
  const blocNom = genererBlocNom(user);
  const chiffresAffairesTxt = genererChiffresAffairesTxt(created);

  return `
  <div style="background:#f5f5f5;padding:40px 0;font-family:'Segoe UI',Arial,sans-serif;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;
                padding:40px;box-shadow:0 4px 20px rgba(0,0,0,0.06);
                color:#2d3748;line-height:1.7;font-size:15px;">
      
      <div style="text-align:center;margin-bottom:30px;">
        <h2 style="color:#2f855a;margin:0;font-size:26px;font-weight:600;">
          ✅ Résultat de votre test d'éligibilité
        </h2>
        <div style="width:60px;height:3px;background:#2f855a;margin:16px auto;border-radius:2px;"></div>
      </div>

      <p>Bonjour,</p>

      <p>Nous avons le plaisir de vous informer que vous êtes
         <strong style="color:#2f855a;background:#f0fff4;padding:3px 8px;border-radius:4px;">éligible</strong> 
         aux programmes de subvention proposés.</p>

      <h3 style="margin-top:28px;color:#2f855a;font-size:18px;font-weight:600;">Récapitulatif de vos données :</h3>
      <div style="background:#fafafa;border-radius:8px;padding:18px;margin:16px 0;border:1px solid #e5e7eb;">
        <ul style="padding-left:18px;margin:0;list-style-type:none;">
          ${blocNom}
          <li style="margin-bottom:6px;"><strong>Téléphone :</strong> ${
            data.telephone || user.telephones?.[0] || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Email :</strong> ${
            user.email || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Ville :</strong> ${
            created.region || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Statut Juridique :</strong> ${
            created.statutJuridique || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Secteur d'activité :</strong> ${
            created.secteurTravail || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Branche :</strong> ${
            created.branche || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Date de création :</strong> ${
            created.anneeCreation || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Chiffres d'affaires :</strong><br>${chiffresAffairesTxt.replace(
            /\n/g,
            "<br>"
          )}</li>
          <li><strong>Montant d'investissement :</strong> ${
            created.montantInvestissement || "—"
          }</li>
        </ul>
      </div>

      <p style="margin-top:18px;">Notre équipe prendra contact avec vous prochainement pour :</p>
      <ul style="padding-left:18px;margin:8px 0;">
        <li>vous présenter les programmes adaptés,</li>
        <li>vous accompagner dans les démarches,</li>
        <li>répondre à vos questions.</li>
      </ul>

      ${
        user.password_hash
          ? `
      <div style="background:#e6fffa;border:1px solid #38b2ac;border-radius:8px;padding:24px;margin:30px 0;text-align:center;">
        <h3 style="color:#2c7a7b;margin-top:0;font-size:18px;">Suivre votre dossier</h3>
        <p style="color:#285e61;margin-bottom:20px;">Ce nouveau test a bien été ajouté à votre compte. Vous pouvez suivre son avancement en vous connectant à votre espace client :</p>
        <a href="${process.env.FRONTEND_ORIGIN}/login" style="background:#319795;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;display:inline-block;">Accéder à mon espace</a>
      </div>
      `
          : `
      <div style="background:#e6fffa;border:1px solid #38b2ac;border-radius:8px;padding:24px;margin:30px 0;text-align:center;">
        <h3 style="color:#2c7a7b;margin-top:0;font-size:18px;">Créer votre Espace Client</h3>
        <p style="color:#285e61;margin-bottom:20px;">Afin de suivre l'avancement de votre dossier, veuillez finaliser la création de votre compte client en cliquant sur le bouton ci-dessous :</p>
        <a href="${process.env.FRONTEND_ORIGIN}/setup-password?token=${user.registrationToken}" style="background:#319795;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;display:inline-block;">Créer mon compte</a>
      </div>
      `
      }

      <p>En attendant, préparez les documents relatifs à votre projet/entreprise afin de faciliter la suite du processus.</p>

      <p>Nous restons à votre disposition pour tout complément d'information.</p>

      <p style="margin-top:24px;">Bien cordialement,</p>

      <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:24px;text-align:center;">
        <img src="${
          process.env.FRONTEND_ORIGIN
        }/tamkeen.png" alt="Tamkeen Center"
             width="120" style="display:block;margin:0 auto 14px;" />
        <p style="font-weight:600;font-size:16px;margin:0 0 4px;color:#2d3748;">L'équipe Tamkeen</p>
        <p style="font-size:13px;color:#6b7280;margin:0 0 12px;">Centre d'accompagnement & développement</p>
        
        <div style="margin-top:12px;">
          <a href="https://www.facebook.com/share/16W7DLrytf/?mibextid=wwXIfr" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
          <a href="https://www.linkedin.com/company/tamkeen-center/" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/3536/3536505.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
          <a href="https://www.instagram.com/tamkeen_center_consulting?igsh=NjllczJzNDRsdWRq" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
        </div>
      </div>

    </div>
  </div>
`;
}

// Générer l'email non éligible
function genererEmailNonEligible(user, data, created) {
  const blocNom = genererBlocNom(user);
  const chiffresAffairesTxt = genererChiffresAffairesTxt(created);

  return `
  <div style="background:#f5f5f5;padding:40px 0;font-family:'Segoe UI',Arial,sans-serif;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;
                padding:40px;box-shadow:0 4px 20px rgba(0,0,0,0.06);
                color:#2d3748;line-height:1.7;font-size:15px;">
      
      <div style="text-align:center;margin-bottom:30px;">
        <h2 style="color:#c53030;margin:0;font-size:26px;font-weight:600;">
          ❌ Résultat de votre test d'éligibilité
        </h2>
        <div style="width:60px;height:3px;background:#c53030;margin:16px auto;border-radius:2px;"></div>
      </div>

      <p>Bonjour,</p>

      <p>Suite à votre test d'éligibilité, nous vous informons que vous ne répondez pas actuellement
         aux critères requis pour accéder aux programmes de subvention proposés.</p>

      <h3 style="margin-top:28px;color:#c53030;font-size:18px;font-weight:600;">Récapitulatif de vos données :</h3>
      <div style="background:#fafafa;border-radius:8px;padding:18px;margin:16px 0;border:1px solid #e5e7eb;">
        <ul style="padding-left:18px;margin:0;list-style-type:none;">
          ${blocNom}
          <li style="margin-bottom:6px;"><strong>Téléphone :</strong> ${
            data.telephone || user.telephones?.[0] || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Email :</strong> ${
            user.email || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Ville :</strong> ${
            created.region || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Statut Juridique :</strong> ${
            created.statutJuridique || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Secteur d'activité :</strong> ${
            created.secteurTravail || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Branche :</strong> ${
            created.branche || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Date de création :</strong> ${
            created.anneeCreation || "—"
          }</li>
          <li style="margin-bottom:6px;"><strong>Chiffres d'affaires :</strong><br>${chiffresAffairesTxt.replace(
            /\n/g,
            "<br>"
          )}</li>
          <li><strong>Montant d'investissement :</strong> ${
            created.montantInvestissement || "—"
          }</li>
        </ul>
      </div>

      <p style="margin-top:18px;">Cependant, d'autres solutions et dispositifs d'accompagnement peuvent
         être adaptés à votre profil. Notre équipe reste à votre disposition pour vous orienter
         vers les alternatives les plus pertinentes.</p>

      <p>N'hésitez pas à nous contacter pour toute question ou besoin d'accompagnement.</p>

      <p style="margin-top:24px;">Bien cordialement,</p>

      <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:24px;text-align:center;">
        <img src="${
          process.env.FRONTEND_ORIGIN
        }/tamkeen.png" alt="Tamkeen Center"
             width="120" style="display:block;margin:0 auto 14px;" />
        <p style="font-weight:600;font-size:16px;margin:0 0 4px;color:#2d3748;">L'équipe Tamkeen</p>
        <p style="font-size:13px;color:#6b7280;margin:0 0 12px;">Centre d'accompagnement & développement</p>
        
        <div style="margin-top:12px;">
          <a href="https://www.facebook.com/share/16W7DLrytf/?mibextid=wwXIfr" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/733/733547.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
          <a href="https://www.linkedin.com/company/tamkeen-center/" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/3536/3536505.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
          <a href="https://www.instagram.com/tamkeen_center_consulting?igsh=NjllczJzNDRsdWRq" style="display:inline-block;margin:0 6px;" target="_blank">
            <img src="https://cdn-icons-png.flaticon.com/512/2111/2111463.png" width="26" style="border-radius:50%;background:#f3f4f6;padding:6px;"/>
          </a>
        </div>
      </div>

    </div>
  </div>
`;
}

// Envoyer l'email de résultat
async function envoyerEmailResultat(user, data, created, eligiblePrograms) {
  const emailSubject = "Résultat de votre test d'éligibilité";

  if (eligiblePrograms.length > 0) {
    const emailEligible = genererEmailEligible(user, data, created);
    await sendEmail(data.email, emailSubject, emailEligible);
  } else {
    const emailNonEligible = genererEmailNonEligible(user, data, created);
    await sendEmail(data.email, emailSubject, emailNonEligible);
  }
}

// Service principal enveloppé dans une Transaction Sequelize Atomique
async function verifierElegibilite(req, data) {
  const transaction = await sequelize.transaction();

  try {
    const emailNormalized = data.email ? data.email.toLowerCase().trim() : "";

    // 1. Recherche du User existant par email
    let user = await User.findOne({
      where: { email: emailNormalized },
      transaction,
    });

    if (user) {
      user = await gererUserExistant(user, data, transaction);
    } else {
      user = await creerNouveauUser(data, transaction);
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

    // 5. Initialisation du Dossier V2 si ÉLIGIBLE
    let createdDossier = null;
    if (eligibleProgramNamesAndLinks.length > 0) {
      createdDossier = await Dossier.create(
        {
          client_id: user.id,
          test_id: createdTest.id,
          plan_type: "PLAN_1",
          status: "AWAITING_INPUTS",
          current_step_progress: 1,
        },
        { transaction }
      );

      // Instanciation de la checklist par défaut (3 requirements)
      await DocumentRequirement.bulkCreate(
        [
          {
            dossier_id: createdDossier.id,
            label: "Modèle J & Statuts",
            is_required: true,
            status: "PENDING",
          },
          {
            dossier_id: createdDossier.id,
            label: "États de synthèse (3 dernières années)",
            is_required: true,
            status: "PENDING",
          },
          {
            dossier_id: createdDossier.id,
            label: "Devis d'investissement",
            is_required: true,
            status: "PENDING",
          },
        ],
        { transaction }
      );
    }

    // 6. Envoi de l'email de résultat (Fait partie de la transaction atomique)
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

    return {
      programs: eligibleProgramNamesAndLinks,
      testId: createdTest.id,
      dossierId: createdDossier ? createdDossier.id : null,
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
};