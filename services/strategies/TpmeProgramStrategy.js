/**
 * Service Moteur Financier Déterministe & Projections Financières
 * Basé sur les spécifications :
 * - Specifications_Techniques_Developpeur_Listes_Deroulantes.md
 * - GUIDE DE DÉVELOPPEMENT — FORMULAIRE CLIENT INITIAL (VOLET 2).md
 */

// Constantes par défaut
const DEFAULT_PRIME_TERRITORIALE_ZONE_A = 0.10; // 10%
const DEFAULT_PRIME_TERRITORIALE_ZONE_B = 0.15; // 15%
const DEFAULT_PRIME_EMPLOI_MIN = 0.05;
const DEFAULT_PRIME_EMPLOI_MID = 0.07;
const DEFAULT_PRIME_EMPLOI_MAX = 0.10;
const DEFAULT_PRIME_PRIORITAIRE = 0.10;
const DEFAULT_CNSS_RATE = 1.2109;               // 21.09% charges patronales
const DEFAULT_IS_RATE = 0.20;                   // 20% Impôt sur les Sociétés

const DEFAULT_PROFILES = {
  STANDARD: [0.20, 0.70, 0.85, 1.0, 1.0, 1.0],
  PRUDENT: [0.15, 0.50, 0.75, 0.90, 1.0, 1.0],
  RAPIDE: [0.40, 0.80, 1.0, 1.0, 1.0, 1.0],
};

// Secteurs prioritaires éligibles à la prime sectorielle de 5%




/**
 * Normalise une chaîne de caractères (suppression accents, mise en minuscule, suppression caractères spéciaux)
 */
