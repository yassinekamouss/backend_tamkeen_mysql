// utils/email.js
const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: process.env.SMTP_PORT,
  secure: parseInt(process.env.SMTP_PORT, 10) === 465, // true si port 465
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

/**
 * Envoie un email HTML
 * @param {string} to Destinataire
 * @param {string} subject Sujet de l'email
 * @param {string} html  Contenu HTML de l'email
 * @returns {Promise<{ success: boolean, error?: string }>}
 */
async function sendEmail(to, subject, html) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
    console.warn(`[EMAIL] SMTP non configuré. Envoi simulé vers ${to} : "${subject}"`);
    return { success: false, simulated: true, error: "SMTP not configured" };
  }

  try {
    await transporter.sendMail({
      from: process.env.FROM_EMAIL || "contact@tamkeen.ma",
      to,
      subject,
      html,
    });
    console.log(`✅ [EMAIL] Email envoyé avec succès à ${to}`);
    return { success: true };
  } catch (error) {
    console.error("❌ [EMAIL] Erreur lors de l'envoi de l'email :", error.message);
    return { success: false, error: error.message };
  }
}

module.exports = sendEmail;
