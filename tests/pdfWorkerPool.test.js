const assert = require("assert");
const { PdfWorkerPool } = require("../utils/pdfWorkerPool");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DU WORKER POOL PUPPETEER (CONCURRENCE)");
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
  }
}

async function main() {
  // 1. Test de respect strict de la concurrence maximale (limit = 1)
  await runAsyncTest("Garantit qu'au maximum 1 seule tâche s'exécute à la fois (concurrency = 1)", async () => {
    const pool = new PdfWorkerPool(1, 10000);
    let maxObservedRunning = 0;
    const executionOrder = [];

    const makeTask = (id, delayMs) => async () => {
      maxObservedRunning = Math.max(maxObservedRunning, pool.running);
      assert.ok(pool.running <= 1, `Concurrence violée: ${pool.running} tâches actives simultanément.`);
      executionOrder.push(`start_${id}`);
      await new Promise((r) => setTimeout(r, delayMs));
      executionOrder.push(`end_${id}`);
      return `result_${id}`;
    };

    // Lancement de 3 tâches concurrentes
    const p1 = pool.enqueue(makeTask(1, 30));
    const p2 = pool.enqueue(makeTask(2, 20));
    const p3 = pool.enqueue(makeTask(3, 10));

    const results = await Promise.all([p1, p2, p3]);

    assert.deepStrictEqual(results, ["result_1", "result_2", "result_3"]);
    assert.strictEqual(maxObservedRunning, 1);
    // Vérification de l'ordre FIFO strict
    assert.deepStrictEqual(executionOrder, [
      "start_1", "end_1",
      "start_2", "end_2",
      "start_3", "end_3",
    ]);
    assert.strictEqual(pool.getStats().totalProcessed, 3);
    assert.strictEqual(pool.getStats().running, 0);
  });

  // 2. Test de statistiques du pool
  await runAsyncTest("Expose des statistiques d'état précises (running, queued, totalProcessed)", async () => {
    const pool = new PdfWorkerPool(2, 10000);
    const delayedTask = () => new Promise((r) => setTimeout(r, 40));

    const p1 = pool.enqueue(delayedTask);
    const p2 = pool.enqueue(delayedTask);
    const p3 = pool.enqueue(delayedTask);

    const statsMid = pool.getStats();
    assert.strictEqual(statsMid.running, 2);
    assert.strictEqual(statsMid.queued, 1);

    await Promise.all([p1, p2, p3]);

    const statsEnd = pool.getStats();
    assert.strictEqual(statsEnd.running, 0);
    assert.strictEqual(statsEnd.queued, 0);
    assert.strictEqual(statsEnd.totalProcessed, 3);
  });

  // 3. Test de timeout de sécurité si une tâche freeze
  await runAsyncTest("Déclenche un timeout de garde-fou et libère le worker si une tâche bloque", async () => {
    const pool = new PdfWorkerPool(1, 50); // Timeout 50ms
    const hangingTask = () => new Promise((r) => setTimeout(r, 500)); // 500ms > 50ms

    let caughtError = null;
    try {
      await pool.enqueue(hangingTask);
    } catch (err) {
      caughtError = err;
    }

    assert.ok(caughtError !== null, "La promesse doit être rejetée en cas de timeout.");
    assert.ok(caughtError.message.includes("Timeout"));
    assert.strictEqual(pool.getStats().totalFailed, 1);
    assert.strictEqual(pool.running, 0, "Le pool doit avoir libéré le worker.");
  });

  console.log("\n=======================================================");
  console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
  console.log("=======================================================\n");

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main();
