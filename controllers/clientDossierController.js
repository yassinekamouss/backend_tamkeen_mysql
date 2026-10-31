const { sequelize } = require("../config/db");
const Dossier = require("../models/Dossier");
const TestElegibilite = require("../models/TestElegibilite");
const DocumentRequirement = require("../models/DocumentRequirement");
const asyncHandler = require("../utils/asyncHandler");
const {
  ValidationError,
  NotFoundError,
  ForbiddenError,
  ConflictError,
} = require("../utils/customErrors");

/**
 * Créer un nouveau dossier à partir d'un test d'éligibilité validé
 * Opération atomique encadrée dans une transaction Sequelize.
 */
exports.createDossier = asyncHandler(async (req, res) => {
  const { testId } = req.body;
  const userId = req.user.id;

  if (!testId) {
    throw new ValidationError("Le paramètre testId est obligatoire.");
  }

  const test = await TestElegibilite.findByPk(testId);
  if (!test) {
    throw new NotFoundError("Test d'éligibilité introuvable.");
  }

  if (test.client_id !== userId) {
    throw new ForbiddenError("Vous n'êtes pas autorisé à créer un dossier pour ce test.");
  }

  // Vérifier si un dossier existe déjà pour ce test
  const existing = await Dossier.findOne({ where: { test_id: testId } });
  if (existing) {
    throw new ConflictError("Un dossier a déjà été initialisé pour ce test.");
  }

  // Transaction atomique : création du dossier et des exigences documentaires obligatoires
  const result = await sequelize.transaction(async (t) => {
    const createdDossier = await Dossier.create(
      {
        client_id: userId,
        test_id: testId,
        plan_type: "PLAN_1",
        status: "PLAN_SELECTION",
        current_step_progress: 1,
      },
      { transaction: t }
    );

    await DocumentRequirement.bulkCreate(
      [
        {
          dossier_id: createdDossier.id,
          label: "Attestation de Régularité Fiscale",
          is_required: true,
          status: "PENDING",
        },
        {
          dossier_id: createdDossier.id,
          label: "Registre de Commerce (RC)",
          is_required: true,
          status: "PENDING",
        },
        {
          dossier_id: createdDossier.id,
          label: "Attestation d'Affiliation CNSS",
          is_required: true,
          status: "PENDING",
        },
      ],
      { transaction: t }
    );

    return createdDossier;
  });

  return res.status(201).json({
    success: true,
    message: "Dossier créé avec succès. Veuillez choisir une formule d'accompagnement.",
    dossierId: result.id,
  });
});

/**
 * Sélection initiale du plan d'accompagnement par le client
 */
exports.selectPlan = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { plan_type } = req.body;
  const userId = req.user.id;

  if (!["PLAN_1", "PLAN_2", "PLAN_3"].includes(plan_type)) {
    throw new ValidationError("Type de plan invalide. Valeurs autorisées: PLAN_1, PLAN_2, PLAN_3.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (dossier.status !== "PLAN_SELECTION") {
    throw new ValidationError("Ce dossier n'est plus à l'étape de sélection de plan.");
  }

  dossier.plan_type = plan_type;
  dossier.status = "AWAITING_INPUTS";
  await dossier.save();

  return res.status(200).json({
    success: true,
    message: "Formule sélectionnée avec succès.",
    data: dossier,
  });
});

/**
 * Changement de formule (Upgrade) pour un dossier existant
 * Permet de passer de PLAN_1 -> PLAN_2/3 ou de PLAN_2 -> PLAN_3
 */
exports.upgradePlan = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const { new_plan_type } = req.body;
  const userId = req.user.id;

  if (!["PLAN_1", "PLAN_2", "PLAN_3"].includes(new_plan_type)) {
    throw new ValidationError("Type de formule cible invalide.");
  }

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  const planRanks = { PLAN_1: 1, PLAN_2: 2, PLAN_3: 3 };
  if (planRanks[new_plan_type] <= planRanks[dossier.plan_type]) {
    throw new ValidationError("Vous ne pouvez évoluer que vers une formule supérieure.");
  }

  const oldPlan = dossier.plan_type;
  dossier.plan_type = new_plan_type;
  await dossier.save();

  // Notification temps réel aux administrateurs/consultants
  const io = req.app.get("io");
  if (io) {
    io.to("admins").emit("dossier:plan_upgraded", {
      dossierId: dossier.id,
      clientId: userId,
      oldPlan,
      newPlan: new_plan_type,
    });
  }

  return res.status(200).json({
    success: true,
    message: `Votre dossier a été mis à niveau vers la formule ${new_plan_type} avec succès !`,
    data: dossier,
  });
});

/**
 * Délégation du montage du dossier au consultant (réservé Plan 2 & Plan 3)
 */
exports.delegateStepper = asyncHandler(async (req, res) => {
  const { dossierId } = req.params;
  const userId = req.user.id;

  const dossier = await Dossier.findByPk(dossierId);
  if (!dossier) {
    throw new NotFoundError("Dossier introuvable.");
  }

  const isAdminOrConsultant =
    req.user?.isAdminTable ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant";

  if (!isAdminOrConsultant && String(dossier.client_id) !== String(userId)) {
    throw new ForbiddenError("Accès non autorisé à ce dossier.");
  }

  if (dossier.plan_type === "PLAN_1") {
    throw new ValidationError(
      "La délégation de montage est réservée aux formules Accompagnement (Plan 2) et Intégrale (Plan 3). Veuillez upgrader votre formule."
    );
  }

  dossier.is_delegated = true;
  dossier.status = "DELEGATED_TO_CONSULTANT";
  await dossier.save();

  const io = req.app.get("io");
  if (io) {
    io.to("admins").emit("dossier:delegated", {
      dossierId: dossier.id,
      clientId: userId,
      planType: dossier.plan_type,
    });
  }

  return res.status(200).json({
    success: true,
    message: "La saisie de votre dossier a été déléguée avec succès à votre consultant.",
    data: dossier,
  });
});
