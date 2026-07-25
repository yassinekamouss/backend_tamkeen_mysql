/**
 * Utility to strictly anonymize user profile payloads before sending to LLM.
 * Removes PII (nom, prenom, nomEntreprise, email, telephone) to comply with RGPD/CNDP.
 */
function anonymizeUserProfile(rawBody = {}) {
  const allowedFields = [
    "applicantType",
    "secteurTravail",
    "branche",
    "region",
    "statutJuridique",
    "anneeCreation",
    "chiffreAffaire2024",
    "chiffreAffaire2023",
    "chiffreAffaire2022",
    "montantInvestissement",
    "numberOfEmployees",
    "age",
    "sexe",
  ];

  const anonymized = {};
  for (const field of allowedFields) {
    if (rawBody[field] !== undefined && rawBody[field] !== null && rawBody[field] !== "") {
      anonymized[field] = rawBody[field];
    }
  }

  return anonymized;
}

module.exports = { anonymizeUserProfile };
