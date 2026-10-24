const Dossier = require("../models/Dossier");
const TestElegibilite = require("../models/TestElegibilite");
const DocumentRequirement = require("../models/DocumentRequirement");

exports.createDossier = async (req, res) => {
  try {
    const { testId } = req.body;
    const userId = req.user.id;

    if (!testId) {
      return res.status(400).json({ success: false, message: "testId manquant." });
    }

    const test = await TestElegibilite.findByPk(testId);
    if (!test || test.client_id !== userId) {
      return res.status(404).json({ success: false, message: "Test introuvable ou accès refusé." });
    }

    // Check if dossier already exists for this test
    const existing = await Dossier.findOne({ where: { test_id: testId } });
    if (existing) {
      return res.status(400).json({ success: false, message: "Un dossier existe déjà pour ce test." });
    }

    // Créer le dossier en statut PLAN_SELECTION
    const createdDossier = await Dossier.create({
      client_id: userId,
      test_id: testId,
      plan_type: "PLAN_1", // Default initial value
      status: "PLAN_SELECTION",
      current_step_progress: 1,
    });

    // Instanciation de la checklist par défaut (3 requirements obligatoires)
    await DocumentRequirement.bulkCreate([
      { dossier_id: createdDossier.id, label: "Attestation de Régularité Fiscale", is_required: true, status: "PENDING" },
      { dossier_id: createdDossier.id, label: "Registre de Commerce (RC)", is_required: true, status: "PENDING" },
      { dossier_id: createdDossier.id, label: "Attestation d'Affiliation CNSS", is_required: true, status: "PENDING" },
    ]);

    return res.status(201).json({
      success: true,
      message: "Dossier créé avec succès. Veuillez choisir un plan.",
      dossierId: createdDossier.id,
    });
  } catch (error) {
    console.error("❌ Erreur lors de la création du dossier :", error);
    return res.status(500).json({
      success: false,
      message: "Une erreur est survenue lors de la création du dossier.",
    });
  }
};

exports.selectPlan = async (req, res) => {
  try {
    const { dossierId } = req.params;
    const { plan_type } = req.body; // 'PLAN_1', 'PLAN_2', 'PLAN_3'
    const userId = req.user.id; // from authMiddleware

    // Validation
    if (!["PLAN_1", "PLAN_2", "PLAN_3"].includes(plan_type)) {
      return res.status(400).json({ success: false, message: "Type de plan invalide." });
    }

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
    }

    // Ensure dossier belongs to the logged-in client
    if (dossier.client_id !== userId) {
      return res.status(403).json({ success: false, message: "Accès refusé." });
    }

    // Ensure status is PLAN_SELECTION
    if (dossier.status !== "PLAN_SELECTION") {
      return res.status(400).json({
        success: false,
        message: "Ce dossier n'est plus à l'étape de sélection de plan.",
      });
    }

    dossier.plan_type = plan_type;
    dossier.status = "AWAITING_INPUTS";
    await dossier.save();

    return res.status(200).json({
      success: true,
      message: "Plan sélectionné avec succès.",
      data: dossier,
    });
  } catch (error) {
    console.error("❌ Erreur lors de la sélection du plan :", error);
    return res.status(500).json({
      success: false,
      message: "Une erreur est survenue lors de la sélection du plan.",
    });
  }
};

/**
 * Changement de formule (Upgrade) pour un dossier existant
 * Permet de passer de PLAN_1 -> PLAN_2/3 ou de PLAN_2 -> PLAN_3
 */
exports.upgradePlan = async (req, res) => {
  try {
    const { dossierId } = req.params;
    const { new_plan_type } = req.body;
    const userId = req.user.id;

    if (!["PLAN_1", "PLAN_2", "PLAN_3"].includes(new_plan_type)) {
      return res.status(400).json({ success: false, message: "Type de plan cible invalide." });
    }

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
    }

    if (dossier.client_id !== userId) {
      return res.status(403).json({ success: false, message: "Accès refusé." });
    }

    const planRanks = { PLAN_1: 1, PLAN_2: 2, PLAN_3: 3 };
    if (planRanks[new_plan_type] <= planRanks[dossier.plan_type]) {
      return res.status(400).json({
        success: false,
        message: "Vous ne pouvez upgrader que vers une formule supérieure.",
      });
    }

    const oldPlan = dossier.plan_type;
    dossier.plan_type = new_plan_type;
    await dossier.save();

    // Notifier via Socket.IO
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
  } catch (error) {
    console.error("❌ Erreur lors de l'upgrade du plan :", error);
    return res.status(500).json({
      success: false,
      message: "Une erreur est survenue lors de l'upgrade de la formule.",
    });
  }
};

/**
 * Délégation du montage du Stepper au consultant (réservé Plan 2 & Plan 3)
 */
exports.delegateStepper = async (req, res) => {
  try {
    const { dossierId } = req.params;
    const userId = req.user.id;

    const dossier = await Dossier.findByPk(dossierId);
    if (!dossier) {
      return res.status(404).json({ success: false, message: "Dossier introuvable." });
    }

    if (dossier.client_id !== userId) {
      return res.status(403).json({ success: false, message: "Accès refusé." });
    }

    if (dossier.plan_type === "PLAN_1") {
      return res.status(400).json({
        success: false,
        message: "La délégation de montage est réservée aux formules Accompagnement (Plan 2) et Intégrale (Plan 3). Veuillez upgrader votre formule.",
      });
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
  } catch (error) {
    console.error("❌ Erreur lors de la délégation du dossier :", error);
    return res.status(500).json({
      success: false,
      message: "Une erreur est survenue lors de la délégation du dossier.",
    });
  }
};
