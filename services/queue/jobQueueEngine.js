const crypto = require("crypto");
const os = require("os");
const { Op } = require("sequelize");
const { sequelize } = require("../../config/db");
const JobQueue = require("../../models/JobQueue");
const { getHandler } = require("./jobRegistry");

/**
 * JobQueueEngine — Moteur de file d'attente résiliente adossé à MySQL 8.0
 * Implémente le pattern Transactional Outbox avec concurrence sécurisée (SKIP LOCKED),
 * polling adaptatif maîtrisé (2s en veille, immédiat en rafale), renouvellement de bail
 * (heartbeat pour tâches longues), reprise post-crash (zombie recovery), backoff exponentiel et DLQ.
 */
class JobQueueEngine {
  constructor() {
    this.workerId =
      process.env.WORKER_ID ||
      `${os.hostname().replace(/[^a-zA-Z0-9_-]/g, "_")}_${process.pid}_${crypto.randomBytes(3).toString("hex")}`;
    this.isRunning = false;
    this.isPolling = false;
    this.activeJobsCount = 0;
    this.concurrency = 1;
    this.idlePollIntervalMs = 2000; // 2 secondes lorsqu'aucune tâche n'est disponible
    this.staleLockTimeoutMs = 5 * 60 * 1000; // 5 minutes
    this.heartbeatIntervalMs = 60 * 1000; // 60 secondes pour les tâches longues
    this.pollTimer = null;
    this.staleRecoveryTimer = null;
    this.context = {};
    this.activeHeartbeats = new Map(); // jobId -> intervalTimer
  }

  /**
   * Enfile une tâche dans la file persistante.
   * Compatible avec les transactions Sequelize existantes (Transactional Outbox).
   *
   * @param {string} name Nom de la tâche (ex: MLOPS_DISPATCH, PDF_VOLET_1_DISPATCH)
   * @param {object} payload Données de la tâche
   * @param {object} [options] Options d'enfilement
   * @param {number} [options.priority=10] Priorité (plus élevée = dépilée en premier)
   * @param {number} [options.delaySeconds=0] Délai avant éligibilité d'exécution
   * @param {string} [options.idempotencyKey=null] Clé unique pour prévenir les doublons
   * @param {object} [options.transaction=null] Transaction Sequelize parente
   * @param {number} [options.maxAttempts=3] Nombre maximal de tentatives
   * @returns {Promise<JobQueue>} Instance de la tâche enfilée
   */
  async dispatch(name, payload, options = {}) {
    if (!name || typeof name !== "string") {
      throw new Error("Paramètre 'name' requis et doit être une chaîne non-vide.");
    }
    if (!payload || typeof payload !== "object") {
      throw new Error("Paramètre 'payload' requis et doit être un objet.");
    }

    const {
      priority = 10,
      delaySeconds = 0,
      idempotencyKey = null,
      transaction = null,
      maxAttempts = 3,
    } = options;

    // Si delaySeconds <= 0, next_run_at est null (éligibilité immédiate, immunisé contre le clock skew)
    const nextRunAt =
      delaySeconds > 0
        ? new Date(Date.now() + delaySeconds * 1000)
        : null;

    // Déduplication stricte par clé d'idempotence
    if (idempotencyKey) {
      const existing = await JobQueue.findOne({
        where: { idempotency_key: idempotencyKey },
        transaction,
      });

      if (existing) {
        return existing;
      }
    }

    try {
      const job = await JobQueue.create(
        {
          name,
          payload,
          priority,
          status: "PENDING",
          attempts: 0,
          max_attempts: maxAttempts,
          next_run_at: nextRunAt,
          idempotency_key: idempotencyKey,
        },
        { transaction }
      );

      // Si le worker tourne et hors transaction active, réveil immédiat sans attendre les 2s de veille
      if (this.isRunning && !transaction) {
        this.triggerImmediatePoll();
      }

      return job;
    } catch (err) {
      // Gestion de collision concurrente sur clé d'idempotence unique
      if (err.name === "SequelizeUniqueConstraintError" && idempotencyKey) {
        return await JobQueue.findOne({
          where: { idempotency_key: idempotencyKey },
          transaction,
        });
      }
      throw err;
    }
  }

