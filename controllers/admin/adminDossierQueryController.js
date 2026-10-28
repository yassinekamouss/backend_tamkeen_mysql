const { Op } = require("sequelize");
const Dossier = require("../../models/Dossier");
const User = require("../../models/User");
const Document = require("../../models/Document");
const DocumentRequirement = require("../../models/DocumentRequirement");
const DossierData = require("../../models/DossierData");
const DossierRequest = require("../../models/DossierRequest");
const DocumentType = require("../../models/DocumentType");
const RequestMessage = require("../../models/RequestMessage");
const TpmeStepperInput = require("../../models/TpmeStepperInput");
const dossierPipelineService = require("../../services/dossierPipelineService");
const api = require("../../utils/apiResponse");
const asyncHandler = require("../../utils/asyncHandler");

/**
 * 1. GET /api/admin/dossiers : Liste paginée des dossiers avec filtres
 */
exports.getDossiers = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 10;
  const offset = (page - 1) * limit;

  const { status, plan_type, search } = req.query;

  const whereClause = {};
  if (status) {
    whereClause.status = status;
  }
  if (plan_type) {
    whereClause.plan_type = plan_type;
  }

  if (req.user && req.user.role === "Consultant") {
    whereClause.consultant_id = req.user.id;
  }

  const userWhereClause = {};
  if (search) {
    userWhereClause[Op.or] = [
      { nom: { [Op.like]: `%${search}%` } },
      { prenom: { [Op.like]: `%${search}%` } },
      { email: { [Op.like]: `%${search}%` } },
      { nomEntreprise: { [Op.like]: `%${search}%` } },
    ];
  }

  const { count, rows: dossiers } = await Dossier.findAndCountAll({
    where: whereClause,
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "nom", "prenom", "email", "telephones", "nomEntreprise"],
        where: Object.keys(userWhereClause).length > 0 ? userWhereClause : undefined,
      },
      {
        model: DossierData,
        as: "dossierData",
        attributes: ["id", "is_validated_by_consultant", "updatedAt"],
      },
    ],
    order: [["createdAt", "DESC"]],
    limit,
    offset,
    distinct: true,
  });

  return api.ok(res, {
    total: count,
    page,
    totalPages: Math.ceil(count / limit),
    dossiers: dossiers.map((d) => d.toJSON()),
  });
});

/**
 * 2. GET /api/admin/dossiers/:dossierId : Vue 360° complète d'un dossier
 */
exports.getDossierById = asyncHandler(async (req, res) => {
  const dossierId = parseInt(req.params.dossierId, 10);

  if (isNaN(dossierId) || dossierId <= 0) {
    return api.error(res, "ID de dossier invalide.", 400);
  }

  const dossier = await Dossier.findByPk(dossierId, {
    include: [
      {
        model: User,
        as: "client",
        attributes: ["id", "nom", "prenom", "email", "telephones", "nomEntreprise"],
      },
      {
        model: Document,
        as: "documents",
      },
      {
        model: DocumentRequirement,
        as: "requirements",
        include: [{ model: Document, as: "uploadedDocument" }],
      },
      {
        model: DossierData,
        as: "dossierData",
      },
      {
        model: TpmeStepperInput,
        as: "stepperInputs",
      },
      {
        model: DossierRequest,
        as: "dossierRequests",
        include: [
          {
            model: RequestMessage,
            as: "messages",
          },
          {
            model: DocumentType,
            as: "documentType",
            attributes: ["id", "name"],
          },
        ],
      },
    ],
    order: [
      [{ model: DocumentRequirement, as: "requirements" }, "id", "ASC"],
      [{ model: DossierRequest, as: "dossierRequests" }, "createdAt", "DESC"],
      [
        { model: DossierRequest, as: "dossierRequests" },
        { model: RequestMessage, as: "messages" },
        "createdAt",
        "ASC",
      ],
    ],
  });

  if (!dossier) {
    return api.error(res, "Dossier introuvable.", 404);
  }

  // Auto-initialisation défensive si les données d'instruction ne sont pas encore calculées
  if ((!dossier.dossierData || !dossier.dossierData.extracted_json) && dossier.status !== "PLAN_SELECTION") {
    try {
      const initializedData = await dossierPipelineService.ensureDossierDataInitialized(dossierId);
      if (initializedData) {
        dossier.setDataValue("dossierData", initializedData);
      }
    } catch (initErr) {
      console.warn("[getDossierById] Auto-initialisation DossierData avertissement:", initErr.message);
    }
  }

  if (req.user && req.user.role === "Consultant" && String(dossier.consultant_id) !== String(req.user.id)) {
    return api.error(res, "Accès refusé : ce dossier ne vous est pas assigné.", 403);
  }

  return api.ok(res, dossier.toJSON());
});
