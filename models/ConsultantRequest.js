const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const ConsultantRequest = sequelize.define(
  "ConsultantRequest",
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
    message: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    input_type: {
      type: DataTypes.ENUM("FILE", "TEXT"),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("PENDING", "FULFILLED"),
      allowNull: false,
      defaultValue: "PENDING",
    },
    response_data: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const rawValue = this.getDataValue("response_data");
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
  },
  {
    tableName: "consultant_requests",
    timestamps: true,
  }
);

module.exports = ConsultantRequest;
