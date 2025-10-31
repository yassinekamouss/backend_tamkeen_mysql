const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const Admin = sequelize.define(
  "Admin",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true,
      set(val) {
        if (typeof val === "string")
          this.setDataValue("email", val.trim().toLowerCase());
        else this.setDataValue("email", val);
      },
    },
    password: { type: DataTypes.STRING(255), allowNull: false },
    username: { type: DataTypes.STRING(100), allowNull: false, unique: true },
    role: {
      type: DataTypes.ENUM("Administrateur", "Consultant"),
      allowNull: false,
      defaultValue: "Consultant",
    },
  },
  {
    tableName: "admins",
    timestamps: true,
  }
);

module.exports = Admin;
