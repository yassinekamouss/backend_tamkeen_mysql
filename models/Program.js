const { DataTypes, Op } = require("sequelize");
const { sequelize } = require("../config/db");

const Program = sequelize.define(
  "Program",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    name: { type: DataTypes.STRING(255), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: false, defaultValue: "" },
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
  },
  { tableName: "programs", timestamps: true }
);

module.exports = Program;
