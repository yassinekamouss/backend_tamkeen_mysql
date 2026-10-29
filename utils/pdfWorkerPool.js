/**
 * pdfWorkerPool.js — File d'attente FIFO et régulation de concurrence pour Puppeteer
 *
 * Ce composant protège les ressources du serveur (RAM et I/O) sur un VPS modeste
 * en limitant le nombre d'instances Chromium actives simultanément.
 *
 * Toutes les requêtes de génération PDF excédentaires sont mises en file d'attente
 * et dépilées séquentiellement selon le principe FIFO avec un timeout de garde-fou.
 */

class PdfWorkerPool {
  constructor(concurrency = 1, timeoutMs = 60000) {
    this.concurrency = Math.max(1, parseInt(concurrency, 10) || 1);
    this.timeoutMs = parseInt(timeoutMs, 10) || 60000;
    this.running = 0;
    this.queue = [];
    this.totalProcessed = 0;
    this.totalFailed = 0;
  }

  /**
   * Soumet une tâche de génération PDF à la file d'attente régulée.
   * @param {() => Promise<any>} taskFn Fonction asynchrone exécutant la génération
   * @returns {Promise<any>}
   */
  enqueue(taskFn) {
    return new Promise((resolve, reject) => {
      this.queue.push({ taskFn, resolve, reject, queuedAt: Date.now() });
      this._processNext();
    });
  }

  _processNext() {
    if (this.running >= this.concurrency || this.queue.length === 0) {
      return;
    }

    const item = this.queue.shift();
    this.running++;

    let isSettled = false;
    let timer = null;

    // Timeout de sécurité pour éviter de bloquer indéfiniment le pool si Chromium freeze
    if (this.timeoutMs > 0) {
      timer = setTimeout(() => {
        if (!isSettled) {
          isSettled = true;
          this.running--;
          this.totalFailed++;
          item.reject(new Error(`[PdfWorkerPool Timeout] La génération du PDF a dépassé la limite de ${this.timeoutMs}ms.`));
          this._processNext();
        }
      }, this.timeoutMs);
    }

    // Exécution de la tâche
    Promise.resolve()
      .then(() => item.taskFn())
      .then((result) => {
        if (!isSettled) {
          isSettled = true;
          if (timer) clearTimeout(timer);
          this.running--;
          this.totalProcessed++;
          item.resolve(result);
          this._processNext();
        }
      })
      .catch((err) => {
        if (!isSettled) {
          isSettled = true;
          if (timer) clearTimeout(timer);
          this.running--;
          this.totalFailed++;
          item.reject(err);
          this._processNext();
        }
      });
  }

  /**
   * Retourne l'état courant de la file d'attente
   */
  getStats() {
    return {
      concurrencyLimit: this.concurrency,
      running: this.running,
      queued: this.queue.length,
      totalProcessed: this.totalProcessed,
      totalFailed: this.totalFailed,
    };
  }
}

// Instance singleton configurée depuis l'environnement
// F6: Concurrence strictement bornée à 1 sur VPS 4 vCPU / 8 Go RAM pour éliminer les risques d'OOM
const parsedConcurrency = parseInt(process.env.PDF_CONCURRENCY_LIMIT, 10);
const defaultConcurrency = (!isNaN(parsedConcurrency) && parsedConcurrency > 0) ? Math.min(parsedConcurrency, 1) : 1;
const defaultTimeout = parseInt(process.env.PDF_RENDER_TIMEOUT_MS, 10) || 60000;
const defaultPool = new PdfWorkerPool(defaultConcurrency, defaultTimeout);

module.exports = defaultPool;
module.exports.PdfWorkerPool = PdfWorkerPool;
