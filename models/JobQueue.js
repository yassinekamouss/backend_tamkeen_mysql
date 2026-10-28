const { DataTypes } = require("sequelize");
const { sequelize } = require("../config/db");

/**
 * Modèle JobQueue — File d'attente persistante (Pattern Transactional Outbox)
 * Adossée à MySQL 8.0 avec verrouillage de ligne non-bloquant SKIP LOCKED.
 */
const JobQueue = sequelize.define(
  "JobQueue",
  {
    id: {
      type: DataTypes.BIGINT,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING(100),
      allowNull: false,
      comment: "Nom/Type de la tâche (ex: MLOPS_DISPATCH, PDF_VOLET_1_DISPATCH)",
    },
    payload: {
      type: DataTypes.JSON,
      allowNull: false,
      comment: "Données nécessaires à l'exécution de la tâche",
    },
    status: {
      type: DataTypes.ENUM("PENDING", "PROCESSING", "COMPLETED", "FAILED"),
      defaultValue: "PENDING",
      allowNull: false,
      comment: "État d'avancement de la tâche",
    },
    priority: {
      type: DataTypes.INTEGER,
      defaultValue: 10,
      allowNull: false,
      comment: "Priorité de dépilage (les valeurs plus élevées sont prioritaires)",
    },
    attempts: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
      allowNull: false,
      comment: "Nombre d'essais d'exécution réalisés",
    },
    max_attempts: {
      type: DataTypes.INTEGER,
      defaultValue: 3,
      allowNull: false,
      comment: "Nombre maximal de tentatives avant relégation en Dead Letter Queue",
    },
    next_run_at: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Horodatage de la prochaine exécution éligible (backoff)",
    },
    locked_at: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Horodatage de réservation (lease) par le worker",
    },
    locked_by: {
      type: DataTypes.STRING(100),
      allowNull: true,
      comment: "Identifiant du worker/processus ayant réservé la tâche",
    },
    last_error: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: "Trace ou message de la dernière exception rencontrée",
    },
    idempotency_key: {
      type: DataTypes.STRING(191),
      allowNull: true,
      unique: true,
      comment: "Clé unique d'idempotence prévenant les doublons d'insertion",
    },
    completed_at: {
      type: DataTypes.DATE,
      allowNull: true,
      comment: "Date de fin d'exécution réussie",
    },
  },
  {
    tableName: "sys_job_queue",
    timestamps: true,
    indexes: [
      {
        name: "idx_job_queue_prio_dequeue",
        fields: [
          "status",
          { name: "priority", order: "DESC" },
          { name: "id", order: "ASC" },
          "next_run_at",
        ],
      },
      {
        name: "idx_job_queue_stale",
        fields: ["status", "locked_at"],
      },
      {
        name: "idx_job_queue_idempotency",
        unique: true,
        fields: ["idempotency_key"],
      },
    ],
  }
);

module.exports = JobQueue;
