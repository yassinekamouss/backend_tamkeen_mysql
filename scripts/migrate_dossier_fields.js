/**
 * Migration : Ajout des colonnes et ENUMs manquants sur la table `dossiers`.
 *
 * Colonnes ajoutées :
 *  - program_id (INT NULL)
 *  - is_delegated (TINYINT(1) NOT NULL DEFAULT 0)
 *  - postulation_step (INT NOT NULL DEFAULT 1)
 *  - postulation_data (JSON NULL)
 *
 * ENUMs mis à jour :
 *  - plan_type : ('PLAN_1', 'PLAN_2', 'PLAN_3')
 *  - status : ajoute 'DELEGATED_TO_CONSULTANT', 'POSTULATION_IN_PROGRESS', 'POSTULATION_COMPLETED'
 *
 * Idempotent : peut être exécuté en toute sécurité plusieurs fois.
 * Usage : node scripts/migrate_dossier_fields.js
 */
const { sequelize } = require("../config/db");

async function migrateDossierFields() {
  try {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM dossiers");
    const existing = cols.map((c) => c.Field);

    if (!existing.includes("program_id")) {
      console.log("Adding program_id...");
      await sequelize.query(
        "ALTER TABLE dossiers ADD COLUMN program_id INT NULL AFTER test_id"
      );
    }

    console.log("Updating plan_type ENUM...");
    await sequelize.query(
      "ALTER TABLE dossiers MODIFY COLUMN plan_type ENUM('PLAN_1', 'PLAN_2', 'PLAN_3') NOT NULL DEFAULT 'PLAN_1'"
    );

    console.log("Updating status ENUM...");
    await sequelize.query(
      "ALTER TABLE dossiers MODIFY COLUMN status ENUM('PLAN_SELECTION', 'AWAITING_INPUTS', 'DELEGATED_TO_CONSULTANT', 'AI_DRAFTING', 'CONSULTANT_REVIEW', 'AWAITING_CLIENT_INFO', 'DELIVERED', 'IN_PROGRESS', 'CLIENT_APPROVAL_PENDING', 'EXTERNAL_PROCESS', 'POSTULATION_IN_PROGRESS', 'POSTULATION_COMPLETED', 'GENERATION_FAILED') NOT NULL DEFAULT 'PLAN_SELECTION'"
    );

    if (!existing.includes("is_delegated")) {
      console.log("Adding is_delegated...");
      await sequelize.query(
        "ALTER TABLE dossiers ADD COLUMN is_delegated TINYINT(1) NOT NULL DEFAULT 0 AFTER current_step_progress"
      );
    }

    if (!existing.includes("postulation_step")) {
      console.log("Adding postulation_step...");
      await sequelize.query(
        "ALTER TABLE dossiers ADD COLUMN postulation_step INT NOT NULL DEFAULT 1 AFTER is_delegated"
      );
    }

    if (!existing.includes("postulation_data")) {
      console.log("Adding postulation_data...");
      await sequelize.query(
        "ALTER TABLE dossiers ADD COLUMN postulation_data JSON NULL AFTER postulation_step"
      );
    }

    console.log("✅ Migration dossiers terminée avec succès !");
  } catch (err) {
    console.error("❌ Échec de la migration dossiers :", err);
    process.exit(1);
  }
}

if (require.main === module) {
  migrateDossierFields().then(() => process.exit(0));
}

module.exports = migrateDossierFields;
