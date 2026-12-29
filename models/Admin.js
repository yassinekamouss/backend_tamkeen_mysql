const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Admin = sequelize.define(
  "Admin",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },

    email: {
      type: DataTypes.STRING(255),
      allowNull: false,

      set(val) {
        if (typeof val === "string") {
          this.setDataValue("email", val.trim().toLowerCase());
        } else {
          this.setDataValue("email", val);
        }
      },
    },

    password: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },

    username: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },

    role: {
      type: DataTypes.ENUM("Administrateur", "Consultant"),
      allowNull: false,
      defaultValue: "Consultant",
    },

    reset_password_token_hash: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },

    reset_password_expires_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: "admins",

    timestamps: true,

    indexes: [
      {
        name: "idx_admin_email_unique",
        unique: true,
        fields: ["email"],
      },
      {
        name: "idx_admin_username_unique",
        unique: true,
        fields: ["username"],
      },
    ],
  }
);

module.exports = Admin;