const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const User = sequelize.define(
  "User",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true,
      validate: {
        isEmail: true,
      },
      set(val) {
        if (val) {
          this.setDataValue("email", val.toLowerCase().trim());
        }
      },
    },
    password_hash: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    role: {
      type: DataTypes.ENUM("CLIENT", "CONSULTANT", "ADMIN"),
      allowNull: false,
      defaultValue: "CLIENT",
    },
    applicantType: {
      type: DataTypes.ENUM("physique", "morale"),
      allowNull: true,
    },
    nom: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    prenom: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    sexe: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    nomEntreprise: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    telephones: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: [],
      get() {
        const rawValue = this.getDataValue("telephones");
        if (!rawValue) return [];
        if (typeof rawValue === "string") {
          try {
            return JSON.parse(rawValue);
          } catch (e) {
            return [];
          }
        }
        return Array.isArray(rawValue) ? rawValue : [];
      },
    },
    age: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    registrationToken: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    etat: {
      type: DataTypes.ENUM("En traitement", "En attente", "Terminé"),
      allowNull: false,
      defaultValue: "En attente",
    },
    consultantAssocieId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
  },
  {
    tableName: "users",
    timestamps: true,
  }
);

module.exports = User;
