/**
 * Migration : Ajout de la colonne `capex_infrastructures` sur la table `tpme_stepper_inputs`.
 *
 * Colonne ajoutée :
 *  - capex_infrastructures (DECIMAL(15,2) NOT NULL DEFAULT 0) après `capex_immeuble`
 *
 * Idempotent : peut être exécuté en toute sécurité plusieurs fois.
 * Usage : node scripts/migrate_capex_infrastructures.js
 */
const { sequelize } = require("../config/db");

async function migrateCapexInfrastructures() {
  try {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM tpme_stepper_inputs");
    const existing = cols.map((c) => c.Field);

    if (!existing.includes("capex_infrastructures")) {
      console.log("Ajout de la colonne capex_infrastructures sur tpme_stepper_inputs...");
      await sequelize.query(
        "ALTER TABLE tpme_stepper_inputs ADD COLUMN capex_infrastructures DECIMAL(15,2) NOT NULL DEFAULT 0 AFTER capex_immeuble"
      );
      console.log("✅ Colonne capex_infrastructures ajoutée avec succès !");
    } else {
      console.log("ℹ️ Colonne capex_infrastructures déjà présente (aucune action requise).");
    }
  } catch (err) {
    console.error("❌ Échec de la migration capex_infrastructures :", err);
    process.exit(1);
  }
}

if (require.main === module) {
  migrateCapexInfrastructures().then(() => process.exit(0));
}

module.exports = migrateCapexInfrastructures;