  /**
   * Dépile atomiquement la tâche éligible prioritaire via SELECT ... FOR UPDATE SKIP LOCKED.
   * Utilise l'index couvrant ordonné idx_job_queue_prio_dequeue (sans filesort).
   *
   * @returns {Promise<JobQueue|null>}
   */
  async dequeueNext() {
    try {
      const candidateId = await sequelize.transaction(async (t) => {
        // 1. Sélection atomique de la tâche prioritaire (Index covered, sans filesort)
        const rows = await sequelize.query(
          `SELECT id FROM sys_job_queue 
           WHERE status = 'PENDING' 
             AND (next_run_at IS NULL OR next_run_at <= NOW()) 
           ORDER BY priority DESC, id ASC 
           LIMIT 1 
           FOR UPDATE SKIP LOCKED`,
          { transaction: t, type: sequelize.QueryTypes.SELECT }
        );

        if (!rows || rows.length === 0) {
          return null;
        }

        const selectedId = rows[0].id;

        // 2. Verrouillage / lease immédiat de la tâche (< 2ms)
        await sequelize.query(
          `UPDATE sys_job_queue 
           SET status = 'PROCESSING', 
               locked_at = NOW(), 
               locked_by = :workerId 
           WHERE id = :id`,
          {
            replacements: { workerId: this.workerId, id: selectedId },
            transaction: t,
          }
        );

        return selectedId;
      });

      if (!candidateId) {
        return null;
      }

      // Rechargement hors transaction pour exécution découplée
      return await JobQueue.findByPk(candidateId);
    } catch (err) {
      console.error("[JobQueue Engine Error] Erreur lors du dequeueNext:", err?.message || err);
      return null;
    }
  }

  /**
   * Traitement d'une tâche réservée avec Heartbeat pour les tâches longues
   *
   * @param {JobQueue} job
   */
  async processJob(job) {
    if (!job) return;

    this.activeJobsCount++;
    const startTime = Date.now();
    const handler = getHandler(job.name);

    if (!handler) {
      const errMsg = `Aucun handler enregistré pour la tâche '${job.name}'.`;
      console.error(`[JobQueue Engine Error] Job #${job.id}: ${errMsg}`);

      await job.update({
        status: "FAILED",
        locked_at: null,
        locked_by: null,
        last_error: errMsg,
      });

      this.activeJobsCount--;
      return;
    }

    // Mise en place du Heartbeat (renouvellement de bail pour tâches longues)
    const heartbeatInterval = setInterval(async () => {
      try {
        await sequelize.query(
          `UPDATE sys_job_queue 
           SET locked_at = NOW() 
           WHERE id = :id AND status = 'PROCESSING' AND locked_by = :workerId`,
          {
            replacements: { id: job.id, workerId: this.workerId },
            type: sequelize.QueryTypes.UPDATE,
          }
        );
      } catch (hbErr) {
        console.warn(`[JobQueue Heartbeat] Avertissement renouvellement bail Job #${job.id}:`, hbErr?.message);
      }
    }, this.heartbeatIntervalMs);

    this.activeHeartbeats.set(job.id, heartbeatInterval);

    try {
      console.log(
        `[JobQueue Engine] [${this.workerId}] Début Job #${job.id} (${job.name}, essai ${job.attempts + 1}/${job.max_attempts})...`
      );

      const result = await handler(job.payload, {
        ...this.context,
        workerId: this.workerId,
        jobId: job.id,
      });

      const durationMs = Date.now() - startTime;
      console.log(
        `[JobQueue Engine] [${this.workerId}] Job #${job.id} (${job.name}) complété en ${durationMs}ms.`
      );

      await job.update({
        status: "COMPLETED",
        completed_at: new Date(),
        locked_at: null,
        locked_by: null,
        last_error: null,
      });
    } catch (err) {
      const durationMs = Date.now() - startTime;
      const currentAttempts = (job.attempts || 0) + 1;
      const maxAttempts = job.max_attempts || 3;
      const errorMsg = err?.stack || err?.message || String(err);

      console.error(
        `[JobQueue Engine] [${this.workerId}] Échec Job #${job.id} (${job.name}) après ${durationMs}ms. Tentative ${currentAttempts}/${maxAttempts}. Erreur: ${err?.message || err}`
      );

      if (currentAttempts < maxAttempts) {
        // Backoff exponentiel avec jitter : 2^attempts * 10s + jitter (0-5s)
        const baseDelaySec = Math.pow(2, currentAttempts) * 10;
        const jitterSec = Math.floor(Math.random() * 5);
        const retryDelaySec = Math.min(baseDelaySec + jitterSec, 3600);
        const nextRunAt = new Date(Date.now() + retryDelaySec * 1000);

        console.log(
          `[JobQueue Engine] Reprogrammation Job #${job.id} (${job.name}) dans ${retryDelaySec}s (${nextRunAt.toISOString()}).`
        );

        await job.update({
          status: "PENDING",
          attempts: currentAttempts,
          next_run_at: nextRunAt,
          locked_at: null,
          locked_by: null,
          last_error: errorMsg,
        });
      } else {
        // Relégation définitive en Dead Letter Queue (DLQ)
        console.error(
          `[JobQueue DLQ Alert] Job #${job.id} (${job.name}) définitivement échoué après ${currentAttempts} tentatives. Transfert en DLQ.`
        );

        await job.update({
          status: "FAILED",
          attempts: currentAttempts,
          locked_at: null,
          locked_by: null,
          last_error: errorMsg,
        });

        if (this.context.io) {
          try {
            this.context.io.to("admins").emit("job_queue:dlq_alert", {
              jobId: job.id,
              name: job.name,
              attempts: currentAttempts,
              error: err?.message || "Échec définitif de la tâche",
              timestamp: new Date().toISOString(),
            });
          } catch (socketErr) {
            console.warn("[JobQueue Engine] Échec notification socket DLQ:", socketErr?.message);
          }
        }
      }
    } finally {
      // Nettoyage certain du heartbeat
      clearInterval(heartbeatInterval);
      this.activeHeartbeats.delete(job.id);

      this.activeJobsCount--;

      // Enchaînement immédiat si d'autres tâches sont en attente
      if (this.isRunning) {
        this.triggerImmediatePoll();
      }
    }
  }

