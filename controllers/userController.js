const { Op, fn, col, where } = require("sequelize");
const User = require("../models/User");
const TestElegibilite = require("../models/TestElegibilite");
const Dossier = require("../models/Dossier");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const Admin = require("../models/Admin");
const ExcelJS = require("exceljs");
const { logActivity } = require("../utils/activity");
const sendEmail = require("../utils/email");
const { parseTelephones } = require("../services/eligibiliteService");

// Obtenir tous les utilisateurs
exports.getAllUsers = asyncHandler(async (req, res) => {
  const { role } = req.query;
  const where = {};
  if (role && role === "CLIENT") {
    where.role = role;
  }
  const users = await User.findAll({
    where,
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
    return api.error(res, "ID de consultant invalide.", 400);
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
    order: [["createdAt", "DESC"]],
  });

  const data = users.map((u) => ({
    ...(u.get ? u.get({ plain: true }) : u),
    _id: u.id,
  }));
  return res.status(200).json(data);
});

exports.exportUsers = asyncHandler(async (req, res) => {
  try {
    const { startDate, endDate, applicantType, adminId } = req.query;

    const filter = {};
    if (applicantType && applicantType !== "all") {
      filter.applicantType = applicantType;
    }
    if (adminId) {
      filter.consultantAssocieId = adminId;
    }

    // Récupérer les utilisateurs
    const users = await User.findAll({
      where: filter,
    });

    const userIds = users.map((u) => u.id);

    // Préparer le filtre des tests (compatibilité client_id / personneId)
    const testFilter = {
      [Op.or]: [
        { client_id: { [Op.in]: userIds } },
        { personneId: { [Op.in]: userIds } },
      ],
    };

    // Si on a reçu un intervalle de date
    if (startDate && endDate) {
      const end = new Date(endDate);
      end.setDate(end.getDate() + 1);

      testFilter.createdAt = { [Op.gte]: new Date(startDate), [Op.lt]: end };
    }

    // Charger les tests liés avec le filtre date
    const tests = await TestElegibilite.findAll({ where: testFilter });

    // Associer chaque test à son utilisateur
    const testsMap = {};
    tests.forEach((t) => {
      const cid = t.client_id || t.personneId;
      if (cid) testsMap[String(cid)] = t;
    });

    // Création Excel
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Clients");

    // Colonnes
    worksheet.columns = [
      { header: "prenom", key: "prenom", width: 20 },
      { header: "nom", key: "nom", width: 25 },
      { header: "nom_entreprise", key: "nom_entreprise", width: 30 },
      { header: "email", key: "email", width: 30 },
      { header: "programmesEligibles", key: "programmesEligibles", width: 30 },
      { header: "type", key: "type", width: 25 },
      { header: "telephone", key: "telephone", width: 30 },
      { header: "zone", key: "zone", width: 25 },
      { header: "statut_juridique", key: "statut_juridique", width: 20 },
      { header: "secteur_activite", key: "secteur_activite", width: 30 },
      { header: "annee_creation", key: "annee_creation", width: 15 },
      { header: "montant_investissement", key: "montant_investissement", width: 25 },
      { header: "veux être contacté", key: "wannaBeContacted", width: 25 },
      { header: "chiffre_affaires_max", key: "chiffre_affaires_max", width: 25 },
      { header: "date_du_test", key: "date_du_test", width: 20 },
    ];

    // Style des en-têtes
    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } }; // Texte blanc gras
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "4472C4" }, // Bleu foncé
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    // Remplir les données : UNE LIGNE PAR TEST
    tests.forEach((test) => {
      const cid = test.client_id || test.personneId;
      const user = users.find((u) => String(u.id) === String(cid));
      if (!user) return; // sécurité

      worksheet.addRow({
        prenom: user.prenom || "N/A",
        nom: user.nom || "N/A",
        nom_entreprise: user.nomEntreprise || "N/A",
        email: user.email || "N/A",
        programmesEligibles: test.programmesEligibles
          ? (Array.isArray(test.programmesEligibles) ? test.programmesEligibles.join(", ") : String(test.programmesEligibles))
          : "N/A",
        type: user.applicantType || "N/A",
        telephone: (() => {
          const phones = parseTelephones(user.telephones);
          return phones.length > 0 ? phones.join(", ") : "N/A";
        })(),
        zone: test.region || "N/A",
        statut_juridique: test.statutJuridique || "N/A",
        secteur_activite: test.secteurTravail || "N/A",
        annee_creation: test.anneeCreation || "N/A",
        chiffre_affaires_max: test.chiffreAffaires
          ? formatChiffreAffaires(test.chiffreAffaires)
          : "N/A",
        montant_investissement: test.montantInvestissement || "N/A",
        wannaBeContacted: test.wannaBeContacted ? "OUI" : "NON",
        date_du_test: test.createdAt
          ? new Date(test.createdAt).toLocaleDateString("fr-FR")
          : "N/A",
      });
    });

    // Appliquer style sur les données
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;

      const isEvenRow = rowNumber % 2 === 0;
      row.eachCell((cell) => {
        cell.alignment = { vertical: "middle", horizontal: "center" };
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };

        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: isEvenRow ? "FFF2F2F2" : "FFFFFFFF" },
        };

        if (cell.value === "N/A") {
          cell.font = { bold: true, color: { argb: "FF666666" } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isEvenRow ? "FFF2F2F2" : "FFFFFFFF" },
          };
        }
      });
    });

    function formatChiffreAffaires(ca) {
      if (!ca || typeof ca !== "object" || Object.keys(ca).length === 0) {
        return "N/A";
      }
      const valeurs = Object.values(ca).filter(
        (v) => typeof v === "number" && !isNaN(v) && v >= 0
      );
      if (valeurs.length === 0) return "N/A";
      const max = Math.max(...valeurs);
      return max.toString();
    }

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", "attachment; filename=Clients.xlsx");

    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error("Erreur exportUsers :", err);
    res.status(500).json({ message: "Erreur lors de l'export Excel." });
  }
});

// Obtenir un utilisateur par ID
exports.getUserById = asyncHandler(async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user) {
    return res.status(404).json({ message: "Utilisateur non trouvé" });
  }
  const plain = user.get ? user.get({ plain: true }) : user;
  return res.status(200).json({
    ...plain,
    _id: user.id,
  });
});


// Mettre à jour un utilisateur
exports.updateUser = asyncHandler(async (req, res) => {
  try {
    const { ...rest } = req.body;
    const updatePayload = { ...rest };
    if (typeof rest.telephone === "string" && rest.telephone.trim() !== "") {
      updatePayload.telephones = [rest.telephone.trim()];
      delete updatePayload.telephone;
    }

    const updateData = { ...updatePayload };

    await User.update(updateData, { where: { id: req.params.id } });
    const updated = await User.findByPk(req.params.id);

    if (!updated) {
      return res.status(404).json({ message: "Utilisateur non trouvé" });
    }

    res.status(200).json({
      ...updated.toJSON(),
      _id: updated.id,
    });
  } catch (error) {
    console.error(error);
    res
      .status(500)
      .json({ message: "Erreur lors de la mise à jour de l'utilisateur" });
  }
});
