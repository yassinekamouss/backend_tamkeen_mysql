-- Migration SQL : Phase 1 - Support des Volets (Programmes) et Stepper Dossier
-- Fichier : migrate_volets_and_stepper.sql

-- 1. Mise à jour de la table `programs`
-- Ajout des colonnes `has_volets` et `math_config`
ALTER TABLE `programs`
  ADD COLUMN `has_volets` TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN `math_config` JSON NULL;

-- 2. Mise à jour de la table `dossiers`
-- Ajout de la valeur 'GENERATION_FAILED' à l'ENUM status
ALTER TABLE `dossiers`
  MODIFY COLUMN `status` ENUM(
    'PLAN_SELECTION',
    'AWAITING_INPUTS',
    'AI_DRAFTING',
    'CONSULTANT_REVIEW',
    'AWAITING_CLIENT_INFO',
    'DELIVERED',
    'IN_PROGRESS',
    'CLIENT_APPROVAL_PENDING',
    'EXTERNAL_PROCESS',
    'GENERATION_FAILED'
  ) NOT NULL DEFAULT 'PLAN_SELECTION';

-- 3. Mise à jour de la table `dossier_data`
-- Ajout de la colonne `is_edited_by_consultant`
ALTER TABLE `dossier_data`
  ADD COLUMN `is_edited_by_consultant` TINYINT(1) NOT NULL DEFAULT 0;

-- 4. Création de la table `dossier_stepper_inputs`
CREATE TABLE IF NOT EXISTS `dossier_stepper_inputs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `dossier_id` INT NOT NULL UNIQUE,

  -- Étape 1 : Localisation & Foncier
  `region_id` VARCHAR(100) NOT NULL,
  `province_id` VARCHAR(100) NOT NULL,
  `adresse_projet` VARCHAR(255) NOT NULL,
  `gps_coordinates` VARCHAR(100) NOT NULL,
  `regime_foncier` ENUM('LOCATION', 'ACQUISITION') NOT NULL,
  `titre_foncier` VARCHAR(100) NULL,

  -- Étape 2 : Caractéristiques du Projet
  `nature_projet` ENUM('CREATION', 'EXTENSION') NOT NULL,
  `secteur_activite` VARCHAR(100) NOT NULL,
  `emplois_directs` INT NOT NULL,
  `is_eco_transition` TINYINT(1) NOT NULL DEFAULT 0,
  `banque_partenaire` VARCHAR(100) NOT NULL,

  -- Étape 3 : CAPEX & Financement
  `capex_etudes` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `capex_foncier` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `capex_immeuble` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `capex_amenagement` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `capex_materiel` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `capex_divers` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `mode_financement` ENUM('100_FONDS_PROPRES', 'MIXTE') NOT NULL,
  `part_fonds_propres` DECIMAL(5, 2) NOT NULL DEFAULT 100.00,
  `montant_dette` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,

  -- Étape 4 : Exploitation Prévisionnelle
  `annee_demarrage` INT NOT NULL,
  `ca_cible_croisiere` DECIMAL(15, 2) NOT NULL,
  `profil_montee_charge` ENUM('STANDARD', 'PRUDENT', 'RAPIDE') NOT NULL,
  `ratio_cogs` DECIMAL(5, 2) NOT NULL DEFAULT 25.00,
  `salaire_moyen_brut` DECIMAL(15, 2) NOT NULL,
  `part_export` DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  `dette_taux` DECIMAL(5, 2) NULL,
  `dette_duree` INT NULL,

  `createdAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  CONSTRAINT `fk_dossier_stepper_inputs_dossier_id`
    FOREIGN KEY (`dossier_id`) REFERENCES `dossiers` (`id`)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Initialisation / Mise à jour pour le programme Charte TPME
UPDATE programs SET has_volets = 1, math_config = '{"cnss_rate": 1.2109, "primes": {"territoriale_zone_a": 0.10, "territoriale_zone_b": 0.15, "sectorielle": 0.05, "ecologique": 0.03}, "profils_croissance": {"STANDARD": [0.20, 0.70, 0.85, 1.0, 1.0, 1.0], "PRUDENT": [0.15, 0.50, 0.75, 0.90, 1.0, 1.0], "RAPIDE": [0.40, 0.80, 1.0, 1.0, 1.0, 1.0]}}' WHERE nom LIKE '%Charte TPME%' OR name LIKE '%Charte TPME%';
