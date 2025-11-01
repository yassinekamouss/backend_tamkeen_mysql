const { Op, fn, col, where, json } = require("sequelize");
const Program = require("../models/Program");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { logActivity } = require("../utils/activity");

// Créer un programme
exports.createProgram = asyncHandler(async (req, res) => {
  const savedProgram = await Program.create(req.body);
  // Log activity
  try {
    await logActivity(req, {
      type: "program_created",
      title: "Programme créé",
      message: savedProgram.name || "Programme",
      entity: { kind: "program", id: String(savedProgram.id) },
      meta: {},
      actor: req.admin || null,
    });
  } catch {}
  return api.created(res, { program: savedProgram });
});

// Obtenir tous les programmes
exports.getAllPrograms = asyncHandler(async (req, res) => {
  const programs = await Program.findAll();
  // Ajouter alias _id pour compatibilité éventuelle
  const data = programs.map((p) => ({
    ...(p.get ? p.get({ plain: true }) : p),
    _id: p.id,
  }));
  return res.status(200).json(data);
});

// Obtenir un programme par ID
exports.getProgramById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const program = await Program.findByPk(id);
  if (!program) {
    return api.error(res, "Programme non trouvé", 404);
  }
  const plain = program.get ? program.get({ plain: true }) : program;
  return api.ok(res, { program: { ...plain, _id: program.id } });
});

// Mettre à jour un programme
exports.updateProgram = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await Program.update(req.body, { where: { id } });
  const updatedProgram = await Program.findByPk(id);
  if (!updatedProgram) {
    return api.error(res, "Programme non trouvé", 404);
  }
  try {
    await logActivity(req, {
      type: "program_updated",
      title: "Programme mis à jour",
      message: updatedProgram.name || "Programme",
      entity: { kind: "program", id: String(updatedProgram.id) },
      meta: {},
      actor: req.admin || null,
    });
  } catch {}
  const plain = updatedProgram.get
    ? updatedProgram.get({ plain: true })
    : updatedProgram;
  return api.ok(res, { program: { ...plain, _id: updatedProgram.id } });
});

// Supprimer un programme
exports.deleteProgram = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deletedProgram = await Program.findByPk(id);
  if (deletedProgram) {
    await Program.destroy({ where: { id } });
  }
  if (!deletedProgram) {
    return api.error(res, "Programme non trouvé", 404);
  }
  try {
    await logActivity(req, {
      type: "program_deleted",
      title: "Programme supprimé",
      message: deletedProgram.name || "Programme",
      entity: { kind: "program", id: String(deletedProgram.id) },
      meta: {},
      actor: req.admin || null,
    });
  } catch {}
  return api.ok(res, { message: "Programme supprimé avec succès" });
});

// Activer/désactiver un programme
exports.toggleProgramActive = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const program = await Program.findByPk(id);
  if (!program) {
    return api.error(res, "Programme non trouvé", 404);
  }
  program.isActive = !program.isActive;
  await program.save();
  try {
    await logActivity(req, {
      type: "program_toggled",
      title: program.isActive ? "Programme activé" : "Programme désactivé",
      message: program.name || "Programme",
      entity: { kind: "program", id: String(program.id) },
      meta: { isActive: program.isActive },
      actor: req.admin || null,
    });
  } catch {}
  return api.ok(res, {
    message: `Programme ${program.isActive ? "activé" : "désactivé"}`,
    program: {
      ...(program.get ? program.get({ plain: true }) : program),
      _id: program.id,
    },
  });
});

// Mettre à jour les données hero d'un programme
exports.updateProgramHero = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const program = await Program.findByPk(id);
  if (!program) {
    return api.error(res, "Programme non trouvé", 404);
  }

  

  // Convertir isHero en boolean
  const isHero = req.body.isHero === "true" || req.body.isHero === true;

  if (!isHero) {
    program.hero = {
      isHero: false,
      image: "",
      titleFr: "",
      titleAr: "",
      subtitleFr: "",
      subtitleAr: "",
      descriptionFr: "",
      descriptionAr: "",
    };
  } else {
    let imageUrl = req.body.image || "";

    if (req.file) {
      const fileName = req.file.filename;
   imageUrl = `${req.protocol}://${req.get("host")}/uploads/programs/${fileName}`;
 }

    program.hero = {
      isHero: true,
      image: imageUrl,
      titleFr: req.body.titleFr || "",
      titleAr: req.body.titleAr || "",
      subtitleFr: req.body.subtitleFr || "",
      subtitleAr: req.body.subtitleAr || "",
      descriptionFr: req.body.descriptionFr || "",
      descriptionAr: req.body.descriptionAr || "",
    };
  }

  await program.save();

  return api.ok(res, {
    message: program.hero.isHero
      ? "Programme publié avec succès"
      : "Programme dépublié avec succès",
    program,
  });
});



// Obtenir les programmes publiés (hero)
exports.getHeroPrograms = asyncHandler(async (req, res) => {
  const heroPrograms = await Program.findAll({
    // Dites à Sequelize: "Prends la colonne 'id', mais renvoie-la sous le nom '_id'"
    attributes: [ ['id', '_id'], 'hero' ], 
    where: {
      isActive: true,
      'hero.isHero': true 
    }
  });

  // Le JSON sera maintenant : [ { "_id": 1, "hero": {...} }, ... ]
  return res.status(200).json(heroPrograms); 
});   