const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Partenaire = sequelize.define(
  "Partenaire",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    nom: { type: DataTypes.STRING(255), allowNull: false, unique: true },
    url: { type: DataTypes.STRING(500), allowNull: true },
    img: { type: DataTypes.STRING(500), allowNull: false },
  },
  { tableName: "partenaires", timestamps: true }
);

module.exports = Partenaire;
