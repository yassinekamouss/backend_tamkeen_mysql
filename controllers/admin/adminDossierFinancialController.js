const Dossier = require("../../models/Dossier");
const DossierData = require("../../models/DossierData");
const TpmeStepperInput = require("../../models/TpmeStepperInput");
const Program = require("../../models/Program");
const TestElegibilite = require("../../models/TestElegibilite");
const financialEngineService = require("../../services/financialEngineService");
const {
  resolveDetailedBranch,
  formatBankLabel,
  formatFinancingDetails,
} = require("../../utils/tpmeReferentiel");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");
const { logActivity } = require("../../utils/activity");

/**
 * 4. PUT /api/admin/dossiers/:dossierId/data : Édition manuelle du JSON structuré par le consultant
 */
exports.updateDossierData = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);
  const { extracted_json } = req.body;

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) return api.error(res, "Dossier introuvable.", 404);

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  if (!extracted_json || typeof extracted_json !== "object") {
    return api.error(res, "Données JSON invalides fournies.", 400);
  }

  let dossierData = await DossierData.findOne({
    where: { dossier_id: dossierId },
  });

  if (dossierData) {
    dossierData.extracted_json = extracted_json;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: dossierId,
      extracted_json,
      is_validated_by_consultant: false,
    });
  }

  await logActivity(req, {
    type: "dossier_data_updated",
    title: "Données du rapport d'investissement modifiées",
    message: `Le consultant (ID #${req.user?.id || req.admin?.id}) a mis à jour les données JSON du dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  return api.ok(res, {
    message: "Données du dossier mises à jour avec succès par le consultant.",
    dossierData,
  });
});

/**
 * 4.5 PUT /api/admin/dossiers/:dossierId/recalculate : Recalcul dynamique des projections financières
 */
exports.recalculateDossierFinancials = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  // 1. Récupération du dossier avec ses relations clés
  const dossier = await Dossier.findByPk(dossierId, {
    include: [
      { model: TpmeStepperInput, as: "stepperInputs" },
      { model: DossierData, as: "dossierData" },
      { model: TestElegibilite, as: "testElegibilite" },
    ],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  // Contrôle d'accès consultant
  if (
    req.user &&
    req.user.role === "Consultant" &&
    String(dossier.consultant_id) !== String(req.user.id)
  ) {
    return api.error(
      res,
      "Accès refusé : ce dossier ne vous est pas assigné.",
      403
    );
  }

  // 2. Recherche du Programme et de son math_config
  let program = null;

  if (req.body.program_id) {
    program = await Program.findByPk(req.body.program_id);
  }

  if (!program && dossier.testElegibilite?.programmesEligibles) {
    const progs = dossier.testElegibilite.programmesEligibles;
    let firstProgId = null;
    if (Array.isArray(progs) && progs.length > 0) {
      firstProgId = typeof progs[0] === "object" ? progs[0].id : progs[0];
    }
    if (firstProgId) {
      program = await Program.findByPk(firstProgId);
    }
  }

  if (!program) {
    program = await Program.findOne({
      where: { has_volets: true },
    });
  }

  if (!program) {
    program = await Program.findOne();
  }

  const mathConfig = program?.math_config || null;

  // 3. Récupération et fusion des stepperInputs avec les surcharges de req.body
  let stepperInputs = dossier.stepperInputs;

  if (!stepperInputs) {
    // Initialisation si inexistant
    const initialData = {
      dossier_id: dossierId,
      region_id: req.body.region_id || "Casablanca-Settat",
      province_id: req.body.province_id || "Casablanca",
      adresse_projet: req.body.adresse_projet || "N/A",
      gps_coordinates: req.body.gps_coordinates || "N/A",
      regime_foncier: req.body.regime_foncier || "ACQUISITION",
      nature_projet: req.body.nature_projet || "CREATION",
      secteur_activite: req.body.secteur_activite || "IND-AUTO",
      branche_activite: req.body.branche_activite || "MANUF-19",
      emplois_directs: req.body.emplois_directs !== undefined ? parseInt(req.body.emplois_directs, 10) : 1,
      is_activite_prioritaire: !!(req.body.is_activite_prioritaire ?? req.body.is_eco_transition),
      banque_partenaire: req.body.banque_partenaire || "AWB",
      capex_etudes: req.body.capex_etudes || 0,
      capex_foncier: req.body.capex_foncier || 0,
      capex_immeuble: req.body.capex_immeuble || 0,
      capex_infrastructures: req.body.capex_infrastructures || 0,
      capex_amenagement: req.body.capex_amenagement || 0,
      capex_materiel: req.body.capex_materiel || 0,
      capex_divers: req.body.capex_divers || 0,
      mode_financement: req.body.mode_financement || "100_FONDS_PROPRES",
      part_fonds_propres: req.body.part_fonds_propres !== undefined ? req.body.part_fonds_propres : 100,
      montant_dette: req.body.montant_dette || 0,
      annee_demarrage: req.body.annee_demarrage || 2026,
      ca_cible_croisiere: req.body.ca_cible_croisiere || 0,
      profil_montee_charge: req.body.profil_montee_charge || "STANDARD",
      ratio_cogs: req.body.ratio_cogs !== undefined ? req.body.ratio_cogs : 25,
      salaire_moyen_brut: req.body.salaire_moyen_brut || 0,
      part_export: req.body.part_export || 0,
      dette_taux: req.body.dette_taux !== undefined ? req.body.dette_taux : null,
      dette_duree: req.body.dette_duree !== undefined ? req.body.dette_duree : null,
    };
    stepperInputs = await TpmeStepperInput.create(initialData);
  } else {
    // Mise à jour si des surcharges sont envoyées
    const modifiableFields = [
      "region_id", "province_id", "adresse_projet", "gps_coordinates",
      "regime_foncier", "titre_foncier", "nature_projet", "secteur_activite",
      "branche_activite", "emplois_directs", "is_activite_prioritaire", "banque_partenaire",
      "capex_etudes", "capex_foncier", "capex_immeuble", "capex_infrastructures", "capex_amenagement",
      "capex_materiel", "capex_divers", "mode_financement", "part_fonds_propres",
      "montant_dette", "annee_demarrage", "ca_cible_croisiere", "profil_montee_charge",
      "ratio_cogs", "salaire_moyen_brut", "part_export", "dette_taux", "dette_duree"
    ];

    let hasChanges = false;
    for (const field of modifiableFields) {
      if (req.body[field] !== undefined) {
        stepperInputs[field] = req.body[field];
        hasChanges = true;
      }
    }

    if (hasChanges) {
      await stepperInputs.save();
    }
  }

  // 4. Exécution du moteur financier déterministe
  const inputsPayload = stepperInputs.toJSON ? stepperInputs.toJSON() : stepperInputs;
  const financialResults = financialEngineService.calculateFinancialPlan(inputsPayload, mathConfig);

  // 5. Persistance dans DossierData (extracted_json) et marquage is_edited_by_consultant
  let dossierData = dossier.dossierData;
  if (!dossierData) {
    dossierData = await DossierData.findOne({
      where: { dossier_id: dossierId },
    });
  }

  const currentJson = dossierData?.extracted_json ? { ...dossierData.extracted_json } : {};

  currentJson.programme_investissement = financialResults.programme_investissement;
  currentJson.cpc = financialResults.cpc;
  currentJson.impacts_socio_economiques = financialResults.impacts_socio_economiques;
  currentJson.synthese_primes = financialResults.synthese_primes;

  // Synchronisation contextuelle de presentation_generale
  if (currentJson.presentation_generale?.projet) {
    const proj = currentJson.presentation_generale.projet;
    if (stepperInputs.adresse_projet) proj.lieu_realisation = stepperInputs.adresse_projet;
    if (stepperInputs.region_id) proj.region = stepperInputs.region_id;
    if (stepperInputs.gps_coordinates) proj.coordonnees_gps = stepperInputs.gps_coordinates;
    if (stepperInputs.banque_partenaire) {
      proj.banque_partenaire = formatBankLabel(stepperInputs.banque_partenaire);
    }
    if (stepperInputs.mode_financement || stepperInputs.part_fonds_propres !== undefined) {
      const finDetails = formatFinancingDetails({
        modeFinancement: stepperInputs.mode_financement,
        partFondsPropres: stepperInputs.part_fonds_propres,
        totalCapex: financialResults.programme_investissement?.total_mad,
        financementInfo: financialResults.programme_investissement?.financement,
      });
      proj.mode_financement = finDetails.modeLabel;
      proj.part_apport = finDetails.partApportLabel;
      proj.part_apport_pct = finDetails.partFondsPropresPct;
    }
    if (stepperInputs.secteur_activite || stepperInputs.branche_activite) {
      const resolvedBranch = resolveDetailedBranch({
        secteurCode: stepperInputs.secteur_activite,
        brancheCode: stepperInputs.branche_activite,
      });
      proj.branche_activite = resolvedBranch.detailedLabel;
      if (currentJson.presentation_generale?.entreprise) {
        currentJson.presentation_generale.entreprise.branche_activite = resolvedBranch.detailedLabel;
      }
    }
  }

  if (dossierData) {
    dossierData.extracted_json = currentJson;
    dossierData.is_edited_by_consultant = true;
    await dossierData.save();
  } else {
    dossierData = await DossierData.create({
      dossier_id: dossierId,
      extracted_json: currentJson,
      is_validated_by_consultant: false,
      is_edited_by_consultant: true,
    });
  }

  // 6. Journalisation de l'activité
  await logActivity(req, {
    type: "dossier_financials_recalculated",
    title: "Projections financières recalculées",
    message: `Le consultant (ID #${req.user?.id || req.admin?.id}) a recalculé les projections financières du dossier #${dossierId}.`,
    entity: { kind: "dossier", id: String(dossierId) },
    actor: { id: String(req.user?.id || req.admin?.id), type: req.user?.role || "ADMIN" },
  });

  // 7. Réponse normalisée
  return api.ok(res, {
    message: "Projections financières recalculées avec succès.",
    extracted_json: dossierData.extracted_json,
  });
});
