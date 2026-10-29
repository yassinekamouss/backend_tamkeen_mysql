const { Op, fn, col, where, json } = require("sequelize");
const Program = require("../models/Program");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { logActivity } = require("../utils/activity");
const axios = require("axios");
const {
  ValidationError,
  NotFoundError,
  LlmServiceError,
} = require("../utils/customErrors");

// Add file manager utility for programs
const fileManager = require("../utils/fileManager");

const PROGRAM_ALLOWED_FIELDS = [
  "name", "description", "isActive", "DateDebut", "DateFin", "link", "criteres", "has_volets", "math_config",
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
    throw new NotFoundError("Programme non trouvé.");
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
    throw new NotFoundError("Programme non trouvé.");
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
    const imageUrl = deletedProgram.hero && deletedProgram.hero.image ? deletedProgram.hero.image : "";
    
    await Program.destroy({ where: { id } });

    // Delete the old local file if applicable (best-effort)
    if (imageUrl) {
      fileManager.deleteProgramImageAsync(req, imageUrl);
    }
  }
  if (!deletedProgram) {
    throw new NotFoundError("Programme non trouvé.");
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
    throw new NotFoundError("Programme non trouvé.");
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
    throw new NotFoundError("Programme non trouvé.");
  }

  // Convertir isHero en boolean
  const isHero = req.body.isHero === "true" || req.body.isHero === true;

  let imageUrlToDelete = null;

  if (!isHero) {
    // If we are unsetting hero, schedule deletion of previous local image (if any)
    imageUrlToDelete = program.hero && program.hero.image ? program.hero.image : null;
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

    // If a new file is uploaded or cleared, schedule deletion of previous local file
    if (req.file) {
      imageUrl = req.file.filename;
      imageUrlToDelete = program.hero && program.hero.image ? program.hero.image : null;
    } else if (req.body.image === "") {
      imageUrlToDelete = program.hero && program.hero.image ? program.hero.image : null;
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
  if (imageUrlToDelete) {
    fileManager.deleteProgramImageAsync(req, imageUrlToDelete);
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

// Générer des règles d'éligibilité avec l'IA (Magic Rules proxy vers FastAPI)
exports.generateMagicRules = asyncHandler(async (req, res) => {
  const { prompt, programId, context } = req.body;

  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    throw new ValidationError("Le prompt d'instructions est requis.");
  }

  let enrichedContext = context || {};
  if (programId) {
    try {
      const program = await Program.findByPk(programId);
      if (program) {
        enrichedContext = {
          ...enrichedContext,
          name: program.name,
          description: program.description,
        };
      }
    } catch (e) {
      console.warn("[generateMagicRules] Warning fetching program context:", e.message);
    }
  }

  const fastApiUrl = process.env.MLOPS_SERVICE_URL || process.env.FASTAPI_URL || "http://localhost:8000";
  const internalSecret = process.env.INTERNAL_WEBHOOK_SECRET || process.env.INTERNAL_API_SECRET || "";

  const headers = {
    "Content-Type": "application/json",
  };
  if (internalSecret) {
    headers["X-Internal-Secret"] = internalSecret;
    headers["Authorization"] = `Bearer ${internalSecret}`;
  }

  try {
    const response = await axios.post(
      `${fastApiUrl.replace(/\/+$/, "")}/api/v1/rules/generate`,
      {
        prompt: prompt.trim(),
        context: enrichedContext,
      },
      {
        timeout: 30000, // 30s timeout pour génération LLM
        headers,
      }
    );

    return res.status(200).json(response.data);
  } catch (error) {
    console.error("[generateMagicRules] Error forwarding to FastAPI:", error?.message);

    if (error.code === "ECONNREFUSED" || error.code === "ENOTFOUND" || error.code === "ETIMEDOUT") {
      throw new LlmServiceError(
        "Le microservice IA (FastAPI) est actuellement inaccessible ou a expiré. Veuillez vérifier qu'il est démarré sur le port 8000."
      );
    }

    if (error.response?.status === 401 || error.response?.status === 403) {
      throw new LlmServiceError(
        "Échec d'authentification interne avec le microservice IA. Vérifiez la configuration de INTERNAL_WEBHOOK_SECRET."
      );
    }

    const message =
      error.response?.data?.detail ||
      error.response?.data?.message ||
      "Erreur lors de la génération des règles par l'IA.";

    throw new LlmServiceError(message, error.response?.data);
  }

});