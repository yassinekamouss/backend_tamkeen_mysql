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
    const { plan_type } = req.body; // 'PLAN_1' or 'PLAN_2'
    const userId = req.user.id; // from authMiddleware

    // Validation
    if (!["PLAN_1", "PLAN_2"].includes(plan_type)) {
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
