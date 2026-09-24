const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const DossierRequest = sequelize.define(
  "DossierRequest",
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
    document_type_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: "document_types",
        key: "id",
      },
    },
    creator_type: {
      type: DataTypes.ENUM("CLIENT", "CONSULTANT"),
      allowNull: false,
      defaultValue: "CONSULTANT",
    },
    message: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    input_type: {
      type: DataTypes.ENUM("FILE", "TEXT"),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("PENDING", "FULFILLED", "RESOLVED"),
      allowNull: false,
      defaultValue: "PENDING",
    },
    importance: {
      type: DataTypes.ENUM("OBLIGATOIRE", "FACULTATIF"),
      allowNull: false,
      defaultValue: "OBLIGATOIRE",
    },
    // On garde response_data pour la rétrocompatibilité (optionnel) ou si on veut l'utiliser
    response_data: {
      type: DataTypes.JSON,
      allowNull: true,
    },
  },
  {
    tableName: "dossier_requests",
    timestamps: true,
  }
);

module.exports = DossierRequest;
