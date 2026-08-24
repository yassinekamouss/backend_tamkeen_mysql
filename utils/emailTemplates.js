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

module.exports = {
  genererEmailEligible,
  genererEmailNonEligible,
};
