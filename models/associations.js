const { sequelize } = require("../config/db");
const Admin = require("./Admin");
const Personne = require("./Personne");
const TestElegibilite = require("./TestElegibilite");

// Define associations here to avoid circular requires in model files

// Admin 1..N Personne (consultantAssocie)
Admin.hasMany(Personne, {
  as: "personnes",
  foreignKey: "consultantAssocieId",
});
Personne.belongsTo(Admin, {
  as: "consultantAssocie",
  foreignKey: "consultantAssocieId",
});

// Personne 1..N TestElegibilite
Personne.hasMany(TestElegibilite, { as: "tests", foreignKey: "personneId" });
TestElegibilite.belongsTo(Personne, {
  as: "personne",
  foreignKey: "personneId",
});

module.exports = { sequelize, Admin, Personne, TestElegibilite };
