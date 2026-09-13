const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const DossierData = sequelize.define(
  "DossierData",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    dossier_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,
      references: {
        model: "dossiers",
        key: "id",
      },
    },
    extracted_json: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: {},
      get() {
        const rawValue = this.getDataValue("extracted_json");
        if (!rawValue) return {};
        if (typeof rawValue === "string") {
          try {
            return JSON.parse(rawValue);
          } catch (e) {
            return {};
          }
        }
        return rawValue;
      },
    },
    is_validated_by_consultant: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    is_edited_by_consultant: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: "dossier_data",
    timestamps: true,
  }
);

module.exports = DossierData;
