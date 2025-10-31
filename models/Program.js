const { DataTypes, Op } = require("sequelize");
const { sequelize } = require("../config/db");

const Program = sequelize.define(
  "Program",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(255), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    DateDebut: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    DateFin: { type: DataTypes.DATE, allowNull: true },
    link: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "#" },
    hero: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { isHero: false },
    },
    criteres: { type: DataTypes.JSON, allowNull: false, defaultValue: {} },
  },
  { tableName: "programs", timestamps: true }
);

module.exports = Program;
