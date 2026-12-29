// Helpers URL front (100% pilotés par variables d'environnement, aucun domaine hardcodé)
function getPrimaryFrontendUrl() {
  const raw = (process.env.FRONTEND_ORIGIN || "").trim();
  if (!raw) {
    throw new Error(
      "Variable d'environnement FRONTEND_ORIGIN manquante pour générer les liens d'e-mail."
    );
  }
  const first = raw.split(",")[0].trim();
  if (!first) {
    throw new Error(
      "Variable d'environnement FRONTEND_ORIGIN invalide pour générer les liens d'e-mail."
    );
  }
  return first.replace(/\/+$/, "");
}

function getAdminFrontendPrefix() {
  const explicit = (process.env.ADMIN_FRONT_PREFIX || "").trim();
  if (explicit) {
    return `/${explicit.replace(/^\/+|\/+$/g, "")}`;
  }
  const apiPrefix = (process.env.ADMIN_URL_PREFIX || "").trim();
  if (!apiPrefix) {
    throw new Error(
      "Variable d'environnement ADMIN_URL_PREFIX (ou ADMIN_FRONT_PREFIX) manquante pour générer les liens d'administration."
    );
  }
  const stripped = apiPrefix.replace(/^\/api(?=\/|$)/i, "").replace(/\/+$/g, "");
  if (!stripped) {
    throw new Error(
      "Variable d'environnement ADMIN_URL_PREFIX invalide pour générer les liens d'administration."
    );
  }
  return stripped.startsWith("/") ? stripped : `/${stripped}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Générer le bloc nom pour l'email
function genererBlocNom(user) {
  if (user.applicantType === "morale") {
    return `<li><strong>Nom de l'entreprise :</strong> ${
      user.nomEntreprise || "—"
    }</li>`;
  } else {
    return `
      <li><strong>Nom :</strong> ${user.nom || "—"}</li>
      <li><strong>Prénom :</strong> ${user.prenom || "—"}</li>
    `;
  }
}

// Générer le texte des chiffres d'affaires
function genererChiffresAffairesTxt(created) {
  const ca = created.chiffreAffaires || {};
  const entries = Object.entries(ca)
    .filter(([_, v]) => v != null)
    .map(([k, v]) => {
      const yearLabel = k.replace("chiffreAffaire", "");
      return `${yearLabel ? `Année ${yearLabel}` : "CA"} : ${v} DH`;
    });

  if (entries.length > 0) {
    return entries.join("\n");
  } else {
    return "0 DH (Entreprise en démarrage / Non renseigné)";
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

// Générer l'email de réinitialisation de mot de passe (client ou admin)
function genererEmailResetPassword({
  displayName = "",
  resetUrl,
  expirationMinutes = 60,
  isAdmin = false,
}) {
  const frontendUrl = getPrimaryFrontendUrl();
  const safeName = escapeHtml(displayName.trim());
  const safeUrl = escapeHtml(resetUrl);
  const accentColor = isAdmin ? "#ea580c" : "#1a73e8";
  const accentBg = isAdmin ? "#fff7ed" : "#e8f0fe";
  const accentBorder = isAdmin ? "#fdba74" : "#bfdbfe";
  const spaceLabel = isAdmin ? "Espace Administration" : "Espace Client";

  return `
  <div style="background:#f5f5f5;padding:40px 0;font-family:'Segoe UI',Arial,sans-serif;">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;
                padding:40px;box-shadow:0 4px 20px rgba(0,0,0,0.06);
                color:#2d3748;line-height:1.7;font-size:15px;">

      <div style="text-align:center;margin-bottom:28px;">
        <img src="${frontendUrl}/tamkeen.png" alt="Tamkeen Center"
             width="120" style="display:block;margin:0 auto 18px;" />
        <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:${accentBg};color:${accentColor};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:12px;">
          ${spaceLabel}
        </div>
        <h2 style="color:#191c1d;margin:0;font-size:24px;font-weight:600;">
          Réinitialisation de votre mot de passe
        </h2>
        <div style="width:60px;height:3px;background:${accentColor};margin:16px auto 0;border-radius:2px;"></div>
      </div>

      <p>Bonjour${safeName ? ` <strong>${safeName}</strong>` : ""},</p>

      <p>Nous avons reçu une demande de réinitialisation du mot de passe associé à votre compte ${spaceLabel.toLowerCase()} sur <strong>Tamkeen Center / MaSubvention.ma</strong>.</p>

      <div style="background:${accentBg};border:1px solid ${accentBorder};border-radius:8px;padding:24px;margin:28px 0;text-align:center;">
        <p style="margin:0 0 18px;color:#2d3748;font-size:14px;">
          Cliquez sur le bouton ci-dessous pour définir un nouveau mot de passe :
        </p>
        <a href="${safeUrl}"
           style="background:${accentColor};color:#ffffff;text-decoration:none;padding:13px 26px;border-radius:6px;font-weight:bold;display:inline-block;font-size:15px;">
          Réinitialiser mon mot de passe
        </a>
        <p style="margin:16px 0 0;font-size:12px;color:#5f6368;">
          Ce lien est à usage unique et expirera dans <strong>${expirationMinutes} minutes</strong>.
        </p>
      </div>

      <p style="font-size:13px;color:#5f6368;">
        Si le bouton ne fonctionne pas, copiez-collez ce lien dans votre navigateur :
      </p>
      <p style="font-size:12px;word-break:break-all;background:#f8f9fa;border:1px solid #e5e7eb;border-radius:6px;padding:10px 12px;color:#414754;">
        ${safeUrl}
      </p>

      <p style="font-size:13px;color:#5f6368;margin-top:20px;">
        Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail en toute sécurité : votre mot de passe actuel reste inchangé.
      </p>

      <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:20px;text-align:center;">
        <p style="font-weight:600;font-size:15px;margin:0 0 4px;color:#2d3748;">L'équipe Tamkeen</p>
        <p style="font-size:12px;color:#6b7280;margin:0;">Centre d'accompagnement &amp; développement</p>
      </div>

    </div>
  </div>
`;
}

module.exports = {
  getPrimaryFrontendUrl,
  getAdminFrontendPrefix,
  genererEmailEligible,
  genererEmailNonEligible,
  genererEmailResetPassword,
};
