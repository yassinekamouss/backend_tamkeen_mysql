require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { Sequelize } = require('sequelize');

// 1. Remplacez par vos identifiants MySQL de cPanel
// Configuration fine du logging SQL (adaptée VPS 8 Go RAM / 4 vCPUs)
const isProd = process.env.NODE_ENV === 'production';
const debugSql = process.env.DEBUG_SQL === 'true';

const sqlLogger = (query, durationMs) => {
  if (debugSql) {
    console.log(`[SQL ${durationMs}ms] ${query}`);
  } else if (durationMs && durationMs > 1000) {
    console.warn(`⚠️ [SLOW SQL ${durationMs}ms] Requête lente détectée : ${query.substring(0, 300)}...`);
  }
};

const sequelize = new Sequelize(
  process.env.DB_NAME || 'votreuser_mondb',     // Nom de la base de données
  process.env.DB_USER || 'votreuser_monuser',   // Utilisateur MySQL
  process.env.DB_PASS || 'votremotdepasse',     // Mot de passe
  {
    host: process.env.DB_HOST || 'localhost', // 'localhost' sur cPanel
    port: parseInt(process.env.DB_PORT || '3306', 10),
    dialect: 'mysql',
    benchmark: true,
    logging: debugSql ? sqlLogger : (isProd ? false : (process.env.NODE_ENV === 'test' ? false : sqlLogger)),
    pool: {
      max: parseInt(process.env.DB_POOL_MAX || '15', 10),
      min: parseInt(process.env.DB_POOL_MIN || '2', 10),
      acquire: 30000,
      idle: 10000,
    },
  }
);

// 2. Remplacez l'ancienne fonction connectDB
const connectDB = async () => {
  try {
    await sequelize.authenticate();
    console.log('✅ MySQL connecté avec Sequelize.');
  } catch (error) {
    console.error('❌ Erreur de connexion à MySQL:', error.message);
    process.exit(1);
  }
};

// 3. Exportez l'instance sequelize (très important pour les modèles)
module.exports = { sequelize, connectDB };