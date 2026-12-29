/**
 * Référentiel TPME officiel partagé (Charte de l'Investissement — Loi-cadre n° 03-22)
 * Synchronisé avec le frontend (tamkeen/src/components/client/stepper/tpmeReferentiels.ts).
 */

const SECTEURS_LABELS = {
  AGRI: "Agriculture, sylviculture et pêche",
  EXTRAC: "Industries extractives",
  MANUF: "Industrie manufacturière",
  ELEC: "Production et distribution d'électricité, de gaz, de vapeur et d'air conditionné",
  EAU: "Production et distribution d'eau, assainissement, gestion des déchets et dépollution",
  TRANS: "Transports et entreposage",
  HOTEL: "Hébergement et restauration",
  ARTIS: "Artisanat",
  INFO: "Information et communication",
  SCIENT: "Activités spécialisées, scientifiques et techniques",
  EDU: "Enseignement",
  SANTE: "Santé humaine et action sociale",
  ARTS: "Arts, spectacles et activités récréatives",
  AUTRES: "Autres activités de service",
  // Rétrocompatibilité anciens codes
  "IND-AUTO": "Industrie Automobile & Composants",
  "IND-AERO": "Industrie Aéronautique & Spatiale",
  "IND-ELEC": "Industrie Électrique & Électronique",
  AGRO: "Industrie Agroalimentaire & Transformation",
  TEXTILE: "Textile, Habillement & Confection",
  CHIMIE: "Industrie Chimique & Parachimique",
  PHARMA: "Industrie Pharmaceutique & Médicale",
  METALLURGIE: "Métallurgie, Mécanique & Électromécanique",
  ENERGIE: "Énergies Renouvelables & Transition Énergétique",
  DIGITAL: "Technologies de l'Information & Digitalisation",
  SERVICES: "Services Industriels & Logistique Spécialisée",
};

