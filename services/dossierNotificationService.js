const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: parseInt(process.env.SMTP_PORT, 10) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

/**
 * Service de notifications par email dédiées au cycle de vie des dossiers
 */
const dossierNotificationService = {
  transporter,

  /**
   * Envoie une notification au client demandant des compléments d'information
   */
  sendReturnToClientEmail: async (dossier, pendingRequests) => {
    const clientEmail = dossier.client?.email;
    if (!clientEmail) return;

    const itemsList = pendingRequests
      .map((r) => `<li><strong>[${r.input_type}]</strong> ${r.message}</li>`)
      .join("");

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; color: #1e293b;">
        <h2>Action requise sur votre dossier masubvention.ma (#${dossier.id})</h2>
        <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
        <p>Votre consultant réviseur a examiné votre dossier d'investissement et nécessite des précisions ou pièces complémentaires :</p>
        <ul>${itemsList}</ul>
        <p>Veuillez vous connecter à votre espace client pour répondre à ces demandes afin de poursuivre l'instruction.</p>
        <hr/>
        <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
      </div>
    `;

    return transporter.sendMail({
      from: process.env.FROM_EMAIL || "contact@tamkeen.ma",
      to: clientEmail,
      subject: `[masubvention.ma] Action requise pour votre dossier #${dossier.id}`,
      html: emailHtml,
    });
  },

  /**
   * Envoie une notification lors de la mise à disposition du rapport PDF final
   */
  sendPdfDeliveredEmail: async (dossier, { isRetry = false } = {}) => {
    const clientEmail = dossier.client?.email;
    if (!clientEmail) return;

    const subtitle = isRetry
      ? "Votre dossier d'investissement (#" + dossier.id + ") a été généré avec succès suite à la reprise de traitement."
      : "Excellente nouvelle ! Votre dossier d'investissement (#" + dossier.id + ") a été validé et finalisé par nos consultants experts.";

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; color: #1e293b;">
        <h2 style="color: #1e3a8a;">Votre Rapport d'Investissement est Prêt ! 🎉</h2>
        <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
        <p>${subtitle}</p>
        <p>Vous pouvez dès à présent télécharger votre rapport officiel au format PDF directement depuis votre espace personnel.</p>
        <hr/>
        <small>Équipe masubvention.ma - Tamkeen Centers © 2026</small>
      </div>
    `;

    return transporter.sendMail({
      from: process.env.FROM_EMAIL || "contact@tamkeen.ma",
      to: clientEmail,
      subject: `[masubvention.ma] Votre Rapport d'Investissement #${dossier.id} est disponible !`,
      html: emailHtml,
    });
  },

  /**
   * Envoie une notification de livraison rapide (Plan 1 Fast-Track)
   */
  sendFastTrackDeliveredEmail: async (dossier) => {
    const clientEmail = dossier.client?.email;
    if (!clientEmail) return;

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; color: #1e293b;">
        <h2 style="color: #1e3a8a;">Votre Livrable Fast-Track est disponible ! ⚡</h2>
        <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
        <p>Votre rapport d'éligibilité et d'investissement (#${dossier.id}) a été généré avec succès.</p>
        <p>Vous pouvez dès à présent le télécharger directement depuis votre espace personnel.</p>
        <hr/>
        <small>Équipe masubvention.ma © 2026</small>
      </div>
    `;

    return transporter.sendMail({
      from: process.env.FROM_EMAIL || "contact@tamkeen.ma",
      to: clientEmail,
      subject: `[masubvention.ma] Votre Livrable #${dossier.id} est prêt !`,
      html: emailHtml,
    });
  },

  /**
   * Envoie une notification lors d'une avancée de la timeline administrative de postulation (Plan 3)
   */
  sendPostulationTimelineEmail: async (dossier, newStep, notes = "", reference = "") => {
    const clientEmail = dossier.client?.email;
    if (!clientEmail) return;

    const stepNames = {
      1: "Constitution & Audit du dossier de subvention",
      2: "Dépôt officiel auprès de la commission d'investissement",
      3: "Examen de recevabilité et conformité réglementaire",
      4: "Passage en commission d'évaluation régionale",
      5: "Approbation finale & Décaissement de la subvention",
    };

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; color: #1e293b;">
        <h2 style="color: #1e3a8a;">Suivi de votre Demande de Subvention (#${dossier.id}) 📋</h2>
        <p>Bonjour ${dossier.client?.prenom || dossier.client?.nom || ""},</p>
        <p>Votre dossier de subvention a franchi une nouvelle étape :</p>
        <div style="background-color: #f1f5f9; padding: 16px; border-radius: 8px; margin: 16px 0;">
          <p style="margin: 0; font-weight: bold; color: #0284c7;">Étape ${newStep} : ${stepNames[newStep] || ""}</p>
          ${notes ? `<p style="margin: 8px 0 0 0; color: #475569;">Commentaire du cabinet : <em>${notes}</em></p>` : ""}
          ${reference ? `<p style="margin: 4px 0 0 0; color: #64748b; font-size: 12px;">Réf. dépôt : ${reference}</p>` : ""}
        </div>
        <p>Connectez-vous à votre espace personnel pour consulter l'avancement détaillé en direct.</p>
        <hr/>
        <small>Cabinet d'affaires masubvention.ma © 2026</small>
      </div>
    `;

    return transporter.sendMail({
      from: process.env.FROM_EMAIL || "contact@tamkeen.ma",
      to: clientEmail,
      subject: `[masubvention.ma] Évolution de votre dossier #${dossier.id} - Étape ${newStep}`,
      html: emailHtml,
    });
  },
};

module.exports = dossierNotificationService;
