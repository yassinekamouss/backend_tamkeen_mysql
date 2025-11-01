const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Activity = sequelize.define(
  "Activity",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    type: {
      type: DataTypes.ENUM(
        "test_submitted",
        "user_updated",
        "program_created",
        "program_updated",
        "program_toggled",
        "program_deleted",
        "news_created",
        "news_updated",
        "news_deleted"
      ),
      allowNull: false,
    },
    title: { type: DataTypes.STRING(255), allowNull: false },
    message: { type: DataTypes.TEXT, allowNull: false },
    entity: { type: DataTypes.JSON, allowNull: false, get() {
        const rawValue = this.getDataValue('entity');
        if (typeof rawValue === 'string') {
          return JSON.parse(rawValue);
        }
        return rawValue;
      } },
    meta: { type: DataTypes.JSON, allowNull: false, defaultValue: {}, get() {
        const rawValue = this.getDataValue('meta');
        if (typeof rawValue === 'string') {
          return JSON.parse(rawValue);
        }
        return rawValue;
      } },
    actor: { type: DataTypes.JSON, allowNull: true, get() {
        const rawValue = this.getDataValue('actor');
        if (rawValue && typeof rawValue === 'string') {
          return JSON.parse(rawValue);
        }
        return rawValue;
      }
    },
  },
  {
    tableName: "activities",
    timestamps: true,
    indexes: [{ fields: ["createdAt"], using: "BTREE" }],
  }
);

module.exports = Activity;