const BRANCHES_LIST = [
  { id: "AGRI-1", sectorCode: "AGRI", label: "Aquaculture en mer et en zone littorale", isPrioritaire: true },
  { id: "AGRI-2", sectorCode: "AGRI", label: "Aquaculture en eau douce", isPrioritaire: true },
  { id: "AGRI-3", sectorCode: "AGRI", label: "Traitement et valorisation des produits aquacoles", isPrioritaire: true },
  { id: "EXTRAC-1", sectorCode: "EXTRAC", label: "Extraction de minerais métalliques", isPrioritaire: false },
  { id: "EXTRAC-2", sectorCode: "EXTRAC", label: "Services de soutien aux industries extractives", isPrioritaire: false },
  { id: "EXTRAC-3", sectorCode: "EXTRAC", label: "Valorisation et transformation des produits miniers", isPrioritaire: false },
  { id: "MANUF-1", sectorCode: "MANUF", label: "Industries alimentaires", isPrioritaire: true },
  { id: "MANUF-2", sectorCode: "MANUF", label: "Fabrication de boissons", isPrioritaire: true },
  { id: "MANUF-3", sectorCode: "MANUF", label: "Fabrication de textiles", isPrioritaire: true },
  { id: "MANUF-4", sectorCode: "MANUF", label: "Industrie de l'habillement", isPrioritaire: true },
  { id: "MANUF-5", sectorCode: "MANUF", label: "Industrie du cuir et de la chaussure", isPrioritaire: true },
  { id: "MANUF-6", sectorCode: "MANUF", label: "Travail du bois et fabrication d'articles en bois", isPrioritaire: true },
  { id: "MANUF-7", sectorCode: "MANUF", label: "Industrie du papier et du carton", isPrioritaire: true },
  { id: "MANUF-8", sectorCode: "MANUF", label: "Imprimerie et reproduction d'enregistrements", isPrioritaire: true },
  { id: "MANUF-9", sectorCode: "MANUF", label: "Industrie chimique", isPrioritaire: true },
  { id: "MANUF-10", sectorCode: "MANUF", label: "Industrie pharmaceutique", isPrioritaire: true },
  { id: "MANUF-11", sectorCode: "MANUF", label: "Fabrication de produits en caoutchouc et en plastique", isPrioritaire: true },
  { id: "MANUF-12", sectorCode: "MANUF", label: "Fabrication d'autres produits minéraux non métalliques", isPrioritaire: true },
  { id: "MANUF-13", sectorCode: "MANUF", label: "Métallurgie", isPrioritaire: true },
  { id: "MANUF-14", sectorCode: "MANUF", label: "Fabrication de produits métalliques", isPrioritaire: true },
  { id: "MANUF-15", sectorCode: "MANUF", label: "Fabrication de produits informatiques, électroniques et optiques", isPrioritaire: true },
  { id: "MANUF-16", sectorCode: "MANUF", label: "Fabrication de produits et d'équipements électriques", isPrioritaire: true },
  { id: "MANUF-17", sectorCode: "MANUF", label: "Fabrication de machines et équipements", isPrioritaire: true },
  { id: "MANUF-18", sectorCode: "MANUF", label: "Industrie automobile", isPrioritaire: true },
  { id: "MANUF-19", sectorCode: "MANUF", label: "Fabrication de meubles", isPrioritaire: true },
  { id: "MANUF-20", sectorCode: "MANUF", label: "Autres industries manufacturières", isPrioritaire: true },
  { id: "MANUF-21", sectorCode: "MANUF", label: "Industrie des énergies renouvelables", isPrioritaire: true },
  { id: "ELEC-1", sectorCode: "ELEC", label: "Production d'électricité à base d'énergie renouvelable", isPrioritaire: false },
  { id: "EAU-1", sectorCode: "EAU", label: "Recyclage, transformation et valorisation des déchets", isPrioritaire: true },
  { id: "TRANS-1", sectorCode: "TRANS", label: "Entreposage et services auxiliaires des transports", isPrioritaire: true },
  { id: "HOTEL-1", sectorCode: "HOTEL", label: "Établissements d'hébergement touristique classés", isPrioritaire: true },
  { id: "HOTEL-2", sectorCode: "HOTEL", label: "Restauration touristique", isPrioritaire: true },
  { id: "ARTIS-1", sectorCode: "ARTIS", label: "Artisanat de production d'art et utilitaire", isPrioritaire: true },
  { id: "INFO-1", sectorCode: "INFO", label: "Services de l'information (Outsourcing, IA, Datacenters)", isPrioritaire: true },
  { id: "EDU-1", sectorCode: "EDU", label: "Formation professionnelle", isPrioritaire: true },
  { id: "ARTS-1", sectorCode: "ARTS", label: "Activités créatives, artistiques et de spectacle", isPrioritaire: true },
  { id: "ARTS-2", sectorCode: "ARTS", label: "Activités récréatives et de loisirs", isPrioritaire: true },
  { id: "SANTE-1", sectorCode: "SANTE", label: "Santé humaine et soins médicaux", isPrioritaire: true },
  { id: "SCIENT-1", sectorCode: "SCIENT", label: "Activités spécialisées, scientifiques et techniques", isPrioritaire: false },
  { id: "AUTRES-1", sectorCode: "AUTRES", label: "Autres activités et services aux entreprises", isPrioritaire: false },
];

const BRANCHES_BY_ID = Object.fromEntries(BRANCHES_LIST.map((b) => [b.id, b]));
const BRANCHES_BY_LABEL_LOWER = Object.fromEntries(
  BRANCHES_LIST.map((b) => [b.label.toLowerCase(), b])
);

