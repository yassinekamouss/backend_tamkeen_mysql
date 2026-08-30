const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const DocumentType = sequelize.define(
  "DocumentType",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    is_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    tableName: "document_types",
    timestamps: true,
  }
);

module.exports = DocumentType;
