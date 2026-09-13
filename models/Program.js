const { DataTypes, Op } = require("sequelize");
const { sequelize } = require("../config/db");

const Program = sequelize.define(
  "Program",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { 
     type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("name");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        // Toujours stocker du JSON valide
        this.setDataValue("name", typeof value === "string" ? JSON.parse(value) : value);
      },
    },
    description: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const raw = this.getDataValue("description");
        return typeof raw === "string" ? JSON.parse(raw) : raw;
      },
      set(value) {
        this.setDataValue("description", typeof value === "string" ? JSON.parse(value) : value);
      },
    },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    DateDebut: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    DateFin: { type: DataTypes.DATE, allowNull: true },
    link: { type: DataTypes.STRING(500), allowNull: false, defaultValue: "#" },
    hero: {
      type: DataTypes.JSON,
      allowNull: false,
      defaultValue: { isHero: false },
      get() {
        const rawValue = this.getDataValue('hero');
        // Si c'est un string (ce qui est le cas sur cPanel), parsez-le
        if (typeof rawValue === 'string') {
          try {
            return JSON.parse(rawValue);
          } catch (e) {
            return rawValue; 
          }
        }
        return rawValue; // C'est déjà un objet (pour votre local)
      }
    },
    criteres: { 
      type: DataTypes.JSON, 
      allowNull: false, 
      defaultValue: {} ,
      get() {
        const rawValue = this.getDataValue('criteres');
        if (typeof rawValue === 'string') {
          try {
            return JSON.parse(rawValue);
          } catch (e) {
            return rawValue;
          }
        }
        return rawValue;
      }
    },
    has_volets: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    math_config: {
      type: DataTypes.JSON,
      allowNull: true,
      get() {
        const raw = this.getDataValue('math_config');
        if (!raw) return null;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      },
      set(val) {
        this.setDataValue('math_config', typeof val === 'string' ? JSON.parse(val) : val);
      },
    },
  },
  { tableName: "programs", timestamps: true }
);

module.exports = Program;
