const assert = require("assert");
const fs = require("fs");
const path = require("path");
const handlebars = require("handlebars");
const {
  resolveDetailedBranch,
  resolveIsActivitePrioritaire,
  formatBankLabel,
  formatFinancingDetails,
  extractClientContact,
  normalizeCapitalSocial,
  formatDisplayNumber,
  formatFinancialDataForPdf,
  buildHistoricalCaSummary,
} = require("../utils/tpmeReferentiel");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS RÉFÉRENTIEL & RAPPORT PDF (#12b)");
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

runTest("resolveDetailedBranch mappe les codes modernes du Stepper (HOTEL-1, MANUF-19, TRANS-1)", () => {
  const hotel = resolveDetailedBranch({ secteurCode: "HOTEL", brancheCode: "HOTEL-1" });
  assert.strictEqual(
    hotel.detailedLabel,
    "Hébergement et restauration — Établissements d'hébergement touristique classés"
  );
  assert.strictEqual(hotel.isPrioritaire, true);

  const meubles = resolveDetailedBranch({ secteurCode: "MANUF", brancheCode: "MANUF-19" });
  assert.strictEqual(meubles.detailedLabel, "Industrie manufacturière — Fabrication de meubles");

  const trans = resolveDetailedBranch({ testSecteur: "TransportLogistique" });
  assert.strictEqual(
    trans.detailedLabel,
    "Transports et entreposage — Entreposage et services auxiliaires des transports"
  );
});

runTest("formatFinancingDetails gère MIXTE avec %, montant d'apport MAD et 100_FONDS_PROPRES", () => {
  const mixte = formatFinancingDetails({
    modeFinancement: "MIXTE",
    partFondsPropres: 30,
    totalCapex: 3000000,
  });
  assert.strictEqual(mixte.modeLabel, "Mixte : Fonds propres (30%) / Crédit bancaire (70%)");
  assert.strictEqual(mixte.partFondsPropresPct, 30);
  assert.strictEqual(mixte.partDettePct, 70);
  assert.strictEqual(mixte.partApportLabel, "30% (900 000 MAD)");

  const fp100 = formatFinancingDetails({
    modeFinancement: "100_FONDS_PROPRES",
    partFondsPropres: 100,
    totalCapex: 2000000,
  });
  assert.strictEqual(fp100.modeLabel, "100% Fonds Propres");
  assert.strictEqual(fp100.partApportLabel, "100% (2 000 000 MAD)");
});

runTest("formatBankLabel et extractClientContact couvrent les codes banques récents et téléphones JSON", () => {
  assert.strictEqual(formatBankLabel("BCP"), "Banque Populaire (BCP)");
  assert.strictEqual(formatBankLabel("SGMB"), "Société Générale Maroc");
  assert.strictEqual(formatBankLabel("AL-BARID"), "Al Barid Bank");

  const contact = extractClientContact({
    telephones: '["0661223344", "0522112233"]',
    email: "dirigeant@entreprise.ma",
  });
  assert.strictEqual(contact.telephone, "0661223344 / 0522112233");
  assert.strictEqual(contact.email, "dirigeant@entreprise.ma");

  const emptyContact = extractClientContact({});
  assert.strictEqual(emptyContact.telephone, null);
  assert.strictEqual(emptyContact.email, null);
});

runTest("Template rapport_investissement.hbs affiche contact représentant, part d'apport % et libellés multi-secteurs", () => {
  const tplPath = path.join(__dirname, "..", "templates", "rapport_investissement.hbs");
  const source = fs.readFileSync(tplPath, "utf-8");

  // Plus aucune mention figée 'laboratoires', 'salles propres' ou 'outillages analytiques'
  assert.ok(!source.includes("laboratoires et salles propres"), "Libellé labo figé encore présent");
  assert.ok(!source.includes("outillages analytiques"), "Libellé outillages analytiques encore présent");
  assert.ok(!source.includes("Équipements analytiques"), "Libellé équipements analytiques encore présent");

  const render = handlebars.compile(source);
  const html = render({
    presentation_generale: {
      cabinet: { nom_court: "Tamkeen" },
      entreprise: {
        nom: "Hôtel Atlas SARL",
        representant_legal: "Karim Bennani (Gérant)",
        representant_telephone: "0661223344",
        representant_email: "karim@hotelatlas.ma",
        branche_activite: "Hébergement et restauration — Établissements d'hébergement touristique classés",
      },
      projet: {
        description: "Extension et modernisation d'un établissement hôtelier classé.",
        branche_activite: "Hébergement et restauration — Établissements d'hébergement touristique classés",
        mode_financement: "Mixte : Fonds propres (35%) / Crédit bancaire (65%)",
        part_apport: "35% (1 400 000 MAD)",
        banque_partenaire: "Banque Populaire (BCP)",
      },
    },
    programme_investissement: { total_mad: 4000000, rubriques: {}, planning: {} },
    cpc: {},
    impacts_socio_economiques: {},
  });

  assert.ok(html.includes("Karim Bennani (Gérant)"), "Nom représentant manquant");
  assert.ok(html.includes("Tél : 0661223344"), "Téléphone représentant manquant");
  assert.ok(html.includes("Email : karim@hotelatlas.ma"), "Email représentant manquant");
  assert.ok(html.includes("Part d'apport en fonds propres"), "Rubrique part d'apport manquante");
  assert.ok(html.includes("35% (1 400 000 MAD)"), "Valeur part d'apport manquante");
  assert.ok(html.includes("Établissements d&#x27;hébergement touristique classés") || html.includes("Établissements d'hébergement touristique classés"));
});

runTest("normalizeCapitalSocial supprime le doublon MAD/DH et formatFinancialDataForPdf formate les montants", () => {
  assert.strictEqual(normalizeCapitalSocial("100 000,00 MAD"), "100 000");
  assert.strictEqual(normalizeCapitalSocial("250000 DH"), "250 000");
  assert.strictEqual(normalizeCapitalSocial("100 000,50 MAD"), "100 000,5");
  assert.strictEqual(formatDisplayNumber(489400011), "489 400 011");
  assert.strictEqual(formatDisplayNumber(-98232553.14), "-98 232 553,14");
  assert.strictEqual(formatDisplayNumber(0), "0");

  const tpl = {
    programme_investissement: {
      total_mad: 489400011,
      rubriques: { equipements: 444444444, frais_etudes: 44424 },
      planning: { total: { 2026: 170511784 } },
    },
    cpc: { resultat_net: { 2026: -98232553.14 } },
    impacts_socio_economiques: {
      ca_global: { 2026: 166666.5, total: 1433331.9 },
      role_regional: "Création de 8 emplois directs",
    },
  };
  formatFinancialDataForPdf(tpl);
  assert.strictEqual(tpl.programme_investissement.total_mad, "489 400 011");
  assert.strictEqual(tpl.programme_investissement.rubriques.equipements, "444 444 444");
  assert.strictEqual(tpl.programme_investissement.planning.total[2026], "170 511 784");
  assert.strictEqual(tpl.cpc.resultat_net[2026], "-98 232 553,14");
  assert.strictEqual(tpl.impacts_socio_economiques.ca_global[2026], "166 666,5");
  assert.strictEqual(tpl.impacts_socio_economiques.role_regional, "Création de 8 emplois directs");
});

runTest("buildHistoricalCaSummary filtre dynamiquement les années selon date_creation (#5)", () => {
  // Cas 1 : Entreprise créée le 29/07/2025 (comme dans le test réel) -> exclut 2023 et 2024
  const created2025 = buildHistoricalCaSummary({
    dateCreation: "29/07/2025",
    caHistorique: { ca_2023: "Non renseigné", ca_2024: "44 444", ca_2025: "34 444" },
    preferExisting: true,
    referenceYear: 2026,
  });
  assert.deepStrictEqual(created2025.years, [2025]);
  assert.strictEqual(created2025.display, "2025 : 34 444 MAD");
  assert.strictEqual(created2025.caHistorique.ca_2023, undefined);
  assert.strictEqual(created2025.caHistorique.ca_2024, undefined);

  // Cas 2 : Entreprise nouvellement créée en 2026 / en cours de création
  const created2026 = buildHistoricalCaSummary({
    dateCreation: "En cours de création",
    anneeCreation: "en-cours-creation",
    testChiffreAffaires: { chiffreAffaire2026: 0 },
    referenceYear: 2026,
  });
  assert.strictEqual(created2026.isNewCompany, true);
  assert.strictEqual(
    created2026.display,
    "Entreprise nouvellement créée — aucun exercice antérieur clôturé"
  );

  // Cas 3 : Entreprise créée en 2024 -> 2024 et 2025 uniquement, sans décaler 2024 dans 2025
  const created2024 = buildHistoricalCaSummary({
    dateCreation: "15/03/2024",
    testChiffreAffaires: { chiffreAffaire2024: 800000 },
    referenceYear: 2026,
  });
  assert.deepStrictEqual(created2024.years, [2024, 2025]);
  assert.strictEqual(created2024.display, "2024 : 800 000 MAD | 2025 : Non renseigné");

  // Cas 4 : Entreprise créée en 2020 -> 3 derniers exercices clôturés (2023, 2024, 2025)
  const created2020 = buildHistoricalCaSummary({
    dateCreation: "10/01/2020",
    testChiffreAffaires: {
      chiffreAffaire2023: 1000000,
      chiffreAffaire2024: 1500000,
      chiffreAffaire2025: 2000000,
    },
    referenceYear: 2026,
  });
  assert.strictEqual(
    created2020.display,
    "2023 : 1 000 000 MAD | 2024 : 1 500 000 MAD | 2025 : 2 000 000 MAD"
  );
});

runTest("resolveIsActivitePrioritaire détermine automatiquement la prime prioritaire selon la branche (#11)", () => {
  // Branches prioritaires (par code et par libellé)
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "HOTEL-1", secteurCode: "HOTEL" }), true);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "MANUF-19", secteurCode: "MANUF" }), true);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "EAU-1", secteurCode: "EAU" }), true);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "Fabrication de meubles" }), true);

  // Branches non prioritaires (doivent retourner false même si le client tente d'activer la prime)
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "EXTRAC-1", secteurCode: "EXTRAC" }), false);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "ELEC-1", secteurCode: "ELEC" }), false);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "SCIENT-1", secteurCode: "SCIENT" }), false);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "AUTRES-1", secteurCode: "AUTRES" }), false);
  assert.strictEqual(resolveIsActivitePrioritaire({ brancheCode: "INCONNU-99", secteurCode: "AUTRES" }), false);
});

