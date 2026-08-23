require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { Sequelize } = require('sequelize');

// 1. Remplacez par vos identifiants MySQL de cPanel
const sequelize = new Sequelize(
  process.env.DB_NAME || 'votreuser_mondb',     // Nom de la base de données
  process.env.DB_USER || 'votreuser_monuser',   // Utilisateur MySQL
  process.env.DB_PASS || 'votremotdepasse',     // Mot de passe
  {
    host: process.env.DB_HOST || 'localhost', // 'localhost' sur cPanel
    dialect: 'mysql'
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