const { Op, fn, col, where } = require("sequelize");
const Personne = require("../models/Personne");
const TestElegibilite = require("../models/TestElegibilite");
const asyncHandler = require("../utils/asyncHandler");
const api = require("../utils/apiResponse");
const Admin = require("../models/Admin");
const ExcelJS = require("exceljs");
const { logActivity } = require("../utils/activity");
const sendEmail = require("../utils/email");
const { parseTelephones } = require("../services/eligibiliteService");


// Obtenir toutes les personnes
exports.getAllUsers = asyncHandler(async (req, res) => {
  const personnes = await Personne.findAll({
    include: [
      { model: Admin, as: "consultantAssocie", attributes: ["id", "username"] },
    ],
    order: [["createdAt", "DESC"]],
  });
  const data = personnes.map((p) => {
    const plain = p.get ? p.get({ plain: true }) : p;
    return {
      ...plain,
      _id: p.id,
      consultantAssocie: plain.consultantAssocie
        ? { ...plain.consultantAssocie, _id: plain.consultantAssocie.id }
        : null,
    };
  });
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


    // Récupérer les personnes
    const personnes = await Personne.findAll({
      where: filter,
      include: [
        {
          model: Admin,
          as: "consultantAssocie",
          attributes: ["id", "username"],
        },
      ],
    });

    // Préparer le filtre des tests
    const testFilter = {
      personneId: { [Op.in]: personnes.map((p) => p.id) },
    };

    // Si on a reçu un domaine de date (intervalle)
    if (startDate && endDate) {
      const end = new Date(endDate);
      end.setDate(end.getDate() + 1);

      testFilter.createdAt = { [Op.gte]: new Date(startDate), [Op.lt]: end };
    }

    // Charger les tests liés avec le filtre date
    const tests = await TestElegibilite.findAll({ where: testFilter });

    // Associer chaque test à sa personne
    const testsMap = {};
    tests.forEach((t) => {
      testsMap[String(t.personneId)] = t;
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
      // { header: "est_eligible", key: "est_eligible", width: 15 },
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
      const personne = personnes.find(
        (p) => String(p.id) === String(test.personneId)
      );
      if (!personne) return; // sécurité

      worksheet.addRow({
        prenom: personne.prenom || "N/A",
        nom: personne.nom || "N/A",
        nom_entreprise: personne.nomEntreprise || "N/A",
        email: personne.email || "N/A",
        programmesEligibles: test.programmesEligibles
          ? test.programmesEligibles.join(", ")
          : "N/A",
        type: personne.applicantType || "N/A",
        telephone: (() => {
          const phones = parseTelephones(personne.telephones);
          return phones.length > 0 ? phones.join(", ") : "N/A";
        })(),
        zone: test.region || "N/A",
        statut_juridique: test.statutJuridique || "N/A",
        secteur_activite: test.secteurTravail || "N/A",
        annee_creation: test.anneeCreation || "N/A",
        chiffre_affaires_max: test.chiffreAffaires
          ? formatChiffreAffaires(test.chiffreAffaires)
          : "N/A",

        // Nouveau champ ajouté
        montant_investissement: test.montantInvestissement || "N/A",
        wannaBeContacted: test.wannaBeContacted ? "OUI" : "NON",

        // est_eligible: test.programmesEligibles?.length > 0 ? 1 : 0,
        date_du_test: test.createdAt
          ? new Date(test.createdAt).toLocaleDateString("fr-FR")
          : "N/A",
      });
    });

    // Appliquer style sur les données (bordures + alignement + N/A + zebra)
    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // on saute l'entête

      const isEvenRow = rowNumber % 2 === 0; // pour alterner les couleurs
      row.eachCell((cell) => {
        // Bordure et alignement
        cell.alignment = { vertical: "middle", horizontal: "center" };
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };

        // Zebra stripe
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: isEvenRow ? "FFF2F2F2" : "FFFFFFFF" }, // gris clair / blanc
        };

        // Style spécial pour N/A
        if (cell.value === "N/A") {
          cell.font = { bold: true, color: { argb: "FF666666" } }; // texte gris foncé gras
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isEvenRow ? "FFF2F2F2" : "FFFFFFFF" }, // deux tons de gris clair pour alterner
          };
        }
      });
    });

    // Fonctions utilitaires
    function formatChiffreAffaires(ca) {
      if (!ca || typeof ca !== "object" || Object.keys(ca).length === 0) {
        return "N/A";
      }

      // Récupérer toutes les valeurs numériques valides
      const valeurs = Object.values(ca)
        .filter((v) => typeof v === "number" && !isNaN(v) && v >= 0);

      if (valeurs.length === 0) return "N/A";

      // Calcul du maximum
      const max = Math.max(...valeurs);


      return max.toString();
    }

    // Envoi du fichier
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

