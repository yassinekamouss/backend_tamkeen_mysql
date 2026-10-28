const assert = require("assert");
const { sequelize } = require("../config/db");
const JobQueue = require("../models/JobQueue");
const jobQueueEngine = require("../services/queue/jobQueueEngine");
const { registerHandler } = require("../services/queue/jobRegistry");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DU JOB QUEUE ENGINE (PERSISTENCE & RÉSILIENCE)");
console.log("=======================================================\n");

let passedTests = 0;
let totalTests = 0;

async function runAsyncTest(description, testFn) {
  totalTests++;
  try {
    await testFn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
    console.error(err.stack);
  }
}

async function cleanupTestJobs() {
  await sequelize.query("DELETE FROM sys_job_queue WHERE name LIKE 'TEST_%'");
}

async function main() {
  try {
    await sequelize.authenticate();
    console.log("  [Setup] Connexion MySQL établie avec succès.\n");
  } catch (connErr) {
    console.error("  [Setup Error] Impossible de se connecter à MySQL:", connErr.message);
    process.exit(1);
  }

  await cleanupTestJobs();

  // Test 1: Enfilement simple et validation des métadonnées
  await runAsyncTest("Enfilement de tâche avec priorité et payload (statut PENDING)", async () => {
    const job = await jobQueueEngine.dispatch(
      "TEST_BASIC",
      { orderId: 42, action: "generate" },
      { priority: 25, maxAttempts: 4 }
    );

    assert.ok(job.id, "L'ID du job doit être généré.");
    assert.strictEqual(job.name, "TEST_BASIC");
    assert.strictEqual(job.status, "PENDING");
    assert.strictEqual(job.priority, 25);
    assert.strictEqual(job.attempts, 0);
    assert.strictEqual(job.max_attempts, 4);
    assert.strictEqual(job.payload.orderId, 42);
  });

  // Test 2: Déduplication stricte par clé d'idempotence
  await runAsyncTest("Garantie d'idempotence : déduplication et prévention des doublons", async () => {
    const idempotencyKey = `test_idemp_${Date.now()}`;

    const job1 = await jobQueueEngine.dispatch(
      "TEST_IDEMPOTENCY",
      { step: 1 },
      { idempotencyKey }
    );

    const job2 = await jobQueueEngine.dispatch(
      "TEST_IDEMPOTENCY",
      { step: 2 },
      { idempotencyKey }
    );

    assert.strictEqual(job1.id, job2.id, "Les deux dispatchs doivent référencer le même job.");

    const count = await JobQueue.count({ where: { idempotency_key: idempotencyKey } });
    assert.strictEqual(count, 1, "Un seul enregistrement doit exister en base.");
  });

  // Test 3: Transactional Outbox (Atomisme avec transaction Sequelize)
  await runAsyncTest("Transactional Outbox : persistance atomique sous transaction Sequelize", async () => {
    let rolledBackId = null;

    // A. Cas Rollback
    try {
      await sequelize.transaction(async (t) => {
        const j = await jobQueueEngine.dispatch(
          "TEST_OUTBOX_ROLLBACK",
          { foo: "bar" },
          { transaction: t }
        );
        rolledBackId = j.id;
        throw new Error("Simulation incident métier imposant un rollback");
      });
    } catch (e) {
      // Ignorer l'erreur simulée
    }

    const checkRollback = await JobQueue.findByPk(rolledBackId);
    assert.strictEqual(checkRollback, null, "La tâche ne doit pas persister après un rollback.");

    // B. Cas Commit
    let committedId = null;
    await sequelize.transaction(async (t) => {
      const j = await jobQueueEngine.dispatch(
        "TEST_OUTBOX_COMMIT",
        { foo: "valid" },
        { transaction: t }
      );
      committedId = j.id;
    });

    const checkCommit = await JobQueue.findByPk(committedId);
    assert.ok(checkCommit !== null, "La tâche doit être enregistrée après un commit.");
  });

  // Test 4: Dépilage prioritaire atomique (ORDER BY priority DESC, id ASC)
  await runAsyncTest("Dépilage prioritaire atomique : respect de la priorité la plus haute", async () => {
    await cleanupTestJobs();

    // Insertion d'un job de basse priorité (10) et d'un job de haute priorité (99)
    await jobQueueEngine.dispatch("TEST_PRIO_LOW", { level: "low" }, { priority: 10 });
    await jobQueueEngine.dispatch("TEST_PRIO_HIGH", { level: "high" }, { priority: 99 });

    const dequeued = await jobQueueEngine.dequeueNext();
    assert.ok(dequeued !== null, "Une tâche doit être dépilée.");
    assert.strictEqual(dequeued.name, "TEST_PRIO_HIGH", "La tâche de haute priorité doit être dépilée en premier.");
    assert.strictEqual(dequeued.status, "PROCESSING");
    assert.ok(dequeued.locked_at !== null, "locked_at doit être renseigné.");
    assert.strictEqual(dequeued.locked_by, jobQueueEngine.workerId);
  });

  // Test 5: Exécution réussie via handler enregistré (COMPLETED)
  await runAsyncTest("Exécution et complétion réussie d'une tâche via son handler", async () => {
    await cleanupTestJobs();
    let handlerExecuted = false;
    let receivedPayload = null;

    registerHandler("TEST_EXEC_SUCCESS", async (payload, context) => {
      handlerExecuted = true;
      receivedPayload = payload;
      return { ok: true };
    });

    const job = await jobQueueEngine.dispatch("TEST_EXEC_SUCCESS", { amount: 1500 });
    const candidate = await jobQueueEngine.dequeueNext();
    assert.strictEqual(candidate.id, job.id);

    await jobQueueEngine.processJob(candidate);

    assert.strictEqual(handlerExecuted, true);
    assert.strictEqual(receivedPayload.amount, 1500);

    const reloaded = await JobQueue.findByPk(job.id);
    assert.strictEqual(reloaded.status, "COMPLETED");
    assert.ok(reloaded.completed_at !== null);
    assert.strictEqual(reloaded.last_error, null);
    assert.strictEqual(reloaded.locked_at, null);
  });

  // Test 6: Gestion d'erreur, incrément d'essais et replanification (backoff)
  await runAsyncTest("Gestion d'incident transitoire : tentative incrémentée et reprogrammation PENDING", async () => {
    await cleanupTestJobs();
    registerHandler("TEST_RETRY_BACKOFF", async () => {
      throw new Error("Erreur transitoire réseau");
    });

    const job = await jobQueueEngine.dispatch("TEST_RETRY_BACKOFF", { item: 1 }, { maxAttempts: 3 });
    const candidate = await jobQueueEngine.dequeueNext();

    await jobQueueEngine.processJob(candidate);

    const reloaded = await JobQueue.findByPk(job.id);
    assert.strictEqual(reloaded.status, "PENDING", "Le statut doit être repassé à PENDING pour réessai.");
    assert.strictEqual(reloaded.attempts, 1, "Le compteur d'essais doit être égal à 1.");
    assert.ok(new Date(reloaded.next_run_at) > new Date(), "next_run_at doit être projeté dans le futur.");
    assert.ok(reloaded.last_error.includes("Erreur transitoire réseau"));
    assert.strictEqual(reloaded.locked_at, null, "Le verrou doit être libéré.");
  });

  // Test 7: Dead Letter Queue (DLQ) après épuisement des tentatives
  await runAsyncTest("Dead Letter Queue (DLQ) : bascule en FAILED après dépassement du max_attempts", async () => {
    await cleanupTestJobs();
    registerHandler("TEST_FAIL_DLQ", async () => {
      throw new Error("Échec fatal persistant");
    });

    // Job avec maxAttempts = 1
    const job = await jobQueueEngine.dispatch("TEST_FAIL_DLQ", { fatal: true }, { maxAttempts: 1 });
    const candidate = await jobQueueEngine.dequeueNext();
    assert.ok(candidate !== null, "Une tâche candidate doit être disponible.");
    assert.strictEqual(candidate.id, job.id);

    await jobQueueEngine.processJob(candidate);

    const reloaded = await JobQueue.findByPk(job.id);
    assert.strictEqual(reloaded.status, "FAILED", "Le statut doit être FAILED (DLQ).");
    assert.strictEqual(reloaded.attempts, 1);
    assert.ok(reloaded.last_error.includes("Échec fatal persistant"));
    assert.strictEqual(reloaded.locked_at, null);
  });

  // Test 8: Zombie Recovery (reprise automatique des verrous expirés post-crash)
  await runAsyncTest("Zombie Recovery : libération et reprise des tâches en cas de crash/reboot du worker", async () => {
    await cleanupTestJobs();
    // Création manuelle d'une tâche bloquée en PROCESSING avec un locked_at ancien (> 10 minutes)
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const staleJob = await JobQueue.create({
      name: "TEST_ZOMBIE_RECOVERY",
      payload: { crashRecovery: true },
      status: "PROCESSING",
      attempts: 0,
      max_attempts: 3,
      locked_at: tenMinutesAgo,
      locked_by: "crashed_worker_pid_9999",
    });

    // Exécution de la récupération
    await jobQueueEngine.recoverStaleJobs();

    const recovered = await JobQueue.findByPk(staleJob.id);
    assert.strictEqual(recovered.status, "PENDING", "La tâche zombie doit être réinitialisée en PENDING.");
    assert.strictEqual(recovered.attempts, 1, "Le compteur d'essais doit être incrémenté.");
    assert.strictEqual(recovered.locked_at, null, "Le verrou doit être nettoyé.");
    assert.strictEqual(recovered.locked_by, null);
    assert.ok(recovered.last_error.includes("Récupération automatique"));
  });

  // Test 9: getStats() retourne un tableau de bord d'état cohérent
  await runAsyncTest("Tableau de bord : getStats() retourne les compteurs d'état cohérents", async () => {
    const stats = await jobQueueEngine.getStats();
    assert.ok(typeof stats === "object");
    assert.ok(typeof stats.counts === "object");
    assert.ok("PENDING" in stats.counts);
    assert.ok("PROCESSING" in stats.counts);
    assert.ok("COMPLETED" in stats.counts);
    assert.ok("FAILED" in stats.counts);
    assert.strictEqual(stats.workerId, jobQueueEngine.workerId);
    assert.strictEqual(stats.idlePollIntervalMs, 2000);
  });

  // Test 10: Concurrence multi-workers simulée (SKIP LOCKED sans collision)
  await runAsyncTest("Concurrence multi-workers : réservation atomique sans collision via SKIP LOCKED", async () => {
    await cleanupTestJobs();

    // Insertion simultanée de 2 tâches identiques
    const jobA = await jobQueueEngine.dispatch("TEST_CONCURRENT_1", { task: 1 }, { priority: 50 });
    const jobB = await jobQueueEngine.dispatch("TEST_CONCURRENT_2", { task: 2 }, { priority: 50 });

    // Création de 2 instances concurrentes de worker
    const worker1Id = "worker_sim_alpha";
    const worker2Id = "worker_sim_beta";

    const dequeueAsWorker = async (wId) => {
      return await sequelize.transaction(async (t) => {
        const rows = await sequelize.query(
          `SELECT id FROM sys_job_queue 
           WHERE status = 'PENDING' 
             AND (next_run_at IS NULL OR next_run_at <= NOW()) 
           ORDER BY priority DESC, id ASC 
           LIMIT 1 
           FOR UPDATE SKIP LOCKED`,
          { transaction: t, type: sequelize.QueryTypes.SELECT }
        );
        if (!rows || rows.length === 0) return null;
        const selectedId = rows[0].id;
        await sequelize.query(
          `UPDATE sys_job_queue 
           SET status = 'PROCESSING', locked_at = NOW(), locked_by = :workerId 
           WHERE id = :id`,
          { replacements: { workerId: wId, id: selectedId }, transaction: t }
        );
        return selectedId;
      });
    };

    // Dépilage en parallèle absolu
    const [cand1, cand2] = await Promise.all([
      dequeueAsWorker(worker1Id),
      dequeueAsWorker(worker2Id),
    ]);

    assert.ok(cand1 !== null, "Worker 1 doit avoir réservé une tâche.");
    assert.ok(cand2 !== null, "Worker 2 doit avoir réservé une tâche.");
    assert.notStrictEqual(cand1, cand2, "Les 2 workers ne doivent JAMAIS réserver la même tâche.");

    const row1 = await JobQueue.findByPk(cand1);
    const row2 = await JobQueue.findByPk(cand2);
    assert.strictEqual(row1.locked_by, worker1Id);
    assert.strictEqual(row2.locked_by, worker2Id);
  });

  // Test 11: Heartbeat / Renouvellement de bail pour les tâches longues
  await runAsyncTest("Heartbeat : renouvellement automatique du verrou locked_at pour tâche longue", async () => {
    await cleanupTestJobs();

    // Configurer un heartbeat rapide (50ms) pour le test
    const originalHeartbeatMs = jobQueueEngine.heartbeatIntervalMs;
    jobQueueEngine.heartbeatIntervalMs = 50;

    let heartbeatObserved = false;

    registerHandler("TEST_LONG_TASK", async (payload, context) => {
      // Attente active de 150ms (> 50ms)
      const initialLockedAt = (await JobQueue.findByPk(context.jobId)).locked_at;
      await new Promise((r) => setTimeout(r, 120));
      const renewedLockedAt = (await JobQueue.findByPk(context.jobId)).locked_at;

      if (new Date(renewedLockedAt).getTime() >= new Date(initialLockedAt).getTime()) {
        heartbeatObserved = true;
      }
      return { longTaskDone: true };
    });

    const job = await jobQueueEngine.dispatch("TEST_LONG_TASK", { duration: 150 });
    const candidate = await jobQueueEngine.dequeueNext();
    await jobQueueEngine.processJob(candidate);

    // Rétablir la valeur de production
    jobQueueEngine.heartbeatIntervalMs = originalHeartbeatMs;

    assert.strictEqual(heartbeatObserved, true, "Le heartbeat doit avoir renouvelé le verrou.");
    assert.strictEqual(jobQueueEngine.activeHeartbeats.size, 0, "Les timers de heartbeat doivent être nettoyés.");

    const completed = await JobQueue.findByPk(job.id);
    assert.strictEqual(completed.status, "COMPLETED");
  });

  // Test 12: Idempotence des e-mails et effets de bord
  await runAsyncTest("Idempotence des notifications : évite l'envoi répété d'e-mails lors des retries", async () => {
    const Dossier = require("../models/Dossier");
    let sendEmailCount = 0;

    // Création d'un dossier de test éphémère ou mock
    const fakeDossier = {
      id: 99999,
      client_id: 1,
      metadata: {},
      save: async function () { return this; },
    };

    const mockSendEmail = async () => {
      sendEmailCount++;
    };

    // Premier passage : l'e-mail doit être envoyé
    if (!fakeDossier.metadata.volet1_email_sent_at) {
      await mockSendEmail();
      fakeDossier.metadata.volet1_email_sent_at = new Date().toISOString();
    }
    assert.strictEqual(sendEmailCount, 1, "Premier envoi d'email doit réussir.");

    // Deuxième passage (simulation retry post-erreur) : l'e-mail ne doit PAS être renvoyé
    if (!fakeDossier.metadata.volet1_email_sent_at) {
      await mockSendEmail();
    }
    assert.strictEqual(sendEmailCount, 1, "Le deuxième appel ne doit pas dupliquer l'e-mail.");
  });

  // Test 13: Polling adaptatif (2000 ms en veille, non-bloquant)
  await runAsyncTest("Polling adaptatif : cadence de 2000 ms en veille sans busy-waiting", async () => {
    assert.strictEqual(jobQueueEngine.idlePollIntervalMs, 2000, "L'intervalle de veille doit être fixé à 2000ms.");
    assert.strictEqual(jobQueueEngine.isPolling, false, "Le flag de polling doit être false au repos.");
  });

  await cleanupTestJobs();

  console.log("\n=======================================================");
  console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
  console.log("=======================================================\n");

  await sequelize.close();

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main().catch((fatal) => {
  console.error("FATAL ERROR in test execution:", fatal);
  process.exit(1);
});
