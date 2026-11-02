function toNumber(v) {
  const n = typeof v === "string" ? parseFloat(v) : v;
  return typeof n === "number" && !isNaN(n) ? n : undefined;
}

function normalizeString(v) {
  return typeof v === "string" ? v.trim() : v;
}

// Build a normalized user profile limited to eligibility-relevant fields
function buildUserProfile(formData = {}) {
  const currentYear = new Date().getFullYear();

  // Collect all provided chiffre d'affaires values dynamically
  const caValues = [];
  Object.keys(formData).forEach((k) => {
    if (k.toLowerCase().startsWith("chiffreaffaire")) {
      const val = toNumber(formData[k]);
      if (val !== undefined) {
        caValues.push(val);
      }
    }
  });

  const anneeCreation = normalizeString(formData.anneeCreation);
  const isDemarrage =
    !anneeCreation ||
    anneeCreation === "annee-en-cours" ||
    anneeCreation === "en-cours-creation" ||
    anneeCreation === String(currentYear) ||
    anneeCreation === String(currentYear - 1);

  // Pour une entreprise en démarrage, 0 MAD de chiffre d'affaires historique est parfaitement légitime
  let caMax;
  if (caValues.length > 0) {
    caMax = Math.max(...caValues);
  } else if (isDemarrage) {
    caMax = 0;
  } else {
    caMax = undefined;
  }

  const applicantType = normalizeString(formData.applicantType);

  const profile = {
    // strings
    secteur_activite: normalizeString(formData.secteurTravail),
    branche: normalizeString(formData.branche),
    region: normalizeString(formData.region),
    statut_juridique: normalizeString(formData.statutJuridique),
    type_applicant: applicantType,
    annee_creation: anneeCreation,
    chiffre_affaires: caMax,
    montant_investissement: normalizeString(formData.montantInvestissement),
  };

  if (applicantType === "physique") {
    profile.age = toNumber(formData.age);
    profile.sexe = normalizeString(formData.sexe);
  }

  return profile;
}

// Operator comparison supporting common react-querybuilder operators
function compare(userValue, operator, ruleValue) {
  const op = (operator || "=").toLowerCase();

  // Helper to compare strings case-insensitively
  const strEq = (a, b) =>
    typeof a === "string" && typeof b === "string"
      ? a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0
      : a === b;

  // Normalize arrays for in/notIn
  const toArray = (v) => (Array.isArray(v) ? v : v !== undefined ? [v] : []);

  switch (op) {
    case "=":
    case "==":
      if (typeof userValue === "string" && typeof ruleValue === "string") {
        const uv = userValue.trim();
        const rv = ruleValue.trim();
        if (
          (uv === "annee-en-cours" || uv === "en-cours-creation") &&
          rv === String(new Date().getFullYear())
        ) {
          return true;
        }
        return strEq(uv, rv);
      }
      return userValue === ruleValue;
    case "!=":
    case "!==":
      if (typeof userValue === "string" && typeof ruleValue === "string")
        return !strEq(userValue.trim(), ruleValue.trim());
      return userValue !== ruleValue;
    case ">":
      return toNumber(userValue) !== undefined &&
        toNumber(ruleValue) !== undefined
        ? toNumber(userValue) > toNumber(ruleValue)
        : false;
    case ">=":
      return toNumber(userValue) !== undefined &&
        toNumber(ruleValue) !== undefined
        ? toNumber(userValue) >= toNumber(ruleValue)
        : false;
    case "<":
      return toNumber(userValue) !== undefined &&
        toNumber(ruleValue) !== undefined
        ? toNumber(userValue) < toNumber(ruleValue)
        : false;
    case "<=":
      return toNumber(userValue) !== undefined &&
        toNumber(ruleValue) !== undefined
        ? toNumber(userValue) <= toNumber(ruleValue)
        : false;
    case "in": {
      const arr = toArray(ruleValue).map((v) =>
        typeof v === "string" ? v.trim().toLowerCase() : v
      );
      if (userValue === undefined || userValue === null) return false;
      const uv =
        typeof userValue === "string"
          ? userValue.trim().toLowerCase()
          : userValue;

      // Correspondance dynamique si l'utilisateur a choisi "annee-en-cours"
      if (uv === "annee-en-cours" || uv === "en-cours-creation") {
        const curYear = String(new Date().getFullYear());
        if (
          arr.some(
            (v) =>
              v === uv ||
              v === curYear ||
              v === "annee-en-cours" ||
              v === "en-cours-creation"
          )
        ) {
          return true;
        }
      }

      return arr.some((v) => (typeof uv === "string" ? v === uv : v === uv));
    }
    case "notin": {
      const arr = toArray(ruleValue).map((v) =>
        typeof v === "string" ? v.trim().toLowerCase() : v
      );
      if (userValue === undefined || userValue === null) return true;
      const uv =
        typeof userValue === "string"
          ? userValue.trim().toLowerCase()
          : userValue;
      return !arr.some((v) => (typeof uv === "string" ? v === uv : v === uv));
    }
    case "contains": {
      if (userValue == null || ruleValue == null) return false;
      if (Array.isArray(userValue)) return userValue.includes(ruleValue);
      const uv = String(userValue).toLowerCase();
      const rv = String(ruleValue).toLowerCase();
      return uv.includes(rv);
    }
    case "notcontains": {
      if (userValue == null || ruleValue == null) return true;
      if (Array.isArray(userValue)) return !userValue.includes(ruleValue);
      const uv = String(userValue).toLowerCase();
      const rv = String(ruleValue).toLowerCase();
      return !uv.includes(rv);
    }
    case "between": {
      if (!Array.isArray(ruleValue) || ruleValue.length < 2) return false;
      const [min, max] = ruleValue;
      const uv = toNumber(userValue);
      return (
        uv !== undefined &&
        toNumber(min) !== undefined &&
        toNumber(max) !== undefined &&
        uv >= toNumber(min) &&
        uv <= toNumber(max)
      );
    }
    default:
      // Unsupported operator -> fail-safe
      return false;
  }
}

function evaluate(ruleset, userProfile) {
  if (!ruleset) return true; // No rules -> eligible

  // Group
  if (ruleset.combinator && Array.isArray(ruleset.rules)) {
    const isAnd = (ruleset.combinator || "AND").toUpperCase() === "AND";
    if (isAnd) return ruleset.rules.every((r) => evaluate(r, userProfile));
    return ruleset.rules.some((r) => evaluate(r, userProfile));
  }

  // Leaf rule
  const field = ruleset.field;
  const operator = ruleset.operator;
  const value = ruleset.value;

  if (!field) return true; // defensive: missing field means no constraint

  const userValue = userProfile[field];
  return compare(userValue, operator, value);
}

module.exports = {
  buildUserProfile,
  evaluate,
  compare,
};

