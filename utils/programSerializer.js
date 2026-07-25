/**
 * Utility to serialize and clean database programs for LLM prompt context injection.
 * Strips unnecessary metadata (createdAt, updatedAt, hero, etc.) to minimize token usage.
 */

function sanitizeText(str) {
  if (typeof str !== "string") return str;
  // Basic encoding fix for corrupted database accents if present
  return str
    .replace(/ddies/g, "dédiées")
    .replace(/dmarche/g, "démarche")
    .replace(/opportunits/g, "opportunités")
    .replace(/marchs/g, "marchés")
    .replace(/trangers/g, "étrangers")
    .replace(/amliorer/g, "améliorer")
    .replace(/qualit/g, "qualité")
    .replace(/hbergements/g, "hébergements")
    .replace(/classs/g, "classés")
    .replace(/arrire-pays/g, "arrière-pays")
    .replace(/rgion/g, "région")
    .replace(/prservant/g, "préservant")
    .replace(/renforant/g, "renforçant")
    .replace(/bnficiaires/g, "bénéficiaires")
    .replace(/rnovation/g, "rénovation")
    .replace(/plafonne/g, "plafonnée")
    .replace(/personnalis/g, "personnalisé")
    .replace(/ddestin/g, "destiné")
    .replace(/suprieurs/g, "supérieurs")
    .replace(/activits/g, "activités" )
    .replace(/priorit/g, "priorité")
    .replace(/dveloppement/g, "développement")
    .replace(/daccompagnement/g, "d'accompagnement")
    .replace(/oprationnelle/g, "opérationnelle")
    .replace(/systmes/g, "systèmes")
    .replace(/intgrs/g, "intégrés")
    .replace(/durabilit/g, "durabilité")
    .replace(/Rgional/g, "Régional")
    .replace(/dAppui/g, "d'Appui")
    .replace(/lInvestissement/g, "l'Investissement")
    .replace(/lappui/g, "l'appui")
    .replace(/rgion/g, "région")
    .replace(/mtiers/g, "métiers")
    .replace(/attractivit/g, "attractivité")
    .replace(/cosystmes/g, "écosystèmes")
    .replace(/d'entreprises/g, "d'entreprises")
    .replace(/Rgional/g, "Régional")
    .replace(/d'appui/g, "d'appui")
    .replace(/march/g, "marché")
    .replace(/Gnration/g, "Génération")
    .replace(/amont/g, "amont")
    .replace(/Rgion/g, "Région")
    .replace(/implment/g, "implémenté")
    .replace(/dnomme/g, "dénommée")
    .replace(/priodiquement/g, "périodiquement")
    .replace(/aviss/g, "avisés")
    .replace(/\//g, "e");
}

function parseJSONSafely(val) {
  if (typeof val === "string") {
    try {
      return JSON.parse(val);
    } catch (e) {
      return val;
    }
  }
  return val;
}

/**
 * Recursively compiles a react-querybuilder AST node into a compact DSL string.
 * Example output: "(ca_annuel_2024 >= 1000000 AND statut_juridique = "sarl")"
 * This replaces the verbose JSON AST (~8-10 tokens/rule) with a dense expression (~3 tokens/rule).
 */
function compileCriteriaToString(node) {
  if (!node || typeof node !== "object") return String(node ?? "");

  // Leaf rule: { field, operator, value }
  if (node.field !== undefined) {
    const field = node.field || "?";
    const operator = node.operator || "=";
    const value = node.value;

    // Format value: wrap strings in quotes, leave numbers/booleans bare
    let formattedValue;
    if (typeof value === "string") {
      formattedValue = `"${value}"`;
    } else if (Array.isArray(value)) {
      formattedValue = `[${value.map((v) => (typeof v === "string" ? `"${v}"` : v)).join(", ")}]`;
    } else {
      formattedValue = value ?? "null";
    }

    return `${field} ${operator} ${formattedValue}`;
  }

  // Group node: { combinator, rules: [] }
  if (Array.isArray(node.rules) && node.rules.length > 0) {
    const combinator = (node.combinator || "and").toUpperCase();
    const compiled = node.rules
      .map((child) => compileCriteriaToString(child))
      .filter(Boolean);

    if (compiled.length === 1) return compiled[0];
    return `(${compiled.join(` ${combinator} `)})`;
  }

  return "";
}

/**
 * Serializes active programs for the LLM context payload.
 * Only sends: id, name, and compiled criteria string.
 * Description and link are intentionally excluded to minimize token usage.
 * The frontend handles visual enrichment using the program name as a lookup key.
 */
function serializeProgramsForLLM(programs = []) {
  return programs.map((p) => {
    const rawName = parseJSONSafely(p.name);
    const nameFr = typeof rawName === "object" ? rawName?.fr || rawName?.ar || "" : String(rawName);

    const rawCriteres = parseJSONSafely(p.criteres);
    const criteresString = compileCriteriaToString(rawCriteres);

    return {
      id: p.id,
      name: sanitizeText(nameFr),
      criteria: criteresString || "No structured criteria available.",
    };
  });
}

module.exports = { serializeProgramsForLLM, compileCriteriaToString, sanitizeText };

