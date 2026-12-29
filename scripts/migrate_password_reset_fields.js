/**
 * Migration : Ajout des colonnes de réinitialisation de mot de passe sur `users` et `admins`.
 *
 * Colonnes ajoutées (sur chaque table) :
 *  - reset_password_token_hash (VARCHAR(64) NULL) : empreinte SHA-256 du jeton à usage unique
 *  - reset_password_expires_at (DATETIME NULL)    : date d'expiration du jeton
 *  - Index `idx_<table>_reset_password_token_hash` pour recherche rapide
 *
 * Idempotent : peut être exécuté en toute sécurité plusieurs fois.
 * Usage : node scripts/migrate_password_reset_fields.js
 */
const { sequelize } = require("../config/db");

const TARGET_TABLES = ["users", "admins"];

async function migrateTable(tableName) {
  const [cols] = await sequelize.query(`SHOW COLUMNS FROM \`${tableName}\``);
  const existing = cols.map((c) => c.Field);

  if (!existing.includes("reset_password_token_hash")) {
    console.log(`Ajout de reset_password_token_hash sur ${tableName}...`);
    await sequelize.query(
      `ALTER TABLE \`${tableName}\` ADD COLUMN reset_password_token_hash VARCHAR(64) NULL`
    );
    console.log(`✅ Colonne reset_password_token_hash ajoutée sur ${tableName}.`);
  } else {
    console.log(`ℹ️ Colonne reset_password_token_hash déjà présente sur ${tableName}.`);
  }

  if (!existing.includes("reset_password_expires_at")) {
    console.log(`Ajout de reset_password_expires_at sur ${tableName}...`);
    await sequelize.query(
      `ALTER TABLE \`${tableName}\` ADD COLUMN reset_password_expires_at DATETIME NULL`
    );
    console.log(`✅ Colonne reset_password_expires_at ajoutée sur ${tableName}.`);
  } else {
    console.log(`ℹ️ Colonne reset_password_expires_at déjà présente sur ${tableName}.`);
  }

  const indexName = `idx_${tableName}_reset_password_token_hash`;
  const [indexes] = await sequelize.query(
    `SHOW INDEX FROM \`${tableName}\` WHERE Key_name = :indexName`,
    { replacements: { indexName } }
  );

  if (!Array.isArray(indexes) || indexes.length === 0) {
    console.log(`Ajout de l'index ${indexName} sur ${tableName}...`);
    await sequelize.query(
      `ALTER TABLE \`${tableName}\` ADD INDEX \`${indexName}\` (reset_password_token_hash)`
    );
    console.log(`✅ Index ${indexName} ajouté sur ${tableName}.`);
  } else {
    console.log(`ℹ️ Index ${indexName} déjà présent sur ${tableName}.`);
  }
}

async function migratePasswordResetFields() {
  try {
    for (const tableName of TARGET_TABLES) {
      await migrateTable(tableName);
    }
    console.log("✅ Migration password reset terminée avec succès !");
  } catch (err) {
    console.error("❌ Échec de la migration password reset :", err);
    process.exit(1);
  }
}

if (require.main === module) {
  migratePasswordResetFields().then(() => process.exit(0));
}

module.exports = migratePasswordResetFields;
