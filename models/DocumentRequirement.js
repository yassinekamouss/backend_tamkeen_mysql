const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const DocumentRequirement = sequelize.define(
  "DocumentRequirement",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    dossier_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "dossiers",
        key: "id",
      },
    },
    label: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    is_required: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    status: {
      type: DataTypes.ENUM("PENDING", "UPLOADED"),
      allowNull: false,
      defaultValue: "PENDING",
    },
    uploaded_document_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: "documents",
        key: "id",
      },
    },
  },
  {
    tableName: "document_requirements",
    timestamps: true,
  }
);

module.exports = DocumentRequirement;
