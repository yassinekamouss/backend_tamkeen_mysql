const Dossier = require("../models/Dossier");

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
