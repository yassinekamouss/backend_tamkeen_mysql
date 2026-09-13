const { buildUserProfile, evaluate } = require("./rulesEngine");

// Evaluate eligibility based on react-querybuilder rulesets stored in Program.criteres
function getPrograms(programs, formData) {
  const eligiblePrograms = [];
  const userProfile = buildUserProfile(formData);

  for (const program of programs) {
    const ruleset = program.criteres; // expected react-querybuilder structure

    try {
      const ok = evaluate(ruleset, userProfile);
      if (ok) {
        eligiblePrograms.push({
          id: program.id,
          name: program.name,
          link: program.link || "#",
          has_volets: program.has_volets !== undefined ? !!program.has_volets : true,
        });
      }
    } catch (e) {
      // Defensive: if a program has malformed rules, skip it without crashing
      // Optionally log e.message in a real logger
      continue;
    }
  }

  return eligiblePrograms;
}

module.exports = getPrograms;