const SECTEUR_TRAVAIL_TO_BRANCHE = {
  FabricationMeubles: "MANUF-19",
  IndustrieAutomobile: "MANUF-18",
  IndustrieAlimentaire: "MANUF-1",
  IndustrieBoissons: "MANUF-2",
  IndustrieTextile: "MANUF-3",
  IndustrieHabillement: "MANUF-4",
  IndustrieCuirChaussure: "MANUF-5",
  MenuiserieBois: "MANUF-6",
  PapierCarton: "MANUF-7",
  ImpressionReproduction: "MANUF-8",
  IndustrieChimique: "MANUF-9",
  IndustriePharmaceutique: "MANUF-10",
  DispositifsMedicaux: "MANUF-10",
  CaoutchoucPlastique: "MANUF-11",
  ProduitsNonMetalliques: "MANUF-12",
  ProduitsMetalliques: "MANUF-14",
  EquipementsElectroniques: "MANUF-15",
  MaterielsElectriques: "MANUF-16",
  MachinesNonClassés: "MANUF-17",
  AutresTransports: "MANUF-18",
  IndustriesTransformation: "MANUF-20",
  AutresIndustriesTransformation: "MANUF-20",
  ReparationMachines: "MANUF-20",
  EnergiesRenouvelables: "MANUF-21",
  ElectriciteRenouvelable: "MANUF-21",
  EconomieRurale: "AGRI-1",
  ExploitationForestiere: "AGRI-1",
  PecheMaritime: "AGRI-1",
  PecheCotiere: "AGRI-1",
  AquacultureMarine: "AGRI-1",
  AquacultureEauDouce: "AGRI-2",
  ValorisationProduitsAquatiques: "AGRI-3",
  IndustriesExtractives: "EXTRAC-1",
  ExtractionMinerais: "EXTRAC-1",
  SoutienExtractives: "EXTRAC-2",
  ValorisationMineraux: "EXTRAC-3",
  EnergieElectriciteGaz: "ELEC-1",
  EfficaciteEnergetique: "ELEC-1",
  EauAssainissementDechets: "EAU-1",
  DechetsDangereux: "EAU-1",
  DechetsNonDangereux: "EAU-1",
  Depollution: "EAU-1",
  TransportLogistique: "TRANS-1",
  StockageTransport: "TRANS-1",
  ServicesPostaux: "TRANS-1",
  HebergementRestauration: "HOTEL-1",
  HebergementTouristique: "HOTEL-1",
  RestaurantsTouristiques: "HOTEL-2",
  ActiviteTouristique: "HOTEL-1",
  Artisanat: "ARTIS-1",
  Informatique: "INFO-1",
  SolutionsDigitalesNTIC: "INFO-1",
  ServicesInfo: "INFO-1",
  Telecom: "INFO-1",
  ProductionAudiovisuelle: "INFO-1",
  MediasCommunication: "INFO-1",
  Diffusion: "INFO-1",
  ActivitesScientifiquesTechniques: "SCIENT-1",
  RechercheInnovation: "SCIENT-1",
  ControleTechnique: "SCIENT-1",
  ServicesTechniquesIndustrie: "SCIENT-1",
  SoutienIndustriel: "SCIENT-1",
  Education: "EDU-1",
  FormationPro: "EDU-1",
  SanteActionSociale: "SANTE-1",
  Sante: "SANTE-1",
  ArtsDivertissementSpectacles: "ARTS-1",
  ActivitesArtCulture: "ARTS-1",
  IndustriesCreativesCulturelles: "ARTS-1",
  CreationArtistique: "ARTS-1",
  ActivitesRecreatives: "ARTS-2",
  ActivitesSport: "ARTS-2",
  AutresServices: "AUTRES-1",
  ServicesPersonnes: "AUTRES-1",
  ServicesEntreprises: "AUTRES-1",
  CommerceTraditionnelEcommerce: "AUTRES-1",
};

const BANK_LABELS = {
  AWB: "Attijariwafa Bank",
  BP: "Banque Populaire (BCP)",
  BCP: "Banque Populaire (BCP)",
  BOA: "Bank of Africa (BMCE Group)",
  BMCE: "Bank of Africa (BMCE Group)",
  CDM: "Crédit du Maroc",
  SG: "Société Générale Maroc",
  SGMB: "Société Générale Maroc",
  CIH: "CIH Bank",
  BMCI: "BMCI (Groupe BNP Paribas)",
  CAM: "Crédit Agricole du Maroc",
  CFG: "CFG Bank",
  ALBARID: "Al Barid Bank",
  "AL-BARID": "Al Barid Bank",
  AUTRE: "Autre établissement / Financement propre exclusif",
};

function isBlankOrPlaceholder(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  return !s || s.toLowerCase() === "non renseigné" || s.toLowerCase() === "n/a";
}

function findBranch(codeOrLabel) {
  if (isBlankOrPlaceholder(codeOrLabel)) return null;
  const trimmed = String(codeOrLabel).trim();
  if (BRANCHES_BY_ID[trimmed]) return BRANCHES_BY_ID[trimmed];
  if (BRANCHES_BY_ID[trimmed.toUpperCase()]) return BRANCHES_BY_ID[trimmed.toUpperCase()];
  if (BRANCHES_BY_LABEL_LOWER[trimmed.toLowerCase()]) {
    return BRANCHES_BY_LABEL_LOWER[trimmed.toLowerCase()];
  }
  return null;
}

/**
 * Résout le secteur et la branche d'activité détaillés en français lisible.
 */
