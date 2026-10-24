const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Dossier = sequelize.define(
  "Dossier",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    client_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
    },
    consultant_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: "admins",
        key: "id",
      },
    },
    test_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: "tests_elegibilite",
        key: "id",
      },
    },
    program_id: {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: {
        model: "programs",
        key: "id",
      },
    },
    plan_type: {
      type: DataTypes.ENUM("PLAN_1", "PLAN_2", "PLAN_3"),
      allowNull: false,
      defaultValue: "PLAN_1",
    },
    status: {
      type: DataTypes.ENUM(
        "PLAN_SELECTION",
        "AWAITING_INPUTS",
        "DELEGATED_TO_CONSULTANT",
        "AI_DRAFTING",
        "CONSULTANT_REVIEW",
        "AWAITING_CLIENT_INFO",
        "DELIVERED",
        "IN_PROGRESS",
        "CLIENT_APPROVAL_PENDING",
        "EXTERNAL_PROCESS",
        "POSTULATION_IN_PROGRESS",
        "POSTULATION_COMPLETED",
        "GENERATION_FAILED"
      ),
      allowNull: false,
      defaultValue: "PLAN_SELECTION",
    },
    current_step_progress: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    is_delegated: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    postulation_step: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    postulation_data: {
      type: DataTypes.JSON,
      allowNull: true,
      defaultValue: {},
    },
  },
  {
    tableName: "dossiers",
    timestamps: true,
  }
);

module.exports = Dossier;