// Obtenir une personne par ID
exports.getUserById = asyncHandler(async (req, res) => {
  const personne = await Personne.findByPk(req.params.id, {
    include: [
      { model: Admin, as: "consultantAssocie", attributes: ["id", "username"] },
    ],
  });
  if (!personne) {
    return res.status(404).json({ message: "Personne non trouvée" });
  }
  const plain = personne.get ? personne.get({ plain: true }) : personne;
  return res.status(200).json({
    ...plain,
    _id: personne.id,
    consultantAssocie: plain.consultantAssocie
      ? { ...plain.consultantAssocie, _id: plain.consultantAssocie.id }
      : null,
  });
});

exports.getUserByconsultant = asyncHandler(async (req, res) => {
  const personnes = await Personne.findAll({
    where: { consultantAssocieId: req.params.id },
  });

  const data = personnes.map((p) => ({
    ...p.toJSON(),
    _id: p.id,
  }));

  return res.status(200).json(data);
});

// Mettre à jour une personne
exports.updateUser = asyncHandler(async (req, res) => {
  try {
    const { consultantAssocie, ...rest } = req.body; // consultantAssocie peut être un ID ou un objet {_id, username}
    // Normaliser le téléphone: accepter soit `telephone` (string), soit `telephones` (array)
    const updatePayload = { ...rest };
    if (typeof rest.telephone === "string" && rest.telephone.trim() !== "") {
      updatePayload.telephones = [rest.telephone.trim()];
      delete updatePayload.telephone;
    }
    const consultantAssocieId =
      consultantAssocie && typeof consultantAssocie === "object"
        ? consultantAssocie._id
        : consultantAssocie;

    // Vérifier si l'admin existe
    const admin = await Admin.findByPk(consultantAssocieId);
    if (!admin) {
      return res.status(404).json({ message: "Consultant (Admin) non trouvé" });
    }

    // Garder l'ancien état pour détecter un changement d'état
    const previous = await Personne.findByPk(req.params.id, {
      attributes: ["etat"],
    });

    // Mettre à jour la personne avec l'état + référence de l'admin
    await Personne.update(
      { ...updatePayload, consultantAssocieId: admin.id },
      { where: { id: req.params.id } }
    );
    const updated = await Personne.findByPk(req.params.id, {
      include: [
        {
          model: Admin,
          as: "consultantAssocie",
          attributes: ["id", "username"],
        },
      ],
    });

    if (!updated) {
      return res.status(404).json({ message: "Personne non trouvée" });
    }

    // Émettre un événement temps réel aux admins si l'état a changé
    try {
      const io = req.app.get("io");
      if (io && previous && previous.etat !== updated.etat) {
        io.to("admins").emit("user:updated", {
          _id: updated.id,
          etat: updated.etat,
          consultantAssocie: updated.consultantAssocie
            ? {
              _id: String(updated.consultantAssocie.id),
              username: updated.consultantAssocie.username,
            }
            : null,
          applicantType: updated.applicantType,
          nom: updated.nom,
          prenom: updated.prenom,
          nomEntreprise: updated.nomEntreprise,
          email: updated.email,
          telephone: (() => {
            const phones = parseTelephones(updated.telephones);
            return phones[0];
          })(),
          createdAt: updated.createdAt,
        });
      }
    } catch (emitErr) {
      // Ne pas bloquer la réponse HTTP si l'émission échoue
      console.error("Socket emit error (user:updated):", emitErr);
    }

    // Log activité unifiée si l'état a changé
    try {
      if (previous && previous.etat !== updated.etat) {
        const name =
          updated.applicantType === "morale"
            ? updated.nomEntreprise
            : `${updated.prenom || ""} ${updated.nom || ""}`.trim();
        await logActivity(req, {
          type: "user_updated",
          title: "Utilisateur mis à jour",
          message: `${name || "Utilisateur"} • état: ${previous.etat} → ${updated.etat
            }`,
          entity: { kind: "user", id: String(updated.id) },
          meta: {
            from: previous.etat,
            to: updated.etat,
            consultantAssocie: updated.consultantAssocie
              ? {
                _id: String(updated.consultantAssocie.id),
                username: updated.consultantAssocie.username,
              }
              : null,
          },
          actor: req.admin || null,
        });
      }
    } catch (e) {
      console.warn("Activity log failed (user_updated):", e?.message || e);
    }

    // Notifier l'admin consultant par email si un utilisateur lui est attribué
    if (admin && previous && previous.consultantAssocieId !== consultantAssocieId && admin.role === "Consultant") {
      try {
        const emailSubject = "Nouvel utilisateur attribué";
        const emailContent = `
          <div style="background:#f5f5f5;padding:40px 0;font-family:'Segoe UI',Arial,sans-serif;">
            <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;
                        padding:40px;box-shadow:0 4px 20px rgba(0,0,0,0.06);
                        color:#2d3748;line-height:1.7;font-size:15px;">
              
              <div style="text-align:center;margin-bottom:30px;">
                <h2 style="color:#2f855a;margin:0;font-size:26px;font-weight:600;">
                  ✅ Nouvel utilisateur attribué
                </h2>
                <div style="width:60px;height:3px;background:#2f855a;margin:16px auto;border-radius:2px;"></div>
              </div>

              <p>Bonjour ${admin.username},</p>

              <p>Un nouvel utilisateur vous a été attribué :</p>
              <div style="background:#fafafa;border-radius:8px;padding:18px;margin:16px 0;border:1px solid #e5e7eb;">
                <ul style="padding-left:18px;margin:0;list-style-type:none;">
                  <li style="margin-bottom:6px;"><strong>Nom :</strong> ${updated.nom || "N/A"}</li>
                  <li style="margin-bottom:6px;"><strong>Prénom :</strong> ${updated.prenom || "N/A"}</li>
                  <li style="margin-bottom:6px;"><strong>Email :</strong> ${updated.email || "N/A"}</li>
                  <li style="margin-bottom:6px;"><strong>Nom de l'entreprise :</strong> ${updated.nomEntreprise || "N/A"}</li>
                </ul>
              </div>

              <p style="margin-top:18px;">Merci de prendre contact avec cet utilisateur pour les prochaines étapes.</p>

              <p style="margin-top:24px;">Bien cordialement,</p>

              <div style="border-top:1px solid #e2e8f0;margin-top:32px;padding-top:24px;text-align:center;">
                <img src="${process.env.FRONTEND_ORIGIN}/tamkeen.png" alt="Tamkeen Center"
                     width="120" style="display:block;margin:0 auto 14px;" />
                <p style="font-weight:600;font-size:16px;margin:0 0 4px;color:#2d3748;">L'équipe Tamkeen</p>
                <p style="font-size:13px;color:#6b7280;margin:0 0 12px;">Centre d'accompagnement & développement</p>
              </div>

            </div>
          </div>
        `;

        await sendEmail(admin.email, emailSubject, emailContent);
        console.log(`Email envoyé à l'admin consultant (${admin.email})`);
      } catch (emailError) {
        console.error("Erreur lors de l'envoi de l'email à l'admin consultant :", emailError);
      }
    }

    res.status(200).json({
      ...updated.toJSON(),
      _id: updated.id,
      consultantAssocie: updated.consultantAssocie
        ? { ...updated.consultantAssocie.toJSON(), _id: updated.consultantAssocie.id }
        : null,
    });

  } catch (error) {
    console.error(error);
    res
      .status(500)
      .json({ message: "Erreur lors de la mise à jour de l'utilisateur" });
  }
});

// Supprimer une personne
/*
exports.deleteUser = async (req, res) => {
  try {
    const deleted = await Personne.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ message: "Personne non trouvée" });
    }
    res.json({ message: "Personne supprimée avec succès" });
  } catch (err) {
    res.status(500).json({ message: "Erreur lors de la suppression", error: err.message });
  }
};


*/