function resolveDetailedBranch({
  secteurCode,
  brancheCode,
  testBranche,
  testSecteur,
  pdfBranche,
} = {}) {
  let matchedBranch = findBranch(brancheCode);
  let branchLabel = matchedBranch ? matchedBranch.label : null;

  // Si brancheCode est déjà un libellé texte saisi (ex. depuis Studio)
  if (!branchLabel && !isBlankOrPlaceholder(brancheCode)) {
    const candidate = String(brancheCode).trim();
    if (!SECTEURS_LABELS[candidate]) {
      branchLabel = candidate;
    }
  }

  if (!branchLabel && !isBlankOrPlaceholder(testBranche)) {
    const fromTestBranch = findBranch(testBranche);
    if (fromTestBranch) {
      matchedBranch = fromTestBranch;
      branchLabel = fromTestBranch.label;
    } else {
      branchLabel = String(testBranche).trim();
    }
  }

  if (!branchLabel && !isBlankOrPlaceholder(testSecteur)) {
    const mappedId = SECTEUR_TRAVAIL_TO_BRANCHE[String(testSecteur).trim()];
    if (mappedId && BRANCHES_BY_ID[mappedId]) {
      matchedBranch = BRANCHES_BY_ID[mappedId];
      branchLabel = matchedBranch.label;
    } else if (SECTEURS_LABELS[String(testSecteur).trim()]) {
      branchLabel = SECTEURS_LABELS[String(testSecteur).trim()];
    }
  }

  const effectiveSectorCode =
    (!isBlankOrPlaceholder(secteurCode) ? String(secteurCode).trim() : null) ||
    matchedBranch?.sectorCode ||
    null;

  const sectorLabel = effectiveSectorCode
    ? SECTEURS_LABELS[effectiveSectorCode] || SECTEURS_LABELS[effectiveSectorCode.toUpperCase()] || null
    : null;

  if (!branchLabel && sectorLabel) {
    branchLabel = sectorLabel;
  }

  if (!branchLabel && !isBlankOrPlaceholder(pdfBranche)) {
    branchLabel = String(pdfBranche).trim();
  }

  if (!branchLabel) {
    branchLabel = "Industrie & Services";
  }

  let detailedLabel = branchLabel;
  if (
    sectorLabel &&
    sectorLabel.toLowerCase() !== branchLabel.toLowerCase() &&
    !branchLabel.toLowerCase().includes(sectorLabel.toLowerCase())
  ) {
    detailedLabel = `${sectorLabel} — ${branchLabel}`;
  }

  return {
    sectorCode: effectiveSectorCode,
    sectorLabel: sectorLabel || branchLabel,
    branchLabel,
    detailedLabel,
    isPrioritaire: matchedBranch ? matchedBranch.isPrioritaire : null,
  };
}

/**
 * Détermine automatiquement côté serveur si la branche/secteur relève des activités prioritaires TPME (+10%).
 */
function resolveIsActivitePrioritaire({ brancheCode, secteurCode } = {}) {
  const matched = findBranch(brancheCode);
  if (matched) {
    return Boolean(matched.isPrioritaire);
  }
  if (!isBlankOrPlaceholder(secteurCode)) {
    const code = String(secteurCode).trim().toUpperCase();
    const secBranches = BRANCHES_LIST.filter((b) => b.sectorCode === code);
    if (secBranches.length > 0 && secBranches.every((b) => b.isPrioritaire)) {
      return true;
    }
  }
  return false;
}

function formatBankLabel(rawBank) {
  if (isBlankOrPlaceholder(rawBank)) return "Attijariwafa Bank";
  const key = String(rawBank).trim();
  return BANK_LABELS[key] || BANK_LABELS[key.toUpperCase()] || key;
}

function formatMadNumber(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num).toLocaleString("fr-FR").replace(/[\u202F\u00A0]/g, " ");
}

/**
 * Formate un nombre financier pour l'affichage PDF avec séparateurs de milliers (espaces)
 * tout en préservant les négatifs, les décimales significatives (max 2) et le zéro.
 */
function formatDisplayNumber(val) {
  if (val === null || val === undefined || val === "") return val;
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return "0";
    return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
      .format(val)
      .replace(/[\u202F\u00A0]/g, " ");
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^-?\d+(?:[.,]\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed.replace(",", "."));
      if (Number.isFinite(parsed)) {
        return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
          .format(parsed)
          .replace(/[\u202F\u00A0]/g, " ");
      }
    }
  }
  return val;
}

