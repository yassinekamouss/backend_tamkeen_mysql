const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Document = sequelize.define(
  "Document",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    dossier_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "dossiers",
        key: "id",
      },
    },
    uploader_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
    },
    file_path: {
      type: DataTypes.STRING(500),
      allowNull: false,
    },
    original_name: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    mime_type: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    doc_category: {
      type: DataTypes.ENUM(
        "MODELE_J",
        "ETATS_SYNTHESE",
        "DEVIS_INVESTISSEMENT",
        "EXCEL_PROJECTIONS",
        "DELIVERABLE_PDF",
        "FINAL_REPORT",
        "OTHER"
      ),
      allowNull: false,
      defaultValue: "OTHER",
    },
  },
  {
    tableName: "documents",
    timestamps: true,
  }
);

module.exports = Document;
