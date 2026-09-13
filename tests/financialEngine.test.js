/**
 * Test Unitaire Autonome : Moteur Financier Déterministe
 * Commande d'exécution : node tests/financialEngine.test.js
 */

const assert = require("assert");
const {
  calculateFinancialPlan,
  determineZone,
  calculateTerritorialRate,
  calculateSectorRate,
  calculateEcoBonus,
  DEFAULT_CNSS_RATE,
} = require("../services/financialEngineService");

let totalTests = 0;
let passedTests = 0;

function runTest(testName, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ ${testName}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${testName}`);
    console.error(`    ${err.message}`);
    throw err;
  }
}

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DU MOTEUR FINANCIER DÉTERMINISTE");
console.log("=======================================================\n");

// --- TEST 1 : Scénario Principal Spécifié dans le Cahier des Charges ---
runTest("1. Scénario Principal Casablanca (Zone A, IND-AUTO, Eco-transition, CAPEX 1M)", () => {
  const inputs = {
    region_id: "Casablanca-Settat",
    province_id: "Casablanca",
    adresse_projet: "Zone Industrielle Ain Sebaa",
    gps_coordinates: "33.6000, -7.5300",
    regime_foncier: "ACQUISITION",
    nature_projet: "CREATION",
    secteur_activite: "IND-AUTO",
    emplois_directs: 10,
    is_eco_transition: true,
    banque_partenaire: "Attijariwafa bank",
    capex_etudes: 0,
    capex_foncier: 0,
    capex_immeuble: 0,
    capex_amenagement: 400000,
    capex_materiel: 600000,
    capex_divers: 0,
    mode_financement: "100_FONDS_PROPRES",
    annee_demarrage: 2026,
    ca_cible_croisiere: 2000000,
    profil_montee_charge: "STANDARD",
    ratio_cogs: 25,
    salaire_moyen_brut: 7000,
    part_export: 15,
  };

  const result = calculateFinancialPlan(inputs);

  // 1.1 Vérification de la détection de Zone
  assert.strictEqual(result.synthese_primes.zone, "ZONE_A", "Casablanca doit être en ZONE_A");
  assert.strictEqual(result.synthese_primes.taux_territoriale, 0.10, "Zone A doit donner 10% de prime territoriale");

  // 1.2 Vérification de la prime sectorielle
  assert.strictEqual(result.synthese_primes.taux_sectorielle, 0.05, "IND-AUTO doit donner 5% de prime sectorielle");

  // 1.3 Vérification du bonus écologique
  assert.strictEqual(result.synthese_primes.bonus_ecologique, 0.03, "is_eco_transition doit donner 3% de bonus écologique");

  // 1.4 Vérification du Taux Global (18%) et Montant Estimé (180 000 MAD)
  assert.strictEqual(result.synthese_primes.taux_global, 0.18, "Le taux global doit être exactement de 18% (0.18)");
  assert.strictEqual(result.synthese_primes.total_capex_ht, 1000000, "Le total CAPEX doit être de 1 000 000 MAD");
  assert.strictEqual(result.synthese_primes.montant_subvention_estime, 180000, "Le montant de prime estimé doit être de 180 000 MAD");

  // 1.5 Vérification des charges de personnel avec coefficient patronal CNSS 1.2109
  // 10 salariés * (7000 * 12) * 1.2109 = 840 000 * 1.2109 = 1 017 156 MAD
  const expectedPersonnelAnnual = 1017156;
  for (let year = 2026; year <= 2031; year++) {
    const yStr = String(year);
    assert.strictEqual(
      result.cpc.personnel[yStr],
      expectedPersonnelAnnual,
      `Les charges de personnel de l'année ${year} doivent être exactement de ${expectedPersonnelAnnual} MAD`
    );
  }

  // 1.6 Vérification de la montée en charge du CA (STANDARD : 20%, 70%, 85%, 100%, 100%, 100%)
  assert.strictEqual(result.cpc.ca["2026"], 400000, "CA 2026 (20%) = 400 000 MAD");
  assert.strictEqual(result.cpc.ca["2027"], 1400000, "CA 2027 (70%) = 1 400 000 MAD");
  assert.strictEqual(result.cpc.ca["2028"], 1700000, "CA 2028 (85%) = 1 700 000 MAD");
  assert.strictEqual(result.cpc.ca["2029"], 2000000, "CA 2029 (100%) = 2 000 000 MAD");
  assert.strictEqual(result.cpc.ca["2030"], 2000000, "CA 2030 (100%) = 2 000 000 MAD");
  assert.strictEqual(result.cpc.ca["2031"], 2000000, "CA 2031 (100%) = 2 000 000 MAD");

  // 1.7 Vérification des achats (ratio 25%)
  assert.strictEqual(result.cpc.achats["2026"], 100000, "Achats 2026 (25%) = 100 000 MAD");
  assert.strictEqual(result.cpc.achats["2029"], 500000, "Achats 2029 (25%) = 500 000 MAD");

  // 1.8 Vérification des charges externes (8% CA, sans loyer car ACQUISITION)
  assert.strictEqual(result.cpc.charges_externes["2026"], 32000, "Charges externes 2026 = 8% de 400 000 = 32 000 MAD");
  assert.strictEqual(result.cpc.charges_externes["2029"], 160000, "Charges externes 2029 = 8% de 2 000 000 = 160 000 MAD");

  // 1.9 Dotations aux amortissements (sur 5 ans pour 400 000 + 600 000 = 1 000 000 -> 200 000/an pendant 5 ans, 0 la 6ème année)
  for (let year = 2026; year <= 2030; year++) {
    assert.strictEqual(result.cpc.dotations_exploitation[String(year)], 200000, `Dotation ${year} = 200 000 MAD`);
  }
  assert.strictEqual(result.cpc.dotations_exploitation["2031"], 0, "Dotation 2031 (6ème année) doit être 0 MAD");

  // 1.10 Vérification de la cohérence du REX et du Résultat Net
  // En 2029 : CA = 2 000 000
  // Charges = Achats (500 000) + Charges Ext (160 000) + Personnel (1 017 156) + Dotation (200 000) = 1 877 156 MAD
  // REX = 2 000 000 - 1 877 156 = 122 844 MAD
  // IS 20% = 122 844 * 0.20 = 24 568.80 MAD
  // Résultat Net = 122 844 - 24 568.80 = 98 275.20 MAD
  assert.strictEqual(result.cpc.total_charges_exploitation["2029"], 1877156, "Total charges 2029 = 1 877 156 MAD");
  assert.strictEqual(result.cpc.resultat_exploitation["2029"], 122844, "REX 2029 = 122 844 MAD");
  assert.strictEqual(result.cpc.impots_resultats["2029"], 24568.8, "Impôts 2029 = 24 568.80 MAD");
  assert.strictEqual(result.cpc.resultat_net["2029"], 98275.2, "Résultat Net 2029 = 98 275.20 MAD");

  // 1.11 Impacts socio-économiques
  assert.strictEqual(result.impacts_socio_economiques.emplois_directs, 10);
  assert.strictEqual(result.impacts_socio_economiques.emplois_indirects, 20);
  assert.strictEqual(result.impacts_socio_economiques.ca_global.total, 9500000); // 400k+1.4M+1.7M+2M+2M+2M = 9.5M
  assert.strictEqual(result.impacts_socio_economiques.directs.total, 10);
  assert.strictEqual(result.impacts_socio_economiques.indirects.total, 20);
  assert.strictEqual(result.impacts_socio_economiques.effectif_cumule.total, 10);
});

