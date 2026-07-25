const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const AgentConversation = sequelize.define(
  "AgentConversation",
  {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    sessionId: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    testId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    lang: {
      type: DataTypes.STRING(5),
      defaultValue: "fr",
    },
    userPayload: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    llmResponse: {
      type: DataTypes.JSON,
      allowNull: true,
    },
    turnCount: {
      type: DataTypes.INTEGER,
      defaultValue: 1,
    },
    fallbackUsed: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    userActionTaken: {
      type: DataTypes.STRING(50),
      allowNull: true,
    },
  },
  {
    tableName: "agent_conversations",
    timestamps: true,
  }
);

module.exports = AgentConversation;
