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
  const years = [currentYear - 1, currentYear - 2, currentYear - 3];

  // Compute max chiffre d'affaires among the 3 latest years, with legacy fallback 2022/2023/2024
  const valuesDynamic = years
    .map((y) => toNumber(formData[`chiffreAffaire${y}`]))
    .filter((v) => v !== undefined);

  const valuesFallback = [
    toNumber(formData.chiffreAffaire2022),
    toNumber(formData.chiffreAffaire2023),
    toNumber(formData.chiffreAffaire2024),
  ].filter((v) => v !== undefined);

  const all = valuesDynamic.length ? valuesDynamic : valuesFallback;
  const caMax = all.length ? Math.max(...all) : undefined;

  const applicantType = normalizeString(formData.applicantType);

  const profile = {
    // strings
    secteur_activite: normalizeString(formData.secteurTravail),
    branche: normalizeString(formData.branche),
    region: normalizeString(formData.region),
    statut_juridique: normalizeString(formData.statutJuridique),
    type_applicant: applicantType,
    annee_creation: normalizeString(formData.anneeCreation),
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
      if (typeof userValue === "string" && typeof ruleValue === "string")
        return strEq(userValue.trim(), ruleValue.trim());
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