// --- TEST 2 : Zone B (Settat dans Casablanca-Settat, Oujda dans Oriental) ---
runTest("2. Régions et Provinces : Détection Zone B (15%)", () => {
  // Settat (dans Casablanca-Settat) -> Zone B (15%)
  const zoneSettat = determineZone("Casablanca-Settat", "Settat");
  assert.strictEqual(zoneSettat, "ZONE_B", "Settat doit être en ZONE_B");
  assert.strictEqual(calculateTerritorialRate(zoneSettat), 0.15);

  // Oujda (Oriental) -> Zone B (15%)
  const zoneOujda = determineZone("Oriental", "Oujda-Angad");
  assert.strictEqual(zoneOujda, "ZONE_B", "Oujda doit être en ZONE_B");
  assert.strictEqual(calculateTerritorialRate(zoneOujda), 0.15);

  // Dakhla -> Zone B (15%)
  const zoneDakhla = determineZone("Dakhla-Oued Ed-Dahab", "Oued Ed-Dahab");
  assert.strictEqual(zoneDakhla, "ZONE_B", "Dakhla doit être en ZONE_B");

  // Tanger -> Zone A (10%)
  const zoneTanger = determineZone("Tanger-Tétouan-Al Hoceïma", "Tanger-Assilah");
  assert.strictEqual(zoneTanger, "ZONE_A", "Tanger-Assilah doit être en ZONE_A");
});

