const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const RequestMessage = sequelize.define(
  "RequestMessage",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    request_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "dossier_requests",
        key: "id",
      },
      onDelete: "CASCADE",
    },
    sender_type: {
      type: DataTypes.ENUM("CLIENT", "CONSULTANT"),
      allowNull: false,
    },
    message: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    attachment_url: {
      type: DataTypes.STRING,
      allowNull: true,
    },
  },
  {
    tableName: "request_messages",
    timestamps: true,
  }
);

module.exports = RequestMessage;
