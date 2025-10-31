const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const TestElegibilite = sequelize.define(
  "TestElegibilite",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    personneId: { type: DataTypes.INTEGER, allowNull: false },
    secteurTravail: { type: DataTypes.STRING(255), allowNull: false },
    region: { type: DataTypes.STRING(255), allowNull: false },
    statutJuridique: { type: DataTypes.STRING(255), allowNull: false },
    anneeCreation: { type: DataTypes.STRING(50), allowNull: false },
    chiffreAffaires: { type: DataTypes.JSON, allowNull: true },
    montantInvestissement: { type: DataTypes.STRING(100), allowNull: false },
    programmesEligibles: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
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