  /**
   * Récupération automatique des tâches zombies / abandonnées post-crash ou reboot.
   */
  async recoverStaleJobs() {
    try {
      const isTestEnv = process.env.NODE_ENV === "test";
      const timeoutSeconds = isTestEnv
        ? Math.max(Math.floor(this.staleLockTimeoutMs / 1000), 1)
        : Math.max(Math.floor(this.staleLockTimeoutMs / 1000), 60);

      const staleJobs = await sequelize.query(
        `SELECT id, name, attempts, max_attempts 
         FROM sys_job_queue 
         WHERE status = 'PROCESSING' 
           AND locked_at <= DATE_SUB(NOW(), INTERVAL :timeoutSeconds SECOND)`,
        {
          replacements: { timeoutSeconds },
          type: sequelize.QueryTypes.SELECT,
        }
      );

      if (staleJobs && staleJobs.length > 0) {
        console.warn(
          `[JobQueue Recovery] ${staleJobs.length} tâche(s) zombie(s) détectée(s) (verrou expiré > ${timeoutSeconds}s). Récupération en cours...`
        );

        for (const sj of staleJobs) {
          const nextAttempts = (sj.attempts || 0) + 1;
          if (nextAttempts < sj.max_attempts) {
            await sequelize.query(
              `UPDATE sys_job_queue 
               SET status = 'PENDING', 
                   attempts = :nextAttempts, 
                   locked_at = NULL, 
                   locked_by = NULL, 
                   last_error = 'Récupération automatique : verrou expiré (crash ou reboot worker)',
                   next_run_at = NOW() 
               WHERE id = :id AND status = 'PROCESSING'`,
              {
                replacements: { nextAttempts, id: sj.id },
              }
            );
            console.log(
              `[JobQueue Recovery] Job #${sj.id} (${sj.name}) réinitialisé en PENDING (tentative ${nextAttempts}/${sj.max_attempts}).`
            );
          } else {
            await sequelize.query(
              `UPDATE sys_job_queue 
               SET status = 'FAILED', 
                   attempts = :nextAttempts, 
                   locked_at = NULL, 
                   locked_by = NULL, 
                   last_error = 'Dépassement du nombre maximal de tentatives après expiration de verrou' 
               WHERE id = :id AND status = 'PROCESSING'`,
              {
                replacements: { nextAttempts, id: sj.id },
              }
            );
            console.error(
              `[JobQueue Recovery] Job #${sj.id} (${sj.name}) relégué en FAILED (DLQ) suite à dépassement de quota d'essais.`
            );
          }
        }
      }
    } catch (err) {
      console.error("[JobQueue Recovery Error] Échec de la récupération des tâches zombies:", err?.message || err);
    }
  }

  /**
   * Boucle principale de scrutation (polling)
   * Gestion adaptative : 2 secondes en veille, immédiat en cours de traitement.
   */
  async poll() {
    if (!this.isRunning || this.isPolling) {
      return;
    }

    if (this.activeJobsCount >= this.concurrency) {
      return;
    }

    this.isPolling = true;
    let foundWork = false;

    try {
      while (this.isRunning && this.activeJobsCount < this.concurrency) {
        const job = await this.dequeueNext();
        if (!job) {
          break; // File vide pour le moment
        }

        foundWork = true;

        // Lancement asynchrone non-bloquant pour respecter la concurrence
        this.processJob(job).catch((processErr) => {
          console.error("[JobQueue Engine Fatal] Exception non capturée dans processJob:", processErr);
        });
      }
    } finally {
      this.isPolling = false;

      // Si aucune tâche n'était disponible, mise en veille de 2 secondes.
      // Si une tâche a été dépilée, planifier un contrôle immédiat pour continuer à dépiler.
      const nextDelayMs = foundWork ? 0 : this.idlePollIntervalMs;
      this.scheduleNextPoll(nextDelayMs);
    }
  }

