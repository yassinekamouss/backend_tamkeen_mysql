const { Op, fn, col, where, literal } = require("sequelize");
const User = require("../models/User");
const TestElegibilite = require("../models/TestElegibilite");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const { verifierElegibilite } = require("../services/eligibiliteService");
const jwt = require("jsonwebtoken");
const {
  ValidationError,
  NotFoundError,
  ForbiddenError,
  UnauthorizedError,
} = require("../utils/customErrors");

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
    // L'utilisateur dispose déjà d'un compte avec un mot de passe défini :
    // il doit se connecter et effectuer son test depuis son espace personnel.
    if (err.code === "ACCOUNT_EXISTS") {
      return api.error(
        res,
        "Un compte existe déjà pour cet email. Veuillez vous connecter à votre espace pour effectuer un nouveau test.",
        403
      );
    }

    // Gestion des erreurs métier (email en conflit avec données différentes)
    if (err.message && err.message.includes("email est déjà utilisé")) {
      return api.error(res, err.message, 400);
    }

    console.error(err);
    return api.error(res, "Erreur lors de la vérification d'éligibilité", 500);
  }
});

// Version authentifiée pour les clients déjà connectés (espace client)
// Bypasse le contrôle "ACCOUNT_EXISTS" et utilise directement l'utilisateur
exports.verifierElegibiliteAuth = asyncHandler(async (req, res) => {
  try {
    const data = req.body;
    console.log("Données reçues pour vérification d'éligibilité (Auth) :", data);

    // Validation du type de demandeur
    if (!["physique", "morale"].includes(data.applicantType)) {
      return api.error(res, "Type de demandeur inconnu.", 400);
    }

    // Récupérer l'utilisateur connecté via req.user (middleware authClient)
    const user = await User.findByPk(req.user.id);
    if (!user) {
      return api.error(res, "Utilisateur non trouvé.", 404);
    }

    // Appel du service en passant explicitement l'utilisateur authentifié
    const result = await verifierElegibilite(req, data, { authenticatedUser: user });

    return api.created(res, result);
  } catch (err) {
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
  const targetId = parseInt(id, 10);
  if (isNaN(targetId) || targetId <= 0) {
    throw new ValidationError("ID utilisateur invalide.");
  }

  // Contrôle strict de propriété avec override admin
  const isAdmin =
    req.user?.isAdminTable === true ||
    req.admin?.isAdminTable === true ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant" ||
    req.admin?.role === "Administrateur" ||
    req.admin?.role === "Consultant";

  if (!isAdmin && parseInt(req.user.id, 10) !== targetId) {
    throw new ForbiddenError("Accès refusé : vous ne pouvez consulter que vos propres tests.");
  }

  const tests = await TestElegibilite.findAll({
    where: {
      [Op.or]: [
        { client_id: targetId },
        { personneId: targetId },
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
        _id: String(clientUser.id || targetId),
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

  const whereCombined = {};
  if (region) whereCombined.region = region;

  if (eligible === "true") {
    whereCombined[Op.and] = whereCombined[Op.and] || [];
    whereCombined[Op.and].push(
      where(literal("JSON_LENGTH(`TestElegibilite`.`programmesEligibles`)"), '>', 0)
    );
  } else if (eligible === "false") {
    whereCombined[Op.and] = whereCombined[Op.and] || [];
    whereCombined[Op.and].push(
      where(literal("JSON_LENGTH(`TestElegibilite`.`programmesEligibles`)"), '=', 0)
    );
  }

  const clientWhere = {};
  if (applicantType) {
    clientWhere.applicantType = applicantType;
  }

  const searchFilter =
    q && typeof q === "string" && q.trim().length > 0
      ? q.trim().toLowerCase()
      : null;

  if (searchFilter) {
    clientWhere[Op.and] = clientWhere[Op.and] || [];
    const searchWords = searchFilter.split(/\s+/);
    searchWords.forEach(word => {
      clientWhere[Op.and].push({
        [Op.or]: [
          { nom: { [Op.substring]: word } },
          { prenom: { [Op.substring]: word } },
          { nomEntreprise: { [Op.substring]: word } },
          { email: { [Op.substring]: word } },
        ]
      });
    });
  }

  const include = [
    {
      model: User,
      as: "client",
      where: Object.keys(clientWhere).length > 0 ? clientWhere : undefined,
      required: true,
    },
  ];

  const { rows: data, count: total } = await TestElegibilite.findAndCountAll({
    where: whereCombined,
    include,
    order: [["createdAt", "DESC"]],
    limit: limitNum,
    offset: skip,
    subQuery: false, // Ensures include conditions don't break pagination in some MySQL versions
  });

  const formattedTests = data.map((t) => {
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
  const { id } = req.params;
  const testId = parseInt(id, 10);
  if (isNaN(testId) || testId <= 0) {
    throw new ValidationError("ID de test invalide.");
  }

  const test = req.test || (await TestElegibilite.findByPk(testId));
  if (!test) {
    throw new NotFoundError("Test non trouvé.");
  }

  // Si le middleware protectContactPreference n'a pas déjà validé (ex: appel direct en test unitaire),
  // on applique le contrôle d'autorisation en défense en profondeur
  if (!req.isContactAuthorized) {
    let authorized = false;

    // 1. Authentification session / JWT classique
    let currentUser = req.user;
    if (!currentUser) {
      const authHeader = req.headers.authorization;
      const bearer = authHeader && authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
      const token = bearer || req.cookies?.authToken || req.cookies?.clientToken || req.cookies?.adminToken;
      if (token && process.env.JWT_SECRET) {
        try {
          const decoded = jwt.verify(token, process.env.JWT_SECRET);
          if (decoded.isAdminTable) {
            authorized = true;
          } else if (decoded.id && test.client_id && parseInt(decoded.id, 10) === parseInt(test.client_id, 10)) {
            authorized = true;
          }
        } catch (e) {
          // Ignorer pour vérifier ensuite le jeton de test
        }
      }
    } else {
      const isAdmin =
        currentUser.isAdminTable === true ||
        req.admin?.isAdminTable === true ||
        currentUser.role === "Administrateur" ||
        currentUser.role === "Consultant";

      if (isAdmin || (test.client_id && parseInt(currentUser.id, 10) === parseInt(test.client_id, 10))) {
        authorized = true;
      }
    }

    // 2. Jeton temporaire signé de test (header x-test-token ou body/query token)
    if (!authorized) {
      const testToken =
        req.headers["x-test-token"] ||
        (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")
          ? req.headers.authorization.split(" ")[1]
          : null) ||
        req.body?.token ||
        req.query?.token;

      if (testToken && process.env.JWT_SECRET) {
        try {
          const decoded = jwt.verify(testToken, process.env.JWT_SECRET);
          if (decoded && decoded.type === "test_access" && parseInt(decoded.testId, 10) === testId) {
            authorized = true;
          }
        } catch (err) {
          // Token expiré ou invalide
        }
      }
    }

    if (!authorized) {
      throw new UnauthorizedError("Accès refusé : authentification ou jeton de test valide requis.");
    }
  }

  await test.update({ wannaBeContacted: true });

  // Réponse sanitisée exempte de PII
  return api.ok(res, {
    message: "Préférence de contact enregistrée.",
    testId: test.id,
    wannaBeContacted: true,
  });
});

// Récupérer les numéros existants par email via le modèle User (Protégé)
exports.getPhonesByEmail = asyncHandler(async (req, res) => {
  const { email } = req.query;
  if (!email || typeof email !== "string" || !email.trim()) {
    throw new ValidationError("Paramètre email manquant.");
  }

  const requestedEmail = email.trim().toLowerCase();

  // Contrôle strict : seul le propriétaire de l'email ou un admin peut consulter ses téléphones
  const isAdmin =
    req.user?.isAdminTable === true ||
    req.admin?.isAdminTable === true ||
    req.user?.role === "Administrateur" ||
    req.user?.role === "Consultant" ||
    req.admin?.role === "Administrateur" ||
    req.admin?.role === "Consultant";

  const userEmail = (req.user?.email || "").toLowerCase();
  if (!isAdmin && (!userEmail || userEmail !== requestedEmail)) {
    throw new ForbiddenError("Accès refusé : vous ne pouvez consulter que vos propres numéros.");
  }

  const users = await User.findAll({ where: { email: requestedEmail } });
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
