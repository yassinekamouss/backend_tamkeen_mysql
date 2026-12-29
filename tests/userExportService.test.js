const assert = require("assert");
const ExcelJS = require("exceljs");
const { Op } = require("sequelize");
const {
  buildUsersExportWorkbook,
  parseExportFilters,
  formatChiffreAffaires,
} = require("../services/userExportService");
const userController = require("../controllers/userController");
const { ValidationError } = require("../utils/customErrors");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS EXPORT EXCEL UTILISATEURS (#14)");
console.log("=======================================================\n");

let passedTests = 0;
let totalTests = 0;

async function runTest(description, testFn) {
  totalTests++;
  try {
    await testFn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
  }
}

(async () => {
  await runTest("formatChiffreAffaires gère nombres, chaînes avec espaces, JSON string et cas vides", () => {
    assert.strictEqual(formatChiffreAffaires({ 2023: 500000, 2024: 1200000 }), "1200000");
    assert.strictEqual(formatChiffreAffaires({ 2024: "1 500 000", 2025: "2 350 000" }), "2350000");
    assert.strictEqual(formatChiffreAffaires('{"2024":"900000","2025":1450000}'), "1450000");
    assert.strictEqual(formatChiffreAffaires({}), "N/A");
    assert.strictEqual(formatChiffreAffaires(null), "N/A");
    assert.strictEqual(formatChiffreAffaires(undefined), "N/A");
  });

  await runTest("parseExportFilters valide dates, applicantType et adminId", () => {
    const valid = parseExportFilters({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      applicantType: "morale",
      adminId: "12",
    });
    assert.strictEqual(valid.applicantType, "morale");
    assert.strictEqual(valid.adminId, 12);
    assert.strictEqual(valid.dateRange.start.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.strictEqual(valid.dateRange.endExclusive.toISOString(), "2026-02-01T00:00:00.000Z");

    assert.throws(
      () => parseExportFilters({ startDate: "2026-02-10", endDate: "2026-02-01" }),
      ValidationError
    );
    assert.throws(
      () => parseExportFilters({ startDate: "2026-02-01" }),
      ValidationError
    );
    assert.throws(
      () => parseExportFilters({ applicantType: "invalide" }),
      ValidationError
    );
    assert.throws(
      () => parseExportFilters({ adminId: "abc" }),
      ValidationError
    );
  });

  await runTest("buildUsersExportWorkbook interroge uniquement client_id (jamais personneId ni consultantAssocieId)", async () => {
    let capturedUserWhere = null;
    let capturedTestWhere = null;

    const mockDeps = {
      Dossier: {
        findAll: async () => {
          throw new Error("Dossier.findAll ne doit pas être appelé sans adminId");
        },
      },
      User: {
        findAll: async ({ where }) => {
          capturedUserWhere = where;
          return [
            {
              id: 101,
              prenom: "Amine",
              nom: "Benali",
              nomEntreprise: "Atlas Tech SARL",
              email: "amine@atlas.ma",
              applicantType: "morale",
              telephones: ["0612345678"],
            },
          ];
        },
      },
      TestElegibilite: {
        findAll: async ({ where }) => {
          capturedTestWhere = where;
          return [
            {
              id: 501,
              client_id: 101,
              region: "Casablanca-Settat",
              statutJuridique: "SARL",
              secteurTravail: "Informatique",
              anneeCreation: "2023",
              montantInvestissement: "1M-10M",
              chiffreAffaires: { 2024: "1 800 000", 2025: "2 400 000" },
              programmesEligibles: ["Charte TPME", "Go Siyaha"],
              createdAt: new Date("2026-01-15T10:30:00Z"),
            },
          ];
        },
      },
    };

    const { workbook, rowCount, filename } = await buildUsersExportWorkbook(
      {
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        applicantType: "morale",
      },
      mockDeps
    );

    assert.strictEqual(rowCount, 1);
    assert.strictEqual(filename, "Clients_2026-01-01_2026-01-31.xlsx");
    assert.strictEqual(capturedUserWhere.applicantType, "morale");
    assert.strictEqual("consultantAssocieId" in capturedUserWhere, false);
    assert.deepStrictEqual(capturedTestWhere.client_id[Op.in], [101]);
    assert.strictEqual(Op.or in capturedTestWhere, false);

    // Vérifier la sérialisation binaire réelle ExcelJS et la relecture du classeur
    const buffer = await workbook.xlsx.writeBuffer();
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buffer);
    const sheet = reloaded.getWorksheet("Clients");
    assert.ok(sheet, "La feuille 'Clients' doit exister");
    assert.strictEqual(sheet.rowCount, 2); // 1 header + 1 data row
    assert.strictEqual(sheet.getRow(2).getCell(4).value, "amine@atlas.ma");
    assert.strictEqual(sheet.getRow(2).getCell(5).value, "Charte TPME, Go Siyaha");
    assert.strictEqual(sheet.getRow(2).getCell(14).value, "2400000");
  });

  await runTest("buildUsersExportWorkbook filtre par consultant via Dossier.consultant_id", async () => {
    let capturedDossierWhere = null;
    let capturedUserWhere = null;

    const mockDeps = {
      Dossier: {
        findAll: async ({ where }) => {
          capturedDossierWhere = where;
          return [{ client_id: 77 }, { client_id: 77 }, { client_id: 88 }];
        },
      },
      User: {
        findAll: async ({ where }) => {
          capturedUserWhere = where;
          return [
            {
              id: 77,
              prenom: "Sara",
              nom: "Idrissi",
              email: "sara@test.ma",
              applicantType: "physique",
              telephones: [],
            },
          ];
        },
      },
      TestElegibilite: {
        findAll: async () => [],
      },
    };

    const { rowCount } = await buildUsersExportWorkbook({ adminId: "7" }, mockDeps);

    assert.deepStrictEqual(capturedDossierWhere, { consultant_id: 7 });
    assert.deepStrictEqual(capturedUserWhere.id[Op.in], [77, 88]);
    assert.strictEqual("consultantAssocieId" in capturedUserWhere, false);
    assert.strictEqual(rowCount, 0);
  });

  await runTest("buildUsersExportWorkbook renvoie un classeur vide propre si aucun dossier pour ce consultant", async () => {
    const mockDeps = {
      Dossier: {
        findAll: async () => [],
      },
      User: {
        findAll: async () => {
          throw new Error("User.findAll ne doit pas être appelé quand aucun dossier n'est assigné");
        },
      },
      TestElegibilite: {
        findAll: async () => {
          throw new Error("TestElegibilite.findAll ne doit pas être appelé quand aucun dossier n'est assigné");
        },
      },
    };

    const { workbook, rowCount, filename } = await buildUsersExportWorkbook(
      { adminId: "99" },
      mockDeps
    );

    assert.strictEqual(rowCount, 0);
    assert.strictEqual(filename, "Clients.xlsx");
    const sheet = workbook.getWorksheet("Clients");
    assert.strictEqual(sheet.rowCount, 1); // En-têtes uniquement
  });

  await runTest("userController expose bien exportUsers", () => {
    assert.strictEqual(typeof userController.exportUsers, "function");
  });

  console.log("\n=======================================================");
  console.log(
    ` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round(
      (passedTests / totalTests) * 100
    )}% SUCCÈS)`
  );
  console.log("=======================================================\n");

  if (passedTests !== totalTests) {
    process.exit(1);
  }
})();