  /**
   * Planifie la prochaine itération du cycle de polling
   *
   * @param {number} delayMs Délai en millisecondes
   */
  scheduleNextPoll(delayMs = this.idlePollIntervalMs) {
    if (!this.isRunning) return;
    if (this.pollTimer) clearTimeout(this.pollTimer);

    this.pollTimer = setTimeout(() => {
      this.poll();
    }, delayMs);
  }

  /**
   * Déclenche immédiatement un cycle de polling (réveil du worker sans attendre les 2s)
   */
  triggerImmediatePoll() {
    if (!this.isRunning || this.isPolling) return;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    setImmediate(() => this.poll());
  }

  /**
   * Démarrage du moteur de queue
   *
   * @param {object} [options]
   * @param {number} [options.concurrency=1] Concurrence de traitement simultané
   * @param {number} [options.idlePollIntervalMs=2000] Fréquence de scrutation en veille (2s)
   * @param {number} [options.staleLockTimeoutMs=300000] Seuil d'expiration des verrous (5min)
   * @param {number} [options.heartbeatIntervalMs=60000] Intervalle de battement (60s)
   * @param {object} [options.io=null] Instance Socket.IO
   */
  start(options = {}) {
    if (this.isRunning) {
      console.warn("[JobQueue Engine] Le moteur est déjà actif.");
      return;
    }

    this.concurrency = options.concurrency || 1;
    this.idlePollIntervalMs = options.idlePollIntervalMs || 2000;
    this.staleLockTimeoutMs = options.staleLockTimeoutMs || 5 * 60 * 1000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs || 60 * 1000;
    this.context = { io: options.io || null };
    this.isRunning = true;

    console.log(
      `🚀 [JobQueue Engine] Moteur démarré. (Worker: ${this.workerId}, Concurrence: ${this.concurrency}, Veille: ${this.idlePollIntervalMs}ms, Heartbeat: ${this.heartbeatIntervalMs}ms)`
    );

    // 1. Récupération immédiate des tâches orphelines post-crash/reboot
    this.recoverStaleJobs();

    // 2. Tâche périodique de surveillance des verrous (toutes les 60s)
    this.staleRecoveryTimer = setInterval(() => {
      this.recoverStaleJobs();
    }, 60000);

    // 3. Lancement du premier cycle de dépilage
    this.scheduleNextPoll(0);
  }

  /**
   * Arrêt ordonné (graceful shutdown) du moteur
   *
   * @param {number} [timeoutMs=10000] Délai maximal d'attente des tâches en cours
   */
  async stop(timeoutMs = 10000) {
    if (!this.isRunning) return;

    console.log(`[JobQueue Engine] Arrêt ordonné demandé pour le worker ${this.workerId}...`);
    this.isRunning = false;

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    if (this.staleRecoveryTimer) {
      clearInterval(this.staleRecoveryTimer);
      this.staleRecoveryTimer = null;
    }

    // Annulation de tous les heartbeats actifs
    for (const [jobId, timer] of this.activeHeartbeats.entries()) {
      clearInterval(timer);
    }
    this.activeHeartbeats.clear();

    // Attente de la fin des tâches en cours d'exécution
    const startTime = Date.now();
    while (this.activeJobsCount > 0 && Date.now() - startTime < timeoutMs) {
      console.log(
        `[JobQueue Engine] En attente de finalisation de ${this.activeJobsCount} tâche(s) en cours...`
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
    }

    if (this.activeJobsCount > 0) {
      console.warn(
        `[JobQueue Engine] Timeout d'arrêt dépassé. ${this.activeJobsCount} tâche(s) restent en cours.`
      );
    } else {
      console.log(`✅ [JobQueue Engine] Toutes les tâches actives sont terminées. Moteur arrêté proprement.`);
    }
  }

  /**
   * Retourne l'état et les statistiques d'exécution de la file
   */
  async getStats() {
    const counts = await JobQueue.findAll({
      attributes: [
        "status",
        [sequelize.fn("COUNT", sequelize.col("id")), "count"],
      ],
      group: ["status"],
      raw: true,
    });

    const statusCounts = {
      PENDING: 0,
      PROCESSING: 0,
      COMPLETED: 0,
      FAILED: 0,
    };

    for (const item of counts) {
      if (statusCounts[item.status] !== undefined) {
        statusCounts[item.status] = parseInt(item.count, 10);
      }
    }

    return {
      workerId: this.workerId,
      isRunning: this.isRunning,
      activeJobsCount: this.activeJobsCount,
      concurrency: this.concurrency,
      idlePollIntervalMs: this.idlePollIntervalMs,
      counts: statusCounts,
    };
  }
}

// Export d'une instance singleton partagée
const jobQueueEngine = new JobQueueEngine();
module.exports = jobQueueEngine;