// --- TEST 3 : Secteurs d'activité éligibles et libellés texte ---
runTest("3. Éligibilité de la prime sectorielle (codes & libellés texte)", () => {
  assert.strictEqual(calculateSectorRate("IND-AUTO"), 0.05);
  assert.strictEqual(calculateSectorRate("AGRO-ALIM"), 0.05);
  assert.strictEqual(calculateSectorRate("TECH-OFFSH"), 0.05);
  assert.strictEqual(calculateSectorRate("AUTRE-SERV"), 0);
  assert.strictEqual(calculateSectorRate("COMMERCE"), 0);

  // Libellés textuels reconnus
  assert.strictEqual(calculateSectorRate("Industrie Automobile & Équipementiers"), 0.05);
  assert.strictEqual(calculateSectorRate("Agroalimentaire & Transformation agricole"), 0.05);
  assert.strictEqual(calculateSectorRate("Services de Restauration et Commerce"), 0);
});

// --- TEST 4 : Financement Mixte avec dette et charges financières ---
runTest("4. Financement MIXTE & Calcul des charges financières", () => {
  const inputs = {
    region_id: "Fès-Meknès",
    province_id: "Fès",
    nature_projet: "EXTENSION",
    secteur_activite: "AGRO-ALIM",
    emplois_directs: 5,
    is_eco_transition: false,
    capex_materiel: 500000,
    mode_financement: "MIXTE",
    montant_dette: 300000, // Dette de 300 000 MAD
    dette_taux: 6.0,       // 6% par an
    dette_duree: 5,        // 5 ans
    annee_demarrage: 2026,
    ca_cible_croisiere: 1000000,
    profil_montee_charge: "RAPIDE",
    salaire_moyen_brut: 5000,
  };

  const result = calculateFinancialPlan(inputs);

  assert.strictEqual(result.programme_investissement.financement.montant_dette, 300000);
  assert.strictEqual(result.programme_investissement.financement.apport_fonds_propres, 200000);

  // Intérêts simples annuels : 300 000 * 6% = 18 000 MAD pour les 5 premières années, 0 la 6ème
  for (let year = 2026; year <= 2030; year++) {
    assert.strictEqual(result.cpc.charges_financieres[String(year)], 18000, `Charges fin ${year} = 18 000 MAD`);
  }
  assert.strictEqual(result.cpc.charges_financieres["2031"], 0, "Charges fin 2031 (6ème année) = 0 MAD");
});

// --- TEST 5 : Personnalisation via math_config ---
runTest("5. Surcharge personnalisée via math_config", () => {
  const customConfig = {
    cnss_rate: 1.25, // Forcé à 25%
    primes: {
      territoriale_zone_a: 0.12,
      territoriale_zone_b: 0.18,
      sectorielle: 0.07,
      ecologique: 0.04,
    },
    profils_croissance: {
      STANDARD: [0.30, 0.60, 0.80, 1.0, 1.0, 1.0],
    },
  };

  const inputs = {
    region_id: "Casablanca-Settat",
    province_id: "Casablanca",
    secteur_activite: "IND-AUTO",
    is_eco_transition: true,
    capex_materiel: 1000000,
    annee_demarrage: 2026,
    ca_cible_croisiere: 1000000,
    profil_montee_charge: "STANDARD",
    emplois_directs: 2,
    salaire_moyen_brut: 6000,
  };

  const result = calculateFinancialPlan(inputs, customConfig);

  // 12% + 7% + 4% = 23%
  assert.strictEqual(result.synthese_primes.taux_territoriale, 0.12);
  assert.strictEqual(result.synthese_primes.taux_sectorielle, 0.07);
  assert.strictEqual(result.synthese_primes.bonus_ecologique, 0.04);
  assert.strictEqual(result.synthese_primes.taux_global, 0.23);
  assert.strictEqual(result.synthese_primes.montant_subvention_estime, 230000);

  // CNSS custom : 2 * 6000 * 12 * 1.25 = 144 000 * 1.25 = 180 000 MAD
  assert.strictEqual(result.cpc.personnel["2026"], 180000);

  // Profil custom : 30% An 1 = 300 000 MAD
  assert.strictEqual(result.cpc.ca["2026"], 300000);
});

console.log("\n=======================================================");
console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (100% SUCCÈS)`);
console.log("=======================================================\n");
