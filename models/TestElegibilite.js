const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const TestElegibilite = sequelize.define(
  "TestElegibilite",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    client_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
    },
    secteurTravail: { type: DataTypes.STRING(255), allowNull: false },
    branche: { type: DataTypes.STRING(255), allowNull: true },
    region: { type: DataTypes.STRING(255), allowNull: false },
    statutJuridique: { type: DataTypes.STRING(255), allowNull: false },
    anneeCreation: { type: DataTypes.STRING(50), allowNull: false },
    chiffreAffaires: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const rawValue = this.getDataValue("chiffreAffaires");
        if (!rawValue) return null;
        if (typeof rawValue === "string") {
          try {
            return JSON.parse(rawValue);
          } catch (e) {
            return rawValue;
          }
        }
        return rawValue;
      },
    },
    montantInvestissement: { type: DataTypes.STRING(100), allowNull: false },
    numberOfEmployees: { type: DataTypes.STRING(100), allowNull: true },
    programmesEligibles: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get() {
        const rawValue = this.getDataValue("programmesEligibles");
        if (typeof rawValue === "string") {
          try {
            return JSON.parse(rawValue || "[]");
          } catch (e) {
            return [];
          }
        }
        return rawValue;
      },
    },
    wannaBeContacted: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  { tableName: "tests_elegibilite", timestamps: true }
);

module.exports = TestElegibilite;
