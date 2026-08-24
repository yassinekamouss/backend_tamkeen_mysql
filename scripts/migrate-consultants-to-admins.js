/**
 * Migration one-shot : transfère les consultants de la table `users` vers la table `admins`.
 *
 * Actions :
 *  1. Copie chaque user role='CONSULTANT' dans `admins` (email, username, hash bcrypt conservé, role='Consultant').
 *  2. Remappe `dossiers.consultant_id` (ancien users.id -> nouveau admins.id).
 *  3. Supprime les lignes users role='CONSULTANT'.
 *  4. Repointe la FK dossiers.consultant_id vers admins(id).
 *  5. Réduit l'ENUM users.role à ('CLIENT').
 *
 * Idempotent : peut être relancé sans effet de bord.
 * Usage : node scripts/migrate-consultants-to-admins.js
 */
const { sequelize } = require("../config/db");
const User = require("../models/User");
const Admin = require("../models/Admin");

async function getConsultantForeignKeyName(queryInterface) {
  const [rows] = await sequelize.query(
    `SELECT CONSTRAINT_NAME
       FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'dossiers'
        AND COLUMN_NAME = 'consultant_id'
        AND REFERENCED_TABLE_NAME IS NOT NULL`
  );
  return rows.length > 0 ? rows[0].CONSTRAINT_NAME : null;
}

async function uniqueUsername(base) {
  let candidate = base || "consultant";
  let suffix = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const existing = await Admin.findOne({ where: { username: candidate } });
    if (!existing) return candidate;
    candidate = `${base}_${++suffix}`;
  }
}

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  const t = await sequelize.transaction();

  try {
    const consultants = await User.findAll({
      where: { role: "CONSULTANT" },
      transaction: t,
    });
    console.log(`[migration] ${consultants.length} consultant(s) trouvé(s) dans users.`);

    const idMapping = new Map();

    for (const consultant of consultants) {
      const plain = consultant.get({ plain: true });

      // Idempotence : un admin avec le même email existe déjà -> on réutilise son id
      let admin = plain.email
        ? await Admin.findOne({ where: { email: plain.email }, transaction: t })
        : null;

      if (!admin) {
        const baseUsername =
          (plain.prenom && plain.nom && `${plain.prenom}.${plain.nom}`.toLowerCase()) ||
          (plain.email ? plain.email.split("@")[0] : "consultant");

        admin = await Admin.create(
          {
            email: plain.email,
            username: await uniqueUsername(baseUsername),
            password: plain.password_hash || "",
            role: "Consultant",
          },
          { transaction: t }
        );
        console.log(`[migration] Admin créé : ${admin.username} (${admin.email})`);
      } else {
        console.log(`[migration] Admin existant réutilisé : ${admin.username} (${admin.email})`);
      }

      idMapping.set(String(plain.id), admin.id);
    }

    // Remappage des dossiers assignés
    for (const [oldId, newId] of idMapping.entries()) {
      const [updated] = await sequelize.query(
        "UPDATE dossiers SET consultant_id = :newId WHERE consultant_id = :oldId",
        { replacements: { oldId: Number(oldId), newId }, transaction: t }
      );
      if (updated.affectedRows > 0) {
        console.log(
          `[migration] ${updated.affectedRows} dossier(s) remappé(s) : user#${oldId} -> admin#${newId}`
        );
      }
    }

    // Suppression des comptes consultants de users
    if (consultants.length > 0) {
      await User.destroy({ where: { role: "CONSULTANT" }, transaction: t });
      console.log("[migration] Comptes CONSULTANT supprimés de users.");
    }

    await t.commit();
  } catch (error) {
    await t.rollback();
    console.error("[migration] Échec, rollback effectué :", error.message);
    throw error;
  }

  // Étapes DDL hors transaction (MySQL provoque un COMMIT implicite sur ALTER/DDL)
  try {
    const fkName = await getConsultantForeignKeyName(queryInterface);
    if (fkName) {
      await sequelize.query(`ALTER TABLE dossiers DROP FOREIGN KEY \`${fkName}\``);
    }
    await sequelize.query(
      "ALTER TABLE dossiers ADD CONSTRAINT fk_dossiers_consultant_admin FOREIGN KEY (consultant_id) REFERENCES admins(id)"
    );
    console.log("[migration] FK dossiers.consultant_id -> admins(id) recréée.");

    await sequelize.query(
      "ALTER TABLE users MODIFY COLUMN role ENUM('CLIENT') NOT NULL DEFAULT 'CLIENT'"
    );
    console.log("[migration] ENUM users.role réduit à ('CLIENT').");
  } catch (error) {
    console.error("[migration] Erreur lors du DDL final :", error.message);
    throw error;
  }

  console.log("[migration] Terminé avec succès.");
}

migrate()
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