function normalizeString(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Détermine la Zone (ZONE_A, ZONE_B, HORS_ZONE)
 */
function determineZone(region, province) {
  const normProvince = normalizeString(province);
  if (!normProvince) return 'ZONE_B';

  const zoneA = [
    'tetouan', 'larache', 'm\'diq-fnideq', 'ouezzane', 'chefchaouen',
    'nador', 'berkane', 'sefrou', 'boulemane', 'taza', 'fes', 'meknes', 'el hajeb', 'ifrane',
    'khemisset', 'sidi kacem', 'sale', 'beni mellal', 'khenifra', 'khouribga', 'fquih ben salah',
    'sidi bennour', 'safi', 'youssoufia', 'al haouz', 'el kelaa des sraghna', 'essaouira', 'rehamna', 'chichaoua',
    'ouarzazate', 'taroudant', 'chtouka-ait baha', 'inezgane-ait melloul', 'laayoune', 'oued ed-dahab',
    // keywords
    'm\'diq', 'kelaa', 'chtouka'
  ];

  const horsZone = [
    'tanger', 'assilah', 'fahs-anjra', 'fahs',
    'rabat', 'skhirat', 'temara', 'kenitra', 'sidi slimane',
    'casablanca', 'nouaceur', 'mediouna', 'mohammedia', 'berrechid', 'benslimane', 'settat', 'el jadida',
    'marrakech', 'agadir'
  ];

  for (const hz of horsZone) {
    if (normProvince.includes(normalizeString(hz))) return 'HORS_ZONE';
  }
  for (const za of zoneA) {
    if (normProvince.includes(normalizeString(za))) return 'ZONE_A';
  }
  return 'ZONE_B';
}

function calculateTerritorialRate(zone) {
  if (zone === 'ZONE_A') return 0.10;
  if (zone === 'ZONE_B') return 0.15;
  return 0;
}

function calculateEmploiRate(emploisDirects, totalCapex) {
  if (!totalCapex || totalCapex <= 0) return 0;
  const ratio = (emploisDirects / totalCapex) * 1000000;
  if (ratio >= 2 && ratio <= 5) return 0.05;
  if (ratio > 5 && ratio <= 10) return 0.07;
  if (ratio > 10) return 0.10;
  return 0;
}

function calculatePrioritaireRate(isPrioritaire) {
  return isPrioritaire ? 0.10 : 0;
}

/**
 * Arrondi financier standard à 2 décimales
 */
function round2(val) {
  if (isNaN(val) || !isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Moteur financier principal : exécute les calculs CAPEX, Primes, CPC et Impacts
 * 
 * @param {object} stepperInputs Données saisies dans le stepper client
 * @param {object} [mathConfig] Configuration optionnelle des formules issue de Program
 * @returns {object} { programme_investissement, cpc, impacts_socio_economiques, synthese_primes }
 */
function calculateFinancialPlan(stepperInputs = {}, mathConfig = null) {
  const inputs = stepperInputs || {};

  // 1. Détermination de la prime territoriale
  const zone = determineZone(inputs.region_id, inputs.province_id);
  const tauxTerritoriale = calculateTerritorialRate(zone);

  // 2. Calcul des CAPEX (nécessaire pour prime emploi)
  const etudes = round2(parseFloat(inputs.capex_etudes) || 0);
  const foncier = round2(parseFloat(inputs.capex_foncier) || 0);
  const immeuble = round2(parseFloat(inputs.capex_immeuble) || 0);
  const infrastructures = round2(parseFloat(inputs.capex_infrastructures) || 0);
  const amenagement = round2(parseFloat(inputs.capex_amenagement) || 0);
  const materiel = round2(parseFloat(inputs.capex_materiel) || 0);
  const divers = round2(parseFloat(inputs.capex_divers) || 0);

  const foncierEffectif = inputs.regime_foncier === 'LOCATION' ? 0 : foncier;
  const totalCapex = round2(
    etudes + foncierEffectif + immeuble + infrastructures + amenagement + materiel + divers
  );

  // 3. Prime emploi
  const emploisDirects = parseInt(inputs.emplois_directs, 10) || 0;
  const tauxEmploi = calculateEmploiRate(emploisDirects, totalCapex);

  // 4. Prime activité prioritaire
  // Attention: l'input is_activite_prioritaire doit être boolean
  const isPrioritaire = inputs.is_activite_prioritaire === true || inputs.is_activite_prioritaire === 'true' || inputs.is_activite_prioritaire === 1 || inputs.is_activite_prioritaire === '1';
  const tauxPrioritaire = calculatePrioritaireRate(isPrioritaire);

  // 5. Taux global estimé
  const tauxGlobal = round2(tauxTerritoriale + tauxEmploi + tauxPrioritaire);
  const montantSubvention = round2(totalCapex * tauxGlobal);

  // 6. Financement
  const modeFinancement = inputs.mode_financement === 'MIXTE' ? 'MIXTE' : '100_FONDS_PROPRES';
  let dette = 0;
  let partFondsPropres = 100;

  if (modeFinancement === 'MIXTE') {
    const montantDetteInput = parseFloat(inputs.montant_dette) || 0;
    partFondsPropres = inputs.part_fonds_propres !== undefined && inputs.part_fonds_propres !== null
      ? parseFloat(inputs.part_fonds_propres)
      : 100;

    if (montantDetteInput > 0) {
      dette = round2(montantDetteInput);
      if (totalCapex > 0) {
        partFondsPropres = round2(((totalCapex - dette) / totalCapex) * 100);
      }
    } else {
      dette = round2(totalCapex * (1 - (partFondsPropres / 100)));
    }
  }

  const apport = round2(Math.max(0, totalCapex - dette));

  // 7. Planning d'investissement (sur 3 ans)
  const anneeDemarrage = parseInt(inputs.annee_demarrage, 10) || 2026;
  const y0 = String(anneeDemarrage);
  const y1 = String(anneeDemarrage + 1);
  const y2 = String(anneeDemarrage + 2);

  // Répartitions
  // Études : 100% An 1
  const planningEtudes = { [y0]: etudes, [y1]: 0, [y2]: 0 };

  // Foncier privé (acquisition) : 100% An 1
  const planningFoncier = { [y0]: foncierEffectif, [y1]: 0, [y2]: 0 };

  // Immeuble / Loyer : Réparti sur 3 ans
  const immTier = round2(immeuble / 3);
  const immRem = round2(immeuble - (immTier * 2));
  const planningImmeuble = { [y0]: immTier, [y1]: immTier, [y2]: immRem };

  // Infrastructures & VRD : An 1 (50%) et An 2 (50%)
  const infraHalf = round2(infrastructures / 2);
  const infraRem = round2(infrastructures - infraHalf);
  const planningInfrastructures = { [y0]: infraHalf, [y1]: infraRem, [y2]: 0 };

  // Aménagements : An 1 et An 2
  const amenHalf = round2(amenagement / 2);
  const amenRem = round2(amenagement - amenHalf);
  const planningAmenagements = { [y0]: amenHalf, [y1]: amenRem, [y2]: 0 };

  // Matériel : An 1, An 2, An 3
  const matTier = round2(materiel / 3);
  const matRem = round2(materiel - (matTier * 2));
  const planningEquipements = { [y0]: matTier, [y1]: matTier, [y2]: matRem };

  // Autres / Divers : Réparti sur 3 ans
  const divTier = round2(divers / 3);
  const divRem = round2(divers - (divTier * 2));
  const planningAutres = { [y0]: divTier, [y1]: divTier, [y2]: divRem };

  // Planning total (somme exacte de toutes les rubriques = totalCapex)
  const planningTotal = {
    [y0]: round2(
      planningEtudes[y0] +
      planningFoncier[y0] +
      planningImmeuble[y0] +
      planningInfrastructures[y0] +
      planningAmenagements[y0] +
      planningEquipements[y0] +
      planningAutres[y0]
    ),
    [y1]: round2(
      planningEtudes[y1] +
      planningFoncier[y1] +
      planningImmeuble[y1] +
      planningInfrastructures[y1] +
      planningAmenagements[y1] +
      planningEquipements[y1] +
      planningAutres[y1]
    ),
    [y2]: round2(
      planningEtudes[y2] +
      planningFoncier[y2] +
      planningImmeuble[y2] +
      planningInfrastructures[y2] +
      planningAmenagements[y2] +
      planningEquipements[y2] +
      planningAutres[y2]
    ),
  };

  const programmeInvestissement = {
    total_mad: totalCapex,
    rubriques: {
      frais_etudes: etudes,
      foncier_prive: foncierEffectif,
      foncier_loyer: immeuble,
      infrastructures: infrastructures,
      amenagements: amenagement,
      equipements: materiel,
      autres: divers,
    },
    planning: {
      frais_etudes: planningEtudes,
      foncier_prive: planningFoncier,
      bien_immeuble: planningImmeuble,
      infrastructures: planningInfrastructures,
      amenagements: planningAmenagements,
      equipements: planningEquipements,
      autres: planningAutres,
      total: planningTotal,
    },
    financement: {
      mode_financement: modeFinancement,
      total_capex: totalCapex,
      montant_dette: dette,
      apport_fonds_propres: apport,
      part_fonds_propres: partFondsPropres,
      part_dette: round2(100 - partFondsPropres),
    },
  };

  // 8. Calcul du CPC sur 6 ans (années y0 à y5)
  const profilName = (inputs.profil_montee_charge || 'STANDARD').toUpperCase();
  const coeffs = mathConfig?.profils_croissance?.[profilName]
    || DEFAULT_PROFILES[profilName]
    || DEFAULT_PROFILES.STANDARD;

  const caCible = parseFloat(inputs.ca_cible_croisiere) || 0;
  const ratioCogs = inputs.ratio_cogs !== undefined && inputs.ratio_cogs !== null
    ? parseFloat(inputs.ratio_cogs)
    : 25;

  const salaireMoyenBrut = parseFloat(inputs.salaire_moyen_brut) || 0;
  const cnssRate = typeof mathConfig?.cnss_rate === 'number'
    ? mathConfig.cnss_rate
    : DEFAULT_CNSS_RATE;

  const isLocation = inputs.regime_foncier === 'LOCATION';
  const loyerAnnuel = isLocation ? round2(immeuble / 3) : 0;

  // Dotations aux amortissements :
  // - Matériel & aménagements : linéaire sur 5 ans (20%/an)
  // - Infrastructures & VRD : linéaire sur 10 ans (10%/an, CGNC)
  const assietteAmortissable = round2(materiel + amenagement);
  const dotationAnnuelle5Ans = round2(assietteAmortissable / 5);
  const dotationInfra10Ans = round2(infrastructures / 10);

  const detteTaux = parseFloat(inputs.dette_taux) || 0;
  const detteDuree = parseInt(inputs.dette_duree, 10) || 0;

  // Objets CPC sur 6 ans
  const cpcVentes = {};
  const cpcCa = {};
  const cpcAchats = {};
  const cpcChargesExternes = {};
  const cpcPersonnel = {};
  const cpcDotations = {};
  const cpcTotalCharges = {};
  const cpcRex = {};
  const cpcChargesFin = {};
  const cpcResultatCourant = {};
  const cpcResultatAvantImpots = {};
  const cpcImpots = {};
  const cpcResultatNet = {};

  // Impacts socio-économiques
  const caGlobal = {};
  const caLie = {};
  const caExport = {};
  const vaGlobale = {};
  const vaLiee = {};
  const directsProgression = {};
  const indirectsProgression = {};
  const effectifCumule = {};

  const partExport = parseFloat(inputs.part_export) || 0;

  // Répartition de création d'emplois directs sur 3 ans (40% An 1, 40% An 2, 20% An 3 ; si 1 emploi -> An 1)
  const dAn1 = emploisDirects === 1 ? 1 : Math.round(emploisDirects * 0.4);
  const dAn2 = emploisDirects === 1 ? 0 : Math.round(emploisDirects * 0.4);
  const dAn3 = Math.max(0, emploisDirects - dAn1 - dAn2);

  // Emplois indirects : ne jamais doubler automatiquement les emplois directs (× 2 supprimé).
  // Reste à 0 par défaut sauf saisie explicite décidée par le cabinet (inputs.emplois_indirects > 0).
  const emploisIndirects = Math.max(0, parseInt(inputs.emplois_indirects, 10) || 0);
  const indAn1 = emploisIndirects === 1 ? 1 : Math.round(emploisIndirects * 0.4);
  const indAn2 = emploisIndirects === 1 ? 0 : Math.round(emploisIndirects * 0.4);
  const indAn3 = Math.max(0, emploisIndirects - indAn1 - indAn2);

  let cumulHeadcount = 0;

  for (let i = 0; i < 6; i++) {
    const yearKey = String(anneeDemarrage + i);
    const coeff = coeffs[i] !== undefined ? coeffs[i] : 1.0;

    // Ventes et CA
    const caYear = round2(caCible * coeff);
    cpcVentes[yearKey] = caYear;
    cpcCa[yearKey] = caYear;

    // Achats consommés
    const achatsYear = round2(caYear * (ratioCogs / 100));
    cpcAchats[yearKey] = achatsYear;

    // Charges de personnel (emplois_directs * salaire_moyen_brut * 12 * cnss_rate)
    const personnelYear = round2(emploisDirects * (salaireMoyenBrut * 12) * cnssRate);
    cpcPersonnel[yearKey] = personnelYear;

    // Charges externes (8% du CA + loyer annuel si LOCATION)
    const chargesExtYear = round2((0.08 * caYear) + loyerAnnuel);
    cpcChargesExternes[yearKey] = chargesExtYear;

    // Dotations d'exploitation : 5 premières années (matériel/aménagement) + 10 ans (infrastructures)
    const dotationsYear = round2((i < 5 ? dotationAnnuelle5Ans : 0) + dotationInfra10Ans);
    cpcDotations[yearKey] = dotationsYear;

    // Total charges d'exploitation
    const totalChargesYear = round2(achatsYear + chargesExtYear + personnelYear + dotationsYear);
    cpcTotalCharges[yearKey] = totalChargesYear;

    // Résultat d'exploitation (REX = CA - Total charges)
    const rexYear = round2(caYear - totalChargesYear);
    cpcRex[yearKey] = rexYear;

    // Charges financières (intérêts simples si dette > 0 sur dette_duree avec dette_taux)
    const chargesFinYear = (dette > 0 && detteTaux > 0 && i < detteDuree)
      ? round2(dette * (detteTaux / 100))
      : 0;
    cpcChargesFin[yearKey] = chargesFinYear;

    // Résultat courant (REX - charges financières)
    const rCourantYear = round2(rexYear - chargesFinYear);
    cpcResultatCourant[yearKey] = rCourantYear;

    // Résultat avant impôts = résultat courant
    const rAvantImpotsYear = rCourantYear;
    cpcResultatAvantImpots[yearKey] = rAvantImpotsYear;

    // Impôt sur les résultats (20% si positif, 0 sinon)
    const impotsYear = rAvantImpotsYear > 0 ? round2(rAvantImpotsYear * DEFAULT_IS_RATE) : 0;
    cpcImpots[yearKey] = impotsYear;

    // Résultat Net
    const rNetYear = round2(rAvantImpotsYear - impotsYear);
    cpcResultatNet[yearKey] = rNetYear;

    // Impacts socio-économiques pour l'année
    caGlobal[yearKey] = caYear;
    caLie[yearKey] = caYear;
    caExport[yearKey] = round2(caYear * (partExport / 100));

    // Valeur Ajoutée (VA = CA - Achats - Charges externes)
    const vaYear = round2(caYear - achatsYear - chargesExtYear);
    vaGlobale[yearKey] = vaYear;
    vaLiee[yearKey] = vaYear;

    // Emplois créés
    let dCreated = 0;
    let indCreated = 0;
    if (i === 0) {
      dCreated = dAn1;
      indCreated = indAn1;
    } else if (i === 1) {
      dCreated = dAn2;
      indCreated = indAn2;
    } else if (i === 2) {
      dCreated = dAn3;
      indCreated = indAn3;
    }

    directsProgression[yearKey] = dCreated;
    indirectsProgression[yearKey] = indCreated;

    cumulHeadcount += dCreated;
    effectifCumule[yearKey] = cumulHeadcount;
  }

  // Totaux 6 ans pour les impacts socio-économiques
  const sum6 = (obj) => round2(Object.values(obj).reduce((acc, val) => acc + (parseFloat(val) || 0), 0));

  caGlobal.total = sum6(caGlobal);
  caLie.total = sum6(caLie);
  caExport.total = sum6(caExport);
  vaGlobale.total = sum6(vaGlobale);
  vaLiee.total = sum6(vaLiee);
  directsProgression.total = emploisDirects;
  indirectsProgression.total = emploisIndirects;
  effectifCumule.total = emploisDirects;

  const impactsSocioEconomiques = {
    emplois_directs: emploisDirects,
    emplois_indirects: emploisIndirects,
    has_emplois_indirects: emploisIndirects > 0,
    role_regional: inputs.role_regional || `Création de ${emploisDirects} emplois directs et dynamisation de l'écosystème local en ${zone === 'ZONE_A' ? 'Zone A' : 'Zone B'}.`,
    role_balance_commerciale: inputs.role_balance_commerciale || (partExport > 0
      ? `Contribution à la balance commerciale avec une part d'exportation de ${partExport}% du chiffre d'affaires prévisionnel.`
      : "Substitution aux importations et valorisation de la production industrielle marocaine."),
    ca_global: caGlobal,
    ca_lie: caLie,
    ca_export: caExport,
    va_globale: vaGlobale,
    va_liee: vaLiee,
    directs: directsProgression,
    indirects: indirectsProgression,
    effectif_cumule: effectifCumule,
  };

  const cpc = {
    ventes: cpcVentes,
    ca: cpcCa,
    achats: cpcAchats,
    charges_externes: cpcChargesExternes,
    personnel: cpcPersonnel,
    dotations_exploitation: cpcDotations,
    total_charges_exploitation: cpcTotalCharges,
    resultat_exploitation: cpcRex,
    charges_financieres: cpcChargesFin,
    resultat_courant: cpcResultatCourant,
    resultat_avant_impots: cpcResultatAvantImpots,
    impots_resultats: cpcImpots,
    resultat_net: cpcResultatNet,
  };

  const synthesePrimes = {
    zone,
    taux_territoriale: tauxTerritoriale,
    taux_emploi: tauxEmploi,
    taux_prioritaire: tauxPrioritaire,
    taux_global: tauxGlobal,
    total_capex_ht: totalCapex,
    montant_subvention_estime: montantSubvention,
  };

  return {
    programme_investissement: programmeInvestissement,
    cpc,
    impacts_socio_economiques: impactsSocioEconomiques,
    synthese_primes: synthesePrimes,
  };
}

module.exports = {
  calculateFinancialPlan,
  calculateFinancials: calculateFinancialPlan,
  calculateCompleteProjections: calculateFinancialPlan,
  determineZone,
  calculateTerritorialRate,
  calculateEmploiRate,
  calculatePrioritaireRate,
  DEFAULT_PRIME_TERRITORIALE_ZONE_A,
  DEFAULT_PRIME_TERRITORIALE_ZONE_B,
  DEFAULT_PRIME_EMPLOI_MAX,
  DEFAULT_PRIME_PRIORITAIRE,
  DEFAULT_CNSS_RATE,
  DEFAULT_PROFILES,
  };