/**
 * Supprime les suffixes monétaires redondants (MAD, DH, DHS) sur capital_social
 * afin d'éviter l'affichage "100 000,00 MAD MAD" dans le template PDF.
 */
function normalizeCapitalSocial(rawCap) {
  if (isBlankOrPlaceholder(rawCap)) return "Non renseigné";
  let cleaned = String(rawCap)
    .replace(/\b(?:MAD|DHS?|DIRHAMS?)\b/gi, "")
    .replace(/[\u202F\u00A0]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Non renseigné";

  // Si la valeur est purement numérique (ex: "100000", "100 000,00", "100000.00"), la normaliser proprement
  const numericCandidate = cleaned.replace(/\s+/g, "").replace(",", ".");
  if (/^\d+(?:\.\d+)?$/.test(numericCandidate)) {
    const num = Number(numericCandidate);
    if (Number.isFinite(num) && num > 0) {
      return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
        .format(num)
        .replace(/[\u202F\u00A0]/g, " ");
    }
  }

  return cleaned;
}

function formatNumericTree(node) {
  if (node === null || node === undefined) return node;
  if (typeof node === "number" || typeof node === "string") {
    return formatDisplayNumber(node);
  }
  if (Array.isArray(node)) {
    return node.map(formatNumericTree);
  }
  if (typeof node === "object") {
    const out = {};
    for (const key of Object.keys(node)) {
      out[key] = formatNumericTree(node[key]);
    }
    return out;
  }
  return node;
}

/**
 * Formate uniquement les blocs chiffrés d'une copie de rendu PDF (ne modifie pas le JSON brut stocké en base).
 */
function formatFinancialDataForPdf(templateData) {
  if (!templateData || typeof templateData !== "object") return templateData;

  if (templateData.programme_investissement && typeof templateData.programme_investissement === "object") {
    const prog = { ...templateData.programme_investissement };
    if (prog.total_mad !== undefined) {
      prog.total_mad = formatDisplayNumber(prog.total_mad);
    }
    if (prog.rubriques && typeof prog.rubriques === "object") {
      prog.rubriques = formatNumericTree(prog.rubriques);
    }
    if (prog.planning && typeof prog.planning === "object") {
      prog.planning = formatNumericTree(prog.planning);
    }
    templateData.programme_investissement = prog;
  }

  if (templateData.cpc && typeof templateData.cpc === "object") {
    templateData.cpc = formatNumericTree(templateData.cpc);
  }

  if (templateData.impacts_socio_economiques && typeof templateData.impacts_socio_economiques === "object") {
    const imp = { ...templateData.impacts_socio_economiques };
    const numericImpactKeys = [
      "ca_global",
      "ca_lie",
      "va_globale",
      "va_liee",
      "directs",
      "indirects",
      "effectif_cumule",
      "emplois_directs",
      "emplois_indirects",
    ];
    for (const key of numericImpactKeys) {
      if (imp[key] !== undefined) {
        imp[key] = formatNumericTree(imp[key]);
      }
    }
    templateData.impacts_socio_economiques = imp;
  }

  return templateData;
}

/**
 * Formate le mode de financement et la part d'apport en pourcentage (et montant MAD si disponible).
 */
function formatFinancingDetails({
  modeFinancement,
  partFondsPropres,
  totalCapex,
  financementInfo,
} = {}) {
  const rawMode = String(modeFinancement || financementInfo?.mode_financement || "").trim();
  const upperMode = rawMode.toUpperCase();

  let fpPct = Number(
    partFondsPropres !== undefined && partFondsPropres !== null
      ? partFondsPropres
      : financementInfo?.part_fonds_propres
  );

  if (upperMode === "100_FONDS_PROPRES") {
    fpPct = 100;
  } else if (!Number.isFinite(fpPct) || fpPct < 0 || fpPct > 100) {
    fpPct = upperMode === "MIXTE" || upperMode === "DETTE_ET_FP" ? 30 : 100;
  }
  fpPct = Math.round(fpPct * 100) / 100;
  const dettePct = Math.round((100 - fpPct) * 100) / 100;

  let modeLabel;
  if (upperMode === "100_FONDS_PROPRES" || (dettePct === 0 && (!rawMode || upperMode === "MIXTE"))) {
    modeLabel = "100% Fonds Propres";
  } else if (upperMode === "MIXTE" || upperMode === "DETTE_ET_FP") {
    modeLabel = `Mixte : Fonds propres (${fpPct}%) / Crédit bancaire (${dettePct}%)`;
  } else if (rawMode && rawMode.includes("%")) {
    modeLabel = rawMode;
  } else if (rawMode) {
    modeLabel = `${rawMode.replace(/_/g, " ")} (Fonds propres : ${fpPct}% / Crédit : ${dettePct}%)`;
  } else {
    modeLabel =
      dettePct > 0
        ? `Mixte : Fonds propres (${fpPct}%) / Crédit bancaire (${dettePct}%)`
        : "100% Fonds Propres";
  }

  const capexNum = Number(totalCapex);
  const apportAmount =
    Number.isFinite(Number(financementInfo?.apport_mad)) && Number(financementInfo?.apport_mad) > 0
      ? Number(financementInfo.apport_mad)
      : Number.isFinite(capexNum) && capexNum > 0
        ? (capexNum * fpPct) / 100
        : null;

  const apportFmt = apportAmount !== null ? formatMadNumber(apportAmount) : null;
  const partApportLabel = apportFmt ? `${fpPct}% (${apportFmt} MAD)` : `${fpPct}%`;

  return {
    modeLabel,
    partFondsPropresPct: fpPct,
    partDettePct: dettePct,
    partApportLabel,
  };
}

/**
 * Extrait un téléphone principal et un email propres depuis un objet client.
 */
function extractClientContact(client) {
  if (!client || typeof client !== "object") {
    return { telephone: null, email: null };
  }

  let phones = client.telephones;
  if (typeof phones === "string") {
    try {
      phones = JSON.parse(phones);
    } catch {
      phones = phones.split(/[,;]/).map((p) => p.trim());
    }
  }

  let telephone = null;
  if (Array.isArray(phones)) {
    const validPhones = phones
      .map((p) => (p === null || p === undefined ? "" : String(p).trim()))
      .filter((p) => p.length >= 6);
    if (validPhones.length > 0) {
      telephone = validPhones.join(" / ");
    }
  } else if (typeof client.telephone === "string" && client.telephone.trim().length >= 6) {
    telephone = client.telephone.trim();
  }

  const rawEmail = typeof client.email === "string" ? client.email.trim() : "";
  const email = rawEmail && rawEmail.includes("@") ? rawEmail : null;

  return { telephone, email };
}

/**
 * Extrait l'année de création réelle d'une entreprise depuis date_creation (RC) ou anneeCreation (test).
 */
function extractCreationYear(dateCreation, anneeCreation, referenceYear = new Date().getFullYear()) {
  const checkStr = (val) => (val === null || val === undefined ? "" : String(val).trim());
  const rawDate = checkStr(dateCreation);
  const rawAnnee = checkStr(anneeCreation);

  const dateYearMatch = rawDate.match(/\b((?:19|20)\d{2})\b/);
  if (dateYearMatch) {
    const year = parseInt(dateYearMatch[1], 10);
    return { creationYear: year, isInCreation: year >= referenceYear };
  }

  const lowerDate = rawDate.toLowerCase();
  const lowerAnnee = rawAnnee.toLowerCase();
  if (
    lowerAnnee === "annee-en-cours" ||
    lowerAnnee === "en-cours-creation" ||
    lowerDate.includes("en cours")
  ) {
    return { creationYear: referenceYear, isInCreation: true };
  }

  if (lowerAnnee.startsWith("avant-")) {
    const m = lowerAnnee.match(/((?:19|20)\d{2})/);
    const bound = m ? parseInt(m[1], 10) - 1 : referenceYear - 4;
    return { creationYear: bound, isInCreation: false };
  }

  const anneeMatch = rawAnnee.match(/\b((?:19|20)\d{2})\b/);
  if (anneeMatch) {
    const year = parseInt(anneeMatch[1], 10);
    return { creationYear: year, isInCreation: year >= referenceYear };
  }

  return { creationYear: null, isInCreation: false };
}

function parseCaNumeric(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const s = String(raw).trim();
  if (!s || s.toLowerCase() === "non renseigné" || s.toLowerCase() === "n/a") {
    return null;
  }
  const cleaned = s
    .replace(/\b(?:MAD|DHS?|DIRHAMS?)\b/gi, "")
    .replace(/[\u202F\u00A0\s]+/g, "")
    .replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Construit un historique de CA cohérent avec l'année de création de l'entreprise
 * (n'affiche jamais d'exercices antérieurs à la création, sans décalage entre années).
 */
function buildHistoricalCaSummary({
  dateCreation,
  anneeCreation,
  testChiffreAffaires,
  caHistorique,
  preferExisting = false,
  referenceYear = new Date().getFullYear(),
} = {}) {
  const { creationYear, isInCreation } = extractCreationYear(
    dateCreation,
    anneeCreation,
    referenceYear
  );

  let testCaObj = testChiffreAffaires;
  if (typeof testCaObj === "string") {
    try {
      testCaObj = JSON.parse(testCaObj);
    } catch {
      testCaObj = {};
    }
  }
  if (!testCaObj || typeof testCaObj !== "object") testCaObj = {};

  const existingCaObj = caHistorique && typeof caHistorique === "object" ? caHistorique : {};

  const readYearValue = (year) => {
    const testVal = parseCaNumeric(testCaObj[`chiffreAffaire${year}`]);
    const existingVal = parseCaNumeric(existingCaObj[`ca_${year}`]);
    if (preferExisting) {
      return existingVal !== null ? existingVal : testVal;
    }
    return testVal !== null ? testVal : existingVal;
  };

  const formatAmount = (num) =>
    new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 })
      .format(num)
      .replace(/[\u202F\u00A0]/g, " ");

  const cleanHistorique = {};

  // Entreprise en cours de création ou créée l'année courante (ou future)
  if (isInCreation || (creationYear !== null && creationYear >= referenceYear)) {
    const currentYearVal = readYearValue(referenceYear);
    if (currentYearVal !== null && currentYearVal > 0) {
      const formatted = formatAmount(currentYearVal);
      cleanHistorique[`ca_${referenceYear}`] = formatted;
      return {
        creationYear,
        isNewCompany: true,
        years: [referenceYear],
        caHistorique: cleanHistorique,
        display: `Entreprise nouvellement créée — ${referenceYear} (en cours / prévisionnel) : ${formatted} MAD`,
      };
    }

    return {
      creationYear,
      isNewCompany: true,
      years: [],
      caHistorique: cleanHistorique,
      display: "Entreprise nouvellement créée — aucun exercice antérieur clôturé",
    };
  }

  // Exercices clôturés pertinents (max 3 derniers exercices, jamais avant creationYear)
  const candidateYears = [referenceYear - 3, referenceYear - 2, referenceYear - 1];
  const closedYears =
    creationYear !== null
      ? candidateYears.filter((y) => y >= creationYear)
      : candidateYears;

  const parts = [];
  for (const year of closedYears) {
    const num = readYearValue(year);
    if (num !== null) {
      const formatted = formatAmount(num);
      cleanHistorique[`ca_${year}`] = formatted;
      parts.push(`${year} : ${formatted} MAD`);
    } else {
      cleanHistorique[`ca_${year}`] = "Non renseigné";
      parts.push(`${year} : Non renseigné`);
    }
  }

  // Si l'exercice en cours a été renseigné (> 0), on l'ajoute sans polluer les années passées
  const currentYearVal = readYearValue(referenceYear);
  if (currentYearVal !== null && currentYearVal > 0) {
    const formatted = formatAmount(currentYearVal);
    cleanHistorique[`ca_${referenceYear}`] = formatted;
    parts.push(`${referenceYear} (en cours) : ${formatted} MAD`);
  }

  return {
    creationYear,
    isNewCompany: false,
    years: closedYears,
    caHistorique: cleanHistorique,
    display:
      parts.length > 0
        ? parts.join(" | ")
        : "Entreprise nouvellement créée — aucun exercice antérieur clôturé",
  };
}

module.exports = {
  SECTEURS_LABELS,
  BRANCHES_LIST,
  BRANCHES_BY_ID,
  SECTEUR_TRAVAIL_TO_BRANCHE,
  BANK_LABELS,
  resolveDetailedBranch,
  resolveIsActivitePrioritaire,
  formatBankLabel,
  formatFinancingDetails,
  extractClientContact,
  normalizeCapitalSocial,
  formatDisplayNumber,
  formatFinancialDataForPdf,
  extractCreationYear,
  buildHistoricalCaSummary,
  isBlankOrPlaceholder,
};
