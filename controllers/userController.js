const { Op } = require("sequelize");
const User = require("../models/User");
const Dossier = require("../models/Dossier");
const asyncHandler = require("../utils/asyncHandler");
const { buildUsersExportWorkbook } = require("../services/userExportService");

const { ValidationError, NotFoundError } = require("../utils/customErrors");

const SENSITIVE_USER_FIELDS = [
  "password_hash",
  "registrationToken",
  "reset_password_token_hash",
  "reset_password_expires_at",
];

// Obtenir tous les utilisateurs
exports.getAllUsers = asyncHandler(async (req, res) => {
  const { role } = req.query;
  const where = {};
  if (role && role === "CLIENT") {
    where.role = role;
  }
  const users = await User.findAll({
    where,
    attributes: { exclude: SENSITIVE_USER_FIELDS },
    order: [["createdAt", "DESC"]],
  });
  const data = users.map((u) => {
    const plain = u.get ? u.get({ plain: true }) : u;
    return {
      ...plain,
      _id: u.id,
    };
  });
  return res.status(200).json(data);
});

// Obtenir les clients assignés à un consultant (via les dossiers)
exports.getClientsByConsultant = asyncHandler(async (req, res) => {
  const adminId = parseInt(req.params.adminId, 10);
  if (isNaN(adminId) || adminId <= 0) {
    throw new ValidationError("ID de consultant invalide.");
  }

  const dossiers = await Dossier.findAll({
    where: { consultant_id: adminId },
    attributes: ["client_id"],
  });

  const clientIds = [...new Set(dossiers.map((d) => d.client_id))];
  if (clientIds.length === 0) {
    return res.status(200).json([]);
  }

  const users = await User.findAll({
    where: { id: { [Op.in]: clientIds } },
    attributes: { exclude: SENSITIVE_USER_FIELDS },
    order: [["createdAt", "DESC"]],
  });

  const data = users.map((u) => ({
    ...(u.get ? u.get({ plain: true }) : u),
    _id: u.id,
  }));
  return res.status(200).json(data);
});

exports.exportUsers = asyncHandler(async (req, res) => {
  const { workbook, filename } = await buildUsersExportWorkbook(req.query);
  const buffer = await workbook.xlsx.writeBuffer();

  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Content-Length", buffer.byteLength || buffer.length);

  return res.status(200).send(Buffer.from(buffer));
});

// Obtenir un utilisateur par ID
exports.getUserById = asyncHandler(async (req, res) => {
  const user = await User.findByPk(req.params.id, {
    attributes: { exclude: SENSITIVE_USER_FIELDS },
  });
  if (!user) {
    throw new NotFoundError("Utilisateur non trouvé.");
  }
  const plain = user.get ? user.get({ plain: true }) : user;
  return res.status(200).json({
    ...plain,
    _id: user.id,
  });
});

// Mettre à jour un utilisateur
exports.updateUser = asyncHandler(async (req, res) => {
  const { ...rest } = req.body;
  const updatePayload = { ...rest };
  for (const sensitiveKey of SENSITIVE_USER_FIELDS) {
    delete updatePayload[sensitiveKey];
  }
  if (typeof rest.telephone === "string" && rest.telephone.trim() !== "") {
    updatePayload.telephones = [rest.telephone.trim()];
    delete updatePayload.telephone;
  }

  const updateData = { ...updatePayload };

  await User.update(updateData, { where: { id: req.params.id } });
  const updated = await User.findByPk(req.params.id, {
    attributes: { exclude: SENSITIVE_USER_FIELDS },
  });

  if (!updated) {
    throw new NotFoundError("Utilisateur non trouvé.");
  }

  return res.status(200).json({
    ...updated.toJSON(),
    _id: updated.id,
  });
});
