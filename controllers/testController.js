const { Op, fn, col, where, literal } = require("sequelize");
const User = require("../models/User");
const TestElegibilite = require("../models/TestElegibilite");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { verifierElegibilite } = require("../services/eligibiliteService");

exports.verifierElegibilite = asyncHandler(async (req, res) => {
  try {
    const data = req.body;
    console.log("Données reçues pour vérification d'éligibilité :", data);

    // Validation du type de demandeur
    if (!["physique", "morale"].includes(data.applicantType)) {
      return api.error(res, "Type de demandeur inconnu.", 400);
    }

    // Appel du service
    const result = await verifierElegibilite(req, data);

    return api.created(res, result);
  } catch (err) {
    // Gestion des erreurs métier
    if (err.message && err.message.includes("email est déjà utilisé")) {
      return api.error(res, err.message, 400);
    }

    console.error(err);
    return api.error(res, "Erreur lors de la vérification d'éligibilité", 500);
  }
});

// Obtenir les tests par ID Utilisateur / Client
exports.getTestsByPersonneId = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const tests = await TestElegibilite.findAll({
    where: {
      [Op.or]: [
        { client_id: id },
        { personneId: id },
      ],
    },
    include: [{ model: User, as: "client" }],
    order: [["createdAt", "DESC"]],
  });

  if (!tests || tests.length === 0) {
    return api.error(res, "Aucun test trouvé pour cet utilisateur.", 404);
  }

  const formatted = tests.map((t) => {
    const json = t.toJSON ? t.toJSON() : t;
    const clientUser = json.client || {};
    return {
      ...json,
      _id: String(json.id),
      personne: {
        _id: String(clientUser.id || id),
        applicantType: clientUser.applicantType,
        nom: clientUser.nom,
        prenom: clientUser.prenom,
        nomEntreprise: clientUser.nomEntreprise,
        email: clientUser.email,
        telephones: clientUser.telephones,
      },
    };
  });

  return api.ok(res, { tests: formatted });
});

// Liste paginée de tous les tests avec filtres simples
exports.getAllTests = asyncHandler(async (req, res) => {
  const {
    q,
    applicantType,
    eligible,
    region,
    page = 1,
    limit = 20,
  } = req.query;

  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const skip = (pageNum - 1) * limitNum;

  const whereClause = {};
  if (region) whereClause.region = region;

  let eligibilityFilter = null;
  if (eligible === "true") {
    eligibilityFilter = literal(
      "JSON_LENGTH(`TestElegibilite`.`programmesEligibles`) > 0"
    );
  } else if (eligible === "false") {
    eligibilityFilter = literal(
      "JSON_LENGTH(`TestElegibilite`.`programmesEligibles`) = 0"
    );
  }

  const include = [
    {
      model: User,
      as: "client",
      where: applicantType ? { applicantType } : undefined,
      required: true,
    },
  ];
  const whereCombined = { ...whereClause };
  const searchFilter =
    q && typeof q === "string" && q.trim().length > 0
      ? q.trim().toLowerCase()
      : null;

  const { rows: data, count: total } = await TestElegibilite.findAndCountAll({
    where: whereCombined,
    include,
    order: [["createdAt", "DESC"]],
    limit: limitNum,
    offset: skip,
  });

  const filtered = data.filter((t) => {
    let ok = true;
    if (eligibilityFilter) {
      const len = Array.isArray(t.programmesEligibles)
        ? t.programmesEligibles.length
        : 0;
      if (eligible === "true" && !(len > 0)) ok = false;
      if (eligible === "false" && !(len === 0)) ok = false;
    }
    if (ok && searchFilter) {
      const u = t.client || {};
      const target = `${u.nom || ""} ${u.prenom || ""} ${u.nomEntreprise || ""} ${
        u.email || ""
      }`.toLowerCase();
      if (!target.includes(searchFilter)) ok = false;
    }
    return ok;
  });

  const formattedTests = filtered.map((t) => {
    const json = t.toJSON ? t.toJSON() : t;
    const clientUser = json.client || {};
    return {
      ...json,
      _id: String(json.id),
      personne: {
        _id: String(clientUser.id || ""),
        applicantType: clientUser.applicantType,
        nom: clientUser.nom,
        prenom: clientUser.prenom,
        nomEntreprise: clientUser.nomEntreprise,
        email: clientUser.email,
        telephones: clientUser.telephones,
      },
    };
  });

  return api.ok(res, {
    tests: formattedTests,
    page: pageNum,
    limit: limitNum,
    total,
    hasMore: skip + formattedTests.length < total,
  });
});

exports.updateContactPreference = asyncHandler(async (req, res) => {
  try {
    const { id } = req.params;
    await TestElegibilite.update({ wannaBeContacted: true }, { where: { id } });
    const test = await TestElegibilite.findByPk(id);

    if (!test) {
      return res.status(404).json({ message: "Test non trouvé" });
    }

    res.json({ success: true, test });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erreur serveur" });
  }
});

// Récupérer les numéros existants par email via le modèle User
exports.getPhonesByEmail = asyncHandler(async (req, res) => {
  const { email } = req.query;
  if (!email || typeof email !== "string") {
    return api.error(res, "Paramètre email manquant", 400);
  }
  const users = await User.findAll({ where: { email } });
  if (!users || users.length === 0) {
    return api.ok(res, { found: false, telephones: [] });
  }
  const set = new Set();
  for (const u of users) {
    const arr = Array.isArray(u.telephones) ? u.telephones : [];
    for (const ph of arr) set.add(ph);
  }
  return api.ok(res, { found: true, telephones: Array.from(set) });
});
