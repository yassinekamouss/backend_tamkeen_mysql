const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Personne = sequelize.define(
  "Personne",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    applicantType: {
      type: DataTypes.ENUM("physique", "morale"),
      allowNull: false,
    },
    nom: { type: DataTypes.STRING(100), allowNull: true },
    prenom: { type: DataTypes.STRING(100), allowNull: true },
    sexe: { type: DataTypes.STRING(20), allowNull: true },
    nomEntreprise: { type: DataTypes.STRING(255), allowNull: true },
    email: { type: DataTypes.STRING(255), allowNull: false },
    telephones: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
    age: { type: DataTypes.INTEGER, allowNull: true },
    etat: {
      type: DataTypes.ENUM("En traitement", "En attente", "Terminé"),
      allowNull: false,
      defaultValue: "En attente",
    },
    password: { type: DataTypes.STRING(255), allowNull: true },
    registrationToken: { type: DataTypes.STRING(255), allowNull: true },
    consultantAssocieId: { type: DataTypes.INTEGER, allowNull: true },
  },
  { tableName: "personnes", timestamps: true }
);

module.exports = Personne;
