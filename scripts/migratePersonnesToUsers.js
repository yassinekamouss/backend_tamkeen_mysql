const { sequelize } = require("../config/db");
const User = require("../models/User");
const Dossier = require("../models/Dossier");
const DossierData = require("../models/DossierData");
const Document = require("../models/Document");
const ConsultantRequest = require("../models/ConsultantRequest");

async function runMigration() {
  console.log("🚀 Début de la migration Phase 1 (Personnes/Admins -> Users & Renommage SQL)...");

  const queryInterface = sequelize.getQueryInterface();
  const transaction = await sequelize.transaction();

  try {
    // DIRECTIVE 2 : Purge des essais du collègue (tables brouillons)
    console.log("🧹 1. Purge des tables brouillons inutiles (essais du collègue)...");
    const draftTables = ["clients", "comptes", "espaces_clients", "client_profiles", "user_profiles"];
    for (const table of draftTables) {
      await sequelize.query(`DROP TABLE IF EXISTS \`${table}\``, { transaction });
    }
    console.log("✅ Tables brouillons purgées.");

    // S'assurer que la table 'users' existe
    await User.sync({ transaction });

    // Cartographie anciens IDs de personnes -> nouveaux IDs d'users
    const personneToUserMap = new Map();

    // 2. Migration des ADMINS -> USERS
    console.log("📦 2. Migration de la table 'admins' vers 'users'...");
    const [admins] = await sequelize.query("SHOW TABLES LIKE 'admins'", { transaction });
    if (admins.length > 0) {
      const [adminRows] = await sequelize.query("SELECT * FROM `admins`", { transaction });
      for (const admin of adminRows) {
        const email = admin.email ? admin.email.toLowerCase().trim() : null;
        if (!email) continue;

        let [existingUser] = await User.findAll({
          where: { email },
          transaction,
        });

        if (!existingUser) {
          const role = admin.role === "superadmin" || admin.role === "admin" ? "ADMIN" : "CONSULTANT";
          await User.create(
            {
              email,
              password_hash: admin.password,
              role,
              nom: admin.nom || "Admin",
              prenom: admin.prenom || "",
              isActive: admin.isActive !== undefined ? Boolean(admin.isActive) : true,
            },
            { transaction }
          );
          console.log(`   --> Admin ${email} migré en User (${role})`);
        }
      }
    }

    // 3. Migration des PERSONNES -> USERS
    console.log("📦 3. Migration de la table 'personnes' vers 'users'...");
    const [personnes] = await sequelize.query("SHOW TABLES LIKE 'personnes'", { transaction });
    if (personnes.length > 0) {
      const [personneRows] = await sequelize.query("SELECT * FROM `personnes`", { transaction });

      for (const p of personneRows) {
        const email = p.email ? p.email.toLowerCase().trim() : null;
        if (!email) continue;

        let user = await User.findOne({ where: { email }, transaction });

        let parsedTelephones = [];
        if (p.telephones) {
          try {
            parsedTelephones = typeof p.telephones === "string" ? JSON.parse(p.telephones) : p.telephones;
          } catch (e) {
            parsedTelephones = [];
          }
        }

        if (!user) {
          user = await User.create(
            {
              email,
              password_hash: p.password || null,
              role: "CLIENT",
              applicantType: p.applicantType || "physique",
              nom: p.nom || null,
              prenom: p.prenom || null,
              sexe: p.sexe || null,
              nomEntreprise: p.nomEntreprise || null,
              telephones: Array.isArray(parsedTelephones) ? parsedTelephones : [],
              age: p.age || null,
              registrationToken: p.registrationToken || null,
              isActive: true,
            },
            { transaction }
          );
          console.log(`   --> Personne ID ${p.id} (${email}) migrée en User CLIENT ID ${user.id}`);
        } else {
          console.log(`   --> Email ${email} déjà présent dans Users (User ID ${user.id})`);
        }

        personneToUserMap.set(p.id, user.id);
      }
    }

    // DIRECTIVE 1 : Renommage SQL de la colonne 'personneId' -> 'client_id' dans 'tests_elegibilite'
    console.log("🔄 4. Renommage SQL de 'personneId' -> 'client_id' dans 'tests_elegibilite'...");
    const [testTables] = await sequelize.query("SHOW TABLES LIKE 'tests_elegibilite'", { transaction });
    if (testTables.length > 0) {
      const [columns] = await sequelize.query("SHOW COLUMNS FROM `tests_elegibilite` LIKE 'personneId'", { transaction });

      if (columns.length > 0) {
        // Supprimer d'éventuelles contraintes FK existantes sur personneId avant renommage
        try {
          const [fks] = await sequelize.query(
            "SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_NAME = 'tests_elegibilite' AND COLUMN_NAME = 'personneId' AND REFERENCED_TABLE_NAME IS NOT NULL",
            { transaction }
          );
          for (const fk of fks) {
            await queryInterface.removeConstraint("tests_elegibilite", fk.CONSTRAINT_NAME, { transaction });
          }
        } catch (e) {
          console.warn("   ⚠️ Suppression préalable FK ignorée :", e.message);
        }

        // Renommer explicitement la colonne avec queryInterface
        await queryInterface.renameColumn("tests_elegibilite", "personneId", "client_id", { transaction });
        console.log("   --> Colonne 'personneId' renommée avec succès en 'client_id'");
      }

      // Mettre à jour les références de clés étrangères si le mappage d'ID a changé
      for (const [oldPersonneId, newUserId] of personneToUserMap.entries()) {
        if (oldPersonneId !== newUserId) {
          await sequelize.query(
            "UPDATE `tests_elegibilite` SET `client_id` = :newUserId WHERE `client_id` = :oldPersonneId",
            {
              replacements: { newUserId, oldPersonneId },
              transaction,
            }
          );
        }
      }
    }

    // Synchroniser les nouvelles tables (dossiers, dossier_data, documents, consultant_requests)
    console.log("🛠️ 5. Synchronisation des nouvelles structures de tables V2...");
    await Dossier.sync({ transaction });
    await DossierData.sync({ transaction });
    await Document.sync({ transaction });
    await ConsultantRequest.sync({ transaction });

    // DIRECTIVE 3 : Nettoyage Legacy - Supprimer définitivement 'personnes' et 'admins'
    console.log("🔥 6. Suppression définitive des anciennes tables legacy 'personnes' et 'admins'...");
    await sequelize.query("DROP TABLE IF EXISTS `personnes`", { transaction });
    await sequelize.query("DROP TABLE IF EXISTS `admins`", { transaction });
    console.log("✅ Anciennes tables purgées définitivement.");

    await transaction.commit();
    console.log("🎉 Migration Phase 1 réussie avec succès !");
    process.exit(0);
  } catch (error) {
    await transaction.rollback();
    console.error("❌ Échec de la migration, rollback effectué :", error);
    process.exit(1);
  }
}

runMigration();
