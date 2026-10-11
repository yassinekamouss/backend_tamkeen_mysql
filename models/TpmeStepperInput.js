const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

const TpmeStepperInput = sequelize.define(
  "TpmeStepperInput",
  {
    id: {
      type: DataTypes.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    dossier_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      unique: true,
      references: {
        model: "dossiers",
        key: "id",
      },
    },
    // Étape 1 : Localisation & Foncier
    region_id: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    province_id: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    adresse_projet: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    gps_coordinates: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    regime_foncier: {
      type: DataTypes.ENUM("LOCATION", "ACQUISITION"),
      allowNull: false,
    },
    titre_foncier: {
      type: DataTypes.STRING(100),
      allowNull: true,
    },
    // Étape 2 : Caractéristiques du Projet
    nature_projet: {
      type: DataTypes.ENUM("CREATION", "EXTENSION"),
      allowNull: false,
    },
    secteur_activite: {
    branche_activite: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
      type: DataTypes.STRING(100),
    branche_activite: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
      allowNull: false,
    branche_activite: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    },
    branche_activite: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    emplois_directs: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    is_activite_prioritaire: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    banque_partenaire: {
      type: DataTypes.STRING(100),
      allowNull: false,
    },
    // Étape 3 : CAPEX & Financement
    capex_etudes: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    capex_foncier: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    capex_immeuble: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    capex_amenagement: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    capex_materiel: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    capex_divers: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    mode_financement: {
      type: DataTypes.ENUM("100_FONDS_PROPRES", "MIXTE"),
      allowNull: false,
    },
    part_fonds_propres: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 100,
    },
    montant_dette: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    // Étape 4 : Exploitation Prévisionnelle
    annee_demarrage: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    ca_cible_croisiere: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
    },
    profil_montee_charge: {
      type: DataTypes.ENUM("STANDARD", "PRUDENT", "RAPIDE"),
      allowNull: false,
    },
    ratio_cogs: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 25,
    },
    salaire_moyen_brut: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
    },
    part_export: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0,
    },
    dette_taux: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: true,
    },
    dette_duree: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
  },
  {
    tableName: "tpme_stepper_inputs",
    timestamps: true,
  }
);

module.exports = TpmeStepperInput;
