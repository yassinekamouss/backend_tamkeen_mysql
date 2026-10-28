const assert = require("assert");
const adminDossierController = require("../controllers/adminDossierController");
const { deepSanitizeArabic, stripMarkdown } = require("../utils/sanitizer");
const pdfReportService = require("../services/pdfReportService");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DU CONTRÔLEUR ADMIN DOSSIER & SERVICES");
console.log("=======================================================\n");

let passedTests = 0;
let totalTests = 0;

function runTest(description, testFn) {
  totalTests++;
  try {
    testFn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
  }
}

// 1. Test des exports de la Façade adminDossierController
runTest("adminDossierController expose l'intégralité des 17 fonctions publiques requises", () => {
  const expectedMethods = [
    "getDossiers",
    "getDossierById",
    "renderDossierReport",
    "generatePdfReport",
    "retryPdfGeneration",
    "generatePdfInternal",
    "prepareDossierReportData",
    "updateDossierData",
    "recalculateDossierFinancials",
    "createDossierRequest",
    "replyToRequest",
    "resolveRequest",
    "returnToClient",
    "validateDossier",
    "assignDossier",
    "fastTrackDeliver",
    "consultantSaveStepper",
    "updatePostulationTimeline",
  ];

  for (const method of expectedMethods) {
    assert.strictEqual(
      typeof adminDossierController[method],
      "function",
      `La méthode ${method} doit être une fonction exportée.`
    );
  }
});

// 2. Test du service pdfReportService
runTest("pdfReportService exporte generatePdfInternal et prepareDossierReportData", () => {
  assert.strictEqual(typeof pdfReportService.generatePdfInternal, "function");
  assert.strictEqual(typeof pdfReportService.prepareDossierReportData, "function");
  // Vérification de la liaison avec la façade
  assert.strictEqual(adminDossierController.generatePdfInternal, pdfReportService.generatePdfInternal);
  assert.strictEqual(adminDossierController.prepareDossierReportData, pdfReportService.prepareDossierReportData);
});

// 3. Test de deepSanitizeArabic (chaîne, objet imbriqué, tableau)
runTest("deepSanitizeArabic élimine les caractères arabes et préserve les valeurs latines/numériques", () => {
  const testInput = {
    nom: "Société Marocaine شركة مغربية",
    ice: "001234567890001",
    capital: 100000,
    tags: ["Industrie", "صناعة"],
    nested: {
      ville: "Casablanca الدار البيضاء",
      code: "20000",
    },
  };

  const sanitized = deepSanitizeArabic(testInput);

  assert.strictEqual(sanitized.nom, "Société Marocaine");
  assert.strictEqual(sanitized.ice, "001234567890001");
  assert.strictEqual(sanitized.capital, 100000);
  assert.strictEqual(sanitized.tags[0], "Industrie");
  assert.strictEqual(sanitized.tags[1], "Non renseigné"); // Moins de 2 caractères latins après purge
  assert.strictEqual(sanitized.nested.ville, "Casablanca");
  assert.strictEqual(sanitized.nested.code, "20000");
});

// 4. Test de stripMarkdown
runTest("stripMarkdown supprime les en-têtes préambules, titres, puces, gras et tableaux markdown", () => {
  const markdownText = `
## DOSSIER D'ARGUMENTATION
### 1. Présentation du projet
**L'entreprise** est une SARL de *premier plan*.
- Point 1
- Point 2
| Indicateur | Valeur |
| --- | --- |
| Emplois | 15 |
  `.trim();

  const cleaned = stripMarkdown(markdownText);

  assert.ok(!cleaned.includes("##"), "Ne doit plus contenir de '##'");
  assert.ok(!cleaned.includes("**"), "Ne doit plus contenir de '**'");
  assert.ok(!cleaned.includes("DOSSIER D'ARGUMENTATION"), "Ne doit plus contenir de préambule");
  assert.ok(cleaned.includes("L'entreprise est une SARL de premier plan."));
  assert.ok(cleaned.includes("Point 1"));
});

// 5. Test d'intégrité du routeur adminDossierRoutes
runTest("adminDossierRoutes se charge et lie tous les handlers sans erreur", () => {
  const adminRoutes = require("../routes/adminDossierRoutes");
  assert.ok(adminRoutes, "Le routeur doit être instancié");
  assert.ok(adminRoutes.stack.length > 10, "Le routeur doit comporter toutes les routes définies");
});

console.log("\n=======================================================");
console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
console.log("=======================================================\n");

if (passedTests !== totalTests) {
  process.exit(1);
}