runTest("Template PDF masque Emplois indirects si 0 et l'affiche si > 0 (#6 Option 1)", () => {
  const tplPath = path.join(__dirname, "..", "templates", "rapport_investissement.hbs");
  const render = handlebars.compile(fs.readFileSync(tplPath, "utf-8"));

  const baseData = {
    presentation_generale: { cabinet: { nom_court: "Tamkeen" }, entreprise: {}, projet: {} },
    programme_investissement: { rubriques: {}, planning: {} },
    cpc: {},
  };

  const htmlHidden = render({
    ...baseData,
    impacts_socio_economiques: {
      emplois_directs: 8,
      emplois_indirects: "0",
      has_emplois_indirects: false,
      directs: { 2026: 3, total: 8 },
      indirects: { 2026: 0, total: 0 },
      effectif_cumule: { 2026: 3, total: 8 },
    },
  });
  assert.ok(!htmlHidden.includes("Emplois indirects à créer"), "La ligne indirects doit être masquée quand has_emplois_indirects=false");

  const htmlShown = render({
    ...baseData,
    impacts_socio_economiques: {
      emplois_directs: 8,
      emplois_indirects: 4,
      has_emplois_indirects: true,
      directs: { 2026: 3, total: 8 },
      indirects: { 2026: 2, total: 4 },
      effectif_cumule: { 2026: 3, total: 8 },
    },
  });
  assert.ok(htmlShown.includes("Emplois indirects à créer"), "La ligne indirects doit s'afficher quand has_emplois_indirects=true");
});

console.log("\n=======================================================");
console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
console.log("=======================================================\n");

if (passedTests !== totalTests) {
  process.exit(1);
}
