const Partenaire = require("../models/Partenaires");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
// const { logActivity } = require("../utils/activity");

exports.createPartenaire = asyncHandler(async (req, res) => {
  const savedPartenaire = await Partenaire.create(req.body);

  try {
    // await logActivity(req, {
    //   type: "partenaire_created",
    //   title: "Partenaire créé",
    //   message: savedPartenaire.name || "Partenaire",
    //   entity: { kind: "partenaire", id: String(savedPartenaire._id) },
    //   meta: {},
    //   actor: req.admin || null,
    // });
  } catch (err) {
    console.error("Erreur logActivity :", err);
  }

  const plain = savedPartenaire.get
    ? savedPartenaire.get({ plain: true })
    : savedPartenaire;
  return api.created(res, {
    partenaire: { ...plain, _id: savedPartenaire.id },
  });
});

// Obtenir tous les partenaires
exports.getAllPartenaires = asyncHandler(async (req, res) => {
  const partenaires = await Partenaire.findAll();
  const data = partenaires.map((p) => ({
    ...(p.get ? p.get({ plain: true }) : p),
    _id: p.id,
  }));
  return res.status(200).json(data);
});

exports.modifyPartenaire = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await Partenaire.update(req.body, { where: { id } });
  const updatedPartenaire = await Partenaire.findByPk(id);

  if (!updatedPartenaire) {
    return api.error(res, "Partenaire non trouvé");
  }

  const plain = updatedPartenaire.get
    ? updatedPartenaire.get({ plain: true })
    : updatedPartenaire;
  return api.ok(res, { partenaire: { ...plain, _id: updatedPartenaire.id } });
});

//delete partenaires

exports.deletePartenaire = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deletedPartenaire = await Partenaire.findByPk(id);
  if (deletedPartenaire) {
    await Partenaire.destroy({ where: { id } });
  }

  if (!deletedPartenaire) {
    return api.error(res, "Partenaire non trouvé");
  }

  const plain = deletedPartenaire.get
    ? deletedPartenaire.get({ plain: true })
    : deletedPartenaire;
  return api.ok(res, { partenaire: { ...plain, _id: deletedPartenaire.id } });
});
