const { Op, fn, col, where, json } = require("sequelize");
const Program = require("../models/Program");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { logActivity } = require("../utils/activity");

// Add filesystem utilities and base upload path for programs
const fs = require("fs");
const path = require("path");
const BASE_UPLOAD_PATH =
  process.env.NODE_ENV === "production"
    ? path.join(__dirname, "../../public_html/uploads/programs")
    : path.join(__dirname, "../uploads/programs");

const PROGRAM_ALLOWED_FIELDS = [
  "name", "description", "isActive", "DateDebut", "DateFin", "link", "criteres",
];

function pickAllowed(body) {
  return Object.keys(body)
    .filter((k) => PROGRAM_ALLOWED_FIELDS.includes(k))
    .reduce((obj, k) => { obj[k] = body[k]; return obj; }, {});
}

// Créer un programme
exports.createProgram = asyncHandler(async (req, res) => {
  const savedProgram = await Program.create(pickAllowed(req.body));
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
  } catch { }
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
  await Program.update(pickAllowed(req.body), { where: { id } });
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
  } catch { }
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
    // Determine if hero image is a local uploaded file and get its filename
    let oldFilenameToDelete = null;
    try {
      const imageUrl =
        deletedProgram.hero && deletedProgram.hero.image
          ? String(deletedProgram.hero.image)
          : "";
      const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/programs/`;
      if (imageUrl) {
        if (imageUrl.startsWith(hostPrefix) || imageUrl.includes("/uploads/programs/")) {
          oldFilenameToDelete = imageUrl.split("/").pop();
        } else if (!imageUrl.includes('/')) {
          // valeur stockée comme filename
          oldFilenameToDelete = imageUrl;
        }
      }
    } catch (e) {
      // ignore parsing errors
    }

    await Program.destroy({ where: { id } });

    // Delete the old local file if applicable (best-effort)
    if (oldFilenameToDelete) {
      const oldFilePath = path.join(BASE_UPLOAD_PATH, oldFilenameToDelete);
      fs.unlink(oldFilePath, (err) => {
        if (err) {
          console.error(`Erreur lors de la suppression du fichier du programme: ${oldFilePath}`, err);
        } else {
          console.log(`Fichier de programme supprimé: ${oldFilePath}`);
        }
      });
    }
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
  } catch { }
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
  } catch { }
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

  let oldFilenameToDelete = null;

  if (!isHero) {
    // If we are unsetting hero, delete previous local image (if any)
    try {
      const prevImage =
        program.hero && program.hero.image ? String(program.hero.image) : "";
      const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/programs/`;
      if (
        prevImage &&
        (prevImage.startsWith(hostPrefix) || prevImage.includes("/uploads/programs/"))
      ) {
        oldFilenameToDelete = prevImage.split("/").pop();
      }
    } catch (e) { }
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
    // Prepare new image URL
    let imageUrl = req.body.image || "";

    // If a new file is uploaded, store its filename and schedule deletion of previous local file
    if (req.file) {
      const fileName = req.file.filename;
      imageUrl = fileName;

      try {
        const prevImage =
          program.hero && program.hero.image ? String(program.hero.image) : "";
        const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/programs/`;
        if (prevImage) {
          if (prevImage.startsWith(hostPrefix) || prevImage.includes("/uploads/programs/")) {
            oldFilenameToDelete = prevImage.split("/").pop();
          } else if (!prevImage.includes('/')) {
            oldFilenameToDelete = prevImage;
          }
        }
      } catch (e) { }
    } else if (req.body.image === "") {
      // If client explicitly cleared the image field, schedule deletion of previous local file
      try {
        const prevImage =
          program.hero && program.hero.image ? String(program.hero.image) : "";
        const hostPrefix = `${req.protocol}://${req.get("host")}/uploads/programs/`;
        if (
          prevImage &&
          (prevImage.startsWith(hostPrefix) || prevImage.includes("/uploads/programs/") || !prevImage.includes('/'))
        ) {
          oldFilenameToDelete = prevImage.split("/").pop();
        }
      } catch (e) { }
      imageUrl = "";
    } else {
      // Keep provided URL or existing one. If it's a URL, keep only filename.
      if (!imageUrl && program.hero && program.hero.image) {
        imageUrl = program.hero.image;
      }
      if (imageUrl && typeof imageUrl === 'string' && imageUrl.includes('/')) {
        imageUrl = imageUrl.split('/').pop();
      }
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

  // After saving, delete the old physical file if we scheduled one
  if (oldFilenameToDelete) {
    const oldFilePath = path.join(BASE_UPLOAD_PATH, oldFilenameToDelete);
    fs.unlink(oldFilePath, (err) => {
      if (err) {
        console.error(`Erreur lors de la suppression de l'ancien fichier program hero: ${oldFilePath}`, err);
      } else {
        console.log(`Ancien fichier program hero supprimé: ${oldFilePath}`);
      }
    });
  }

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
    attributes: [['id', '_id'], 'hero'],
    where: {
      isActive: true,
      'hero.isHero': true
    }
  });

  // Le JSON sera maintenant : [ { "_id": 1, "hero": {...} }, ... ]
  return res.status(200).json(heroPrograms);
});

// Obtenir les programmes actifs
exports.getActivePrograms = asyncHandler(async (req, res) => {
  const activePrograms = await Program.findAll({
    where: { isActive: true },
  });

 

  return res.status(200).json(activePrograms);
});