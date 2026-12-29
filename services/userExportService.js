const { Op } = require("sequelize");
const ExcelJS = require("exceljs");
const User = require("../models/User");
const TestElegibilite = require("../models/TestElegibilite");
const Dossier = require("../models/Dossier");
const { parseTelephones } = require("./eligibiliteService");
const { ValidationError } = require("../utils/customErrors");

const VALID_APPLICANT_TYPES = new Set(["physique", "morale"]);
const ISO_DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Extrait la valeur maximale numérique d'un objet chiffreAffaires (nombres ou chaînes).
 */
function formatChiffreAffaires(ca) {
  if (ca === null || ca === undefined || ca === "") {
    return "N/A";
  }

  let parsed = ca;
  if (typeof parsed === "string") {
    const trimmed = parsed.trim();
    if (!trimmed) return "N/A";
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const numeric = Number(trimmed.replace(/\s+/g, "").replace(",", "."));
      return Number.isFinite(numeric) && numeric >= 0 ? String(numeric) : "N/A";
    }
  }

  if (typeof parsed === "number") {
    return Number.isFinite(parsed) && parsed >= 0 ? String(parsed) : "N/A";
  }

  if (!parsed || typeof parsed !== "object") {
    return "N/A";
  }

  const rawValues = Array.isArray(parsed) ? parsed : Object.values(parsed);
  const numericValues = rawValues
    .map((v) => {
      if (typeof v === "number") return v;
      if (typeof v === "string") {
        const cleaned = v.trim().replace(/\s+/g, "").replace(",", ".");
        if (!cleaned) return NaN;
        return Number(cleaned);
      }
      return NaN;
    })
    .filter((v) => Number.isFinite(v) && v >= 0);

  if (numericValues.length === 0) {
    return "N/A";
  }

  return String(Math.max(...numericValues));
}

/**
 * Valide et normalise les paramètres de filtre d'export Excel.
 */
function parseExportFilters({ startDate, endDate, applicantType, adminId } = {}) {
  let normalizedApplicantType = null;
  if (applicantType && applicantType !== "all") {
    const candidate = String(applicantType).trim().toLowerCase();
    if (!VALID_APPLICANT_TYPES.has(candidate)) {
      throw new ValidationError(
        "Type de candidat invalide. Valeurs autorisées : all, physique, morale."
      );
    }
    normalizedApplicantType = candidate;
  }

  let parsedAdminId = null;
  if (adminId !== undefined && adminId !== null && String(adminId).trim() !== "") {
    const rawId = String(adminId).trim();
    if (!/^\d+$/.test(rawId) || Number(rawId) <= 0) {
      throw new ValidationError("ID de consultant invalide.");
    }
    parsedAdminId = parseInt(rawId, 10);
  }

  const hasStart = startDate !== undefined && startDate !== null && String(startDate).trim() !== "";
  const hasEnd = endDate !== undefined && endDate !== null && String(endDate).trim() !== "";

  if (hasStart !== hasEnd) {
    throw new ValidationError(
      "Veuillez fournir à la fois une date de début et une date de fin."
    );
  }

  let dateRange = null;
  if (hasStart && hasEnd) {
    const rawStart = String(startDate).trim();
    const rawEnd = String(endDate).trim();

    const start = ISO_DATE_ONLY_REGEX.test(rawStart)
      ? new Date(`${rawStart}T00:00:00.000Z`)
      : new Date(rawStart);
    const endStart = ISO_DATE_ONLY_REGEX.test(rawEnd)
      ? new Date(`${rawEnd}T00:00:00.000Z`)
      : new Date(rawEnd);

    if (Number.isNaN(start.getTime()) || Number.isNaN(endStart.getTime())) {
      throw new ValidationError("Format de date invalide pour l'export.");
    }

    if (start > endStart) {
      throw new ValidationError(
        "La date de début doit être antérieure ou égale à la date de fin."
      );
    }

    const endExclusive = new Date(endStart.getTime());
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

    dateRange = {
      start,
      endExclusive,
      rawStart: ISO_DATE_ONLY_REGEX.test(rawStart) ? rawStart : start.toISOString().slice(0, 10),
      rawEnd: ISO_DATE_ONLY_REGEX.test(rawEnd) ? rawEnd : endStart.toISOString().slice(0, 10),
    };
  }

  return {
    applicantType: normalizedApplicantType,
    adminId: parsedAdminId,
    dateRange,
  };
}

function buildExportFilename(dateRange) {
  if (dateRange?.rawStart && dateRange?.rawEnd) {
    return `Clients_${dateRange.rawStart}_${dateRange.rawEnd}.xlsx`;
  }
  return "Clients.xlsx";
}

function createStyledWorksheet(workbook) {
  const worksheet = workbook.addWorksheet("Clients");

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

  worksheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF4472C4" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin" },
      left: { style: "thin" },
      bottom: { style: "thin" },
      right: { style: "thin" },
    };
  });

  return worksheet;
}

function styleDataRows(worksheet) {
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const isEvenRow = rowNumber % 2 === 0;
    const fillColor = isEvenRow ? "FFF2F2F2" : "FFFFFFFF";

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
        fgColor: { argb: fillColor },
      };

      if (cell.value === "N/A") {
        cell.font = { bold: true, color: { argb: "FF666666" } };
      }
    });
  });
}

/**
 * Construit le classeur Excel (.xlsx) des tests candidats filtrés.
 */
async function buildUsersExportWorkbook(query, deps = {}) {
  const models = {
    User: deps.User || User,
    TestElegibilite: deps.TestElegibilite || TestElegibilite,
    Dossier: deps.Dossier || Dossier,
  };

  const { applicantType, adminId, dateRange } = parseExportFilters(query);
  const filename = buildExportFilename(dateRange);
  const workbook = new ExcelJS.Workbook();
  const worksheet = createStyledWorksheet(workbook);

  // 1. Résolution des clients assignés au consultant via la table dossiers
  let consultantClientIds = null;
  if (adminId !== null) {
    const dossiers = await models.Dossier.findAll({
      where: { consultant_id: adminId },
      attributes: ["client_id"],
    });

    consultantClientIds = [
      ...new Set(
        dossiers
          .map((d) => d.client_id)
          .filter((id) => id !== null && id !== undefined)
      ),
    ];

    if (consultantClientIds.length === 0) {
      return { workbook, rowCount: 0, filename };
    }
  }

  // 2. Récupération des utilisateurs éligibles au filtre
  const userWhere = {};
  if (applicantType) {
    userWhere.applicantType = applicantType;
  }
  if (consultantClientIds !== null) {
    userWhere.id = { [Op.in]: consultantClientIds };
  }

  const users = await models.User.findAll({ where: userWhere });
  if (!users || users.length === 0) {
    return { workbook, rowCount: 0, filename };
  }

  const usersById = new Map();
  const userIds = [];
  users.forEach((u) => {
    usersById.set(String(u.id), u);
    userIds.push(u.id);
  });

  // 3. Récupération des tests liés (colonne client_id uniquement)
  const testWhere = {
    client_id: { [Op.in]: userIds },
  };
  if (dateRange) {
    testWhere.createdAt = {
      [Op.gte]: dateRange.start,
      [Op.lt]: dateRange.endExclusive,
    };
  }

  const tests = await models.TestElegibilite.findAll({
    where: testWhere,
    order: [["createdAt", "DESC"]],
  });

  // 4. Remplissage du classeur (1 ligne par test)
  let rowCount = 0;
  tests.forEach((test) => {
    const user = usersById.get(String(test.client_id));
    if (!user) return;

    const phones = parseTelephones(user.telephones);
    const programmes = test.programmesEligibles
      ? Array.isArray(test.programmesEligibles)
        ? test.programmesEligibles.length > 0
          ? test.programmesEligibles.join(", ")
          : "N/A"
        : String(test.programmesEligibles)
      : "N/A";

    worksheet.addRow({
      prenom: user.prenom || "N/A",
      nom: user.nom || "N/A",
      nom_entreprise: user.nomEntreprise || "N/A",
      email: user.email || "N/A",
      programmesEligibles: programmes,
      type: user.applicantType || "N/A",
      telephone: phones.length > 0 ? phones.join(", ") : "N/A",
      zone: test.region || "N/A",
      statut_juridique: test.statutJuridique || "N/A",
      secteur_activite: test.secteurTravail || "N/A",
      annee_creation: test.anneeCreation || "N/A",
      montant_investissement: test.montantInvestissement || "N/A",
      wannaBeContacted: test.wannaBeContacted ? "OUI" : "NON",
      chiffre_affaires_max: formatChiffreAffaires(test.chiffreAffaires),
      date_du_test: test.createdAt
        ? new Date(test.createdAt).toLocaleDateString("fr-FR")
        : "N/A",
    });
    rowCount += 1;
  });

  styleDataRows(worksheet);

  return { workbook, rowCount, filename };
}

module.exports = {
  buildUsersExportWorkbook,
  parseExportFilters,
  formatChiffreAffaires,
  buildExportFilename,
};
