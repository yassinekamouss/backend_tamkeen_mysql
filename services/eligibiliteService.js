const Personne = require("../models/Personne");
const TestElegibilite = require("../models/TestElegibilite");
const Program = require("../models/Program");
const getPrograms = require("../utils/eligibilityHelpers");
const sendEmail = require("../utils/email");
const { logActivity } = require("../utils/activity");

// 🧩 Fonction robuste pour parser les téléphones
function parseTelephones(telephones) {
  if (!telephones) return [];
  try {
    let parsed = telephones;

    // Si c'est une chaîne JSON → on parse
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }

    // Retourne toujours un tableau
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// Vérifier si les informations sont identiques
function verifierInfosIdentiques(personne, data) {
  if (data.applicantType === "physique") {
    return (
      personne.nom === data.nom &&
      personne.prenom === data.prenom &&
      personne.sexe === data.sexe
    );
  } else if (data.applicantType === "morale") {
    return personne.nomEntreprise === data.nomEntreprise;
  }
  return false;
}

// Gérer la personne existante
async function gererPersonneExistante(personne, data) {
  const infosIdentiques = verifierInfosIdentiques(personne, data);

  if (!infosIdentiques) {
    const champDiff =
      data.applicantType === "physique"
        ? "nom, prénom ou sexe"
        : "nom de l'entreprise";

    throw new Error(
      `Cet email est déjà utilisé par une autre ${data.applicantType === "physique" ? "personne physique" : "entreprise"
      } avec des informations différentes (${champDiff}).`
    );
  }

  // 🧠 Si les infos sont identiques mais l'âge a changé → on met à jour
  if (
    data.applicantType === "physique" &&
    infosIdentiques &&
    data.age !== personne.age
  ) {
    personne.age = data.age;
    await personne.save();
  }

  // --- Gestion du numéro de téléphone ---
  let currentPhones = parseTelephones(personne.telephones);

  if (data.telephone && !currentPhones.includes(data.telephone)) {
    currentPhones.push(data.telephone);

    // ✅ On enregistre directement sous forme de tableau (pas de double JSON)
    personne.telephones = currentPhones;

    const allowedEtats = ["En traitement", "En attente", "Terminé"];
    if (!allowedEtats.includes(personne.etat)) {
      personne.etat = "En attente";
    }

    await personne.save();
  }

  return personne;
}

// Créer une nouvelle personne
async function creerNouvellePersonne(data) {
  const telephones = data.telephone ? [data.telephone] : [];

  return await Personne.create({
    applicantType: data.applicantType,
    nom: data.nom,
    prenom: data.prenom,
    age: data.age,
    sexe: data.sexe,
    nomEntreprise: data.nomEntreprise,
    email: data.email,
    telephones: telephones,
    etat: "En attente",
  });
}

// Créer le test d'éligibilité
async function creerTestElegibilite(personne, data, eligiblePrograms) {
  const currentYear = new Date().getFullYear();
  const y1 = currentYear - 1;
  const y2 = currentYear - 2;
  const y3 = currentYear - 3;

  return await TestElegibilite.create({
    personneId: personne.id,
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
  });
}

// Émettre l'événement Socket.IO
function emettreEvenementSocket(req, created, personne, eligiblePrograms) {
  try {
    const io = req.app.get("io");
    if (io) {
      io.to("admins").emit("form:submitted", {
        id: String(created.id),
        createdAt: created.createdAt,
        applicant: {
          id: String(personne.id),
          type: personne.applicantType,
          name:
            personne.applicantType === "morale"
              ? personne.nomEntreprise
              : `${personne.nom || ""} ${personne.prenom || ""}`.trim(),
          email: personne.email,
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
async function loggerActivite(req, created, personne, eligiblePrograms) {
  try {
    const applicantName =
      personne.applicantType === "morale"
        ? personne.nomEntreprise
        : `${personne.nom || ""} ${personne.prenom || ""}`.trim();
    await logActivity(req, {
      type: "test_submitted",
      title: "Nouveau test d'éligibilité",
      message: `${applicantName || "Utilisateur"} • ${created.region} • ${eligiblePrograms.length
        ? `${eligiblePrograms.length} programme(s) éligible(s)`
        : "Aucun programme éligible"
        }`,
      entity: { kind: "test", id: String(created.id) },
      meta: {
        region: created.region,
        eligible: eligiblePrograms.length > 0,
        applicant: {
          id: String(personne.id),
          type: personne.applicantType,
          name: applicantName,
          email: personne.email,
        },
      },
      actor: null,
    });
  } catch (e) {
    console.warn("Activity log failed (test_submitted):", e?.message || e);
  }
}

// Générer le bloc nom pour l'email
function genererBlocNom(personne) {
  if (personne.applicantType === "morale") {
    return `<li><strong>Nom de l'entreprise :</strong> ${personne.nomEntreprise || "—"
      }</li>`;
  } else {
    return `
      <li><strong>Nom :</strong> ${personne.nom || "—"}</li>
      <li><strong>Prénom :</strong> ${personne.prenom || "—"}</li>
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
function genererEmailEligible(personne, data, created) {
  const blocNom = genererBlocNom(personne);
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
          <li style="margin-bottom:6px;"><strong>Téléphone :</strong> ${data.telephone || personne.telephones?.[0] || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Email :</strong> ${personne.email || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Ville :</strong> ${created.region || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Statut Juridique :</strong> ${created.statutJuridique || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Secteur d'activité :</strong> ${created.secteurTravail || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Branche :</strong> ${created.branche || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Date de création :</strong> ${created.anneeCreation || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Chiffres d'affaires :</strong><br>${chiffresAffairesTxt.replace(
      /\n/g,
      "<br>"
    )}</li>
          <li><strong>Montant d'investissement :</strong> ${created.montantInvestissement || "—"
    }</li>
        </ul>
      </div>

      <p style="margin-top:18px;">Notre équipe prendra contact avec vous prochainement pour :</p>
      <ul style="padding-left:18px;margin:8px 0;">
        <li>vous présenter les programmes adaptés,</li>
        <li>vous accompagner dans les démarches,</li>
        <li>répondre à vos questions.</li>
      </ul>

      ${personne.password ? `
      <div style="background:#e6fffa;border:1px solid #38b2ac;border-radius:8px;padding:24px;margin:30px 0;text-align:center;">
        <h3 style="color:#2c7a7b;margin-top:0;font-size:18px;">Suivre votre dossier</h3>
        <p style="color:#285e61;margin-bottom:20px;">Ce nouveau test a bien été ajouté à votre compte. Vous pouvez suivre son avancement en vous connectant à votre espace client :</p>
        <a href="${process.env.FRONTEND_ORIGIN}/login" style="background:#319795;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;display:inline-block;">Accéder à mon espace</a>
      </div>
      ` : `
      <div style="background:#e6fffa;border:1px solid #38b2ac;border-radius:8px;padding:24px;margin:30px 0;text-align:center;">
        <h3 style="color:#2c7a7b;margin-top:0;font-size:18px;">Créer votre Espace Client</h3>
        <p style="color:#285e61;margin-bottom:20px;">Afin de suivre l'avancement de votre dossier, veuillez finaliser la création de votre compte client en cliquant sur le bouton ci-dessous :</p>
        <a href="${process.env.FRONTEND_ORIGIN}/setup-password?token=${personne.registrationToken}" style="background:#319795;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:bold;display:inline-block;">Créer mon compte</a>
      </div>
      `}

      <p>En attendant, préparez les documents relatifs à votre projet/entreprise afin de faciliter la suite du processus.</p>

      <p>Nous restons à votre disposition pour tout complément d'information.</p>

      <p style="margin-top:24px;">Bien cordialement,</p>

      <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:24px;text-align:center;">
        <img src="${process.env.FRONTEND_ORIGIN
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
function genererEmailNonEligible(personne, data, created) {
  const blocNom = genererBlocNom(personne);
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
          <li style="margin-bottom:6px;"><strong>Téléphone :</strong> ${data.telephone || personne.telephones?.[0] || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Email :</strong> ${personne.email || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Ville :</strong> ${created.region || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Statut Juridique :</strong> ${created.statutJuridique || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Secteur d'activité :</strong> ${created.secteurTravail || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Branche :</strong> ${created.branche || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Date de création :</strong> ${created.anneeCreation || "—"
    }</li>
          <li style="margin-bottom:6px;"><strong>Chiffres d'affaires :</strong><br>${chiffresAffairesTxt.replace(
      /\n/g,
      "<br>"
    )}</li>
          <li><strong>Montant d'investissement :</strong> ${created.montantInvestissement || "—"
    }</li>
        </ul>
      </div>

      <p style="margin-top:18px;">Cependant, d'autres solutions et dispositifs d'accompagnement peuvent
         être adaptés à votre profil. Notre équipe reste à votre disposition pour vous orienter
         vers les alternatives les plus pertinentes.</p>

      <p>N'hésitez pas à nous contacter pour toute question ou besoin d'accompagnement.</p>

      <p style="margin-top:24px;">Bien cordialement,</p>

      <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:24px;text-align:center;">
        <img src="${process.env.FRONTEND_ORIGIN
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
async function envoyerEmailResultat(
  personne,
  data,
  created,
  eligiblePrograms
) {
  const emailSubject = "Résultat de votre test d'éligibilité";

  if (eligiblePrograms.length > 0) {
    const emailEligible = genererEmailEligible(personne, data, created);
    await sendEmail(data.email, emailSubject, emailEligible);
  } else {
    const emailNonEligible = genererEmailNonEligible(personne, data, created);
    await sendEmail(data.email, emailSubject, emailNonEligible);
  }
}

// Service principal
async function verifierElegibilite(req, data) {
  // 🔎 Recherche de la personne existante (même email + type)
  let personne = await Personne.findOne({
    where: { email: data.email, applicantType: data.applicantType },
  });

  if (personne) {
    personne = await gererPersonneExistante(personne, data);
  } else {
    personne = await creerNouvellePersonne(data);
  }

  // Récupérer tous les programmes actifs
  const activePrograms = await Program.findAll({ where: { isActive: true } });

  // Trouver les programmes éligibles
  const eligibleProgramNamesAndLinks = getPrograms(activePrograms, data);

  // Créer un nouveau test pour cette personne
  const created = await creerTestElegibilite(
    personne,
    data,
    eligibleProgramNamesAndLinks
  );

  // Émettre l'événement aux admins connectés
  emettreEvenementSocket(req, created, personne, eligibleProgramNamesAndLinks);

  // Logger l'activité unifiée
  await loggerActivite(req, created, personne, eligibleProgramNamesAndLinks);

  if (eligibleProgramNamesAndLinks.length > 0) {
    if (!personne.password) {
      const crypto = require("crypto");
      personne.registrationToken = crypto.randomBytes(32).toString("hex");
      await personne.save();
    }
  }

  // Envoyer l'email de résultat
  await envoyerEmailResultat(
    personne,
    data,
    created,
    eligibleProgramNamesAndLinks
  );

  return {
    programs: eligibleProgramNamesAndLinks,
    testId: created.id,
  };
}

module.exports = {
  verifierElegibilite,
  parseTelephones,
};