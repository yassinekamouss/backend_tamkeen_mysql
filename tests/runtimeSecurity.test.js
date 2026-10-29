const assert = require("assert");
const http = require("http");
const express = require("express");
const helmet = require("helmet");
const fs = require("fs");
const path = require("path");
const defaultPool = require("../utils/pdfWorkerPool");
const { verifyFileSignature } = require("../utils/uploadHelper");
const validateAgentPayload = require("../middlewares/agentValidator");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DE SÉCURITÉ RUNTIME, UPLOADS & AGENT (M1)");
console.log("=======================================================\n");

let totalTests = 0;
let passedTests = 0;

function runSyncTest(description, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
  }
}

async function runAsyncTest(description, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
  }
}

async function main() {
  // 1. Test des en-têtes Helmet
  await runAsyncTest("Helmet injecte les en-têtes de sécurité requis et masque X-Powered-By", async () => {
    const app = express();
    app.use(
      helmet({
        crossOriginResourcePolicy: { policy: "cross-origin" },
        crossOriginEmbedderPolicy: false,
        frameguard: { action: "deny" },
        hidePoweredBy: true,
        xContentTypeOptions: true,
        contentSecurityPolicy: false,
        hsts: false,
      })
    );
    app.get("/test", (req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    const headers = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/test`, (res) => {
        resolve(res.headers);
      }).on("error", reject);
    });

    server.close();

    assert.strictEqual(headers["cross-origin-resource-policy"], "cross-origin");
    assert.strictEqual(headers["x-frame-options"], "DENY");
    assert.strictEqual(headers["x-content-type-options"], "nosniff");
    assert.strictEqual(headers["x-download-options"], "noopen");
    assert.strictEqual(headers["x-dns-prefetch-control"], "off");
    assert.strictEqual(headers["referrer-policy"], "no-referrer");
    assert.strictEqual(headers["origin-agent-cluster"], "?1");
    assert.strictEqual(headers["x-powered-by"], undefined);
  });

  // 2. Test HSTS en environnement de production
  await runAsyncTest("Helmet active HSTS strict en production (maxAge: 31536000)", async () => {
    const app = express();
    app.use(
      helmet({
        hsts: { maxAge: 31536000, includeSubDomains: true },
      })
    );
    app.get("/test", (req, res) => res.json({ ok: true }));

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    const headers = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/test`, (res) => {
        resolve(res.headers);
      }).on("error", reject);
    });

    server.close();

    assert.ok(headers["strict-transport-security"]);
    assert.ok(headers["strict-transport-security"].includes("max-age=31536000"));
  });

  // 3. Test de présence du flag --disable-javascript dans pdfReportService.js
  runSyncTest("pdfReportService.js intègre le flag Chromium --disable-javascript et borne la mémoire", () => {
    const servicePath = path.join(__dirname, "../services/pdfReportService.js");
    const content = fs.readFileSync(servicePath, "utf-8");
    assert.ok(
      content.includes('"--disable-javascript"') || content.includes("`--disable-javascript`"),
      "pdfReportService.js doit contenir l'argument Chromium '--disable-javascript'"
    );
    assert.ok(
      content.includes("Math.min(Math.max(128"),
      "pdfReportService.js doit borner maxMemoryMb entre 128 et 512 Mo"
    );
  });

  // 4. Test du plafond de concurrence singleton du worker pool
  runSyncTest("pdfWorkerPool singleton plafonne strictement la concurrence à 1", () => {
    assert.strictEqual(defaultPool.concurrency, 1, "La concurrence du pool par défaut doit être fixée à 1");
  });

  // 5. Test validation de magic bytes (uploadHelper)
  runSyncTest("uploadHelper.verifyFileSignature valide un PDF authentique", () => {
    const tmpPdf = path.join(__dirname, "temp_valid_test.pdf");
    try {
      const pdfHeader = Buffer.from("%PDF-1.4 test content");
      fs.writeFileSync(tmpPdf, pdfHeader);
      assert.doesNotThrow(() => verifyFileSignature(tmpPdf, "dossier.pdf"));
    } finally {
      if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf);
    }
  });

  runSyncTest("uploadHelper.verifyFileSignature rejette un faux PDF (script déguisé)", () => {
    const tmpFake = path.join(__dirname, "temp_fake_test.pdf");
    try {
      fs.writeFileSync(tmpFake, "<?php echo 'malicious'; ?>");
      assert.throws(
        () => verifyFileSignature(tmpFake, "exploit.pdf"),
        /Signature binaire du fichier invalide/
      );
    } finally {
      if (fs.existsSync(tmpFake)) fs.unlinkSync(tmpFake);
    }
  });

  runSyncTest("uploadHelper.verifyFileSignature rejette une incohérence extension / contenu réel", () => {
    const tmpPngAsPdf = path.join(__dirname, "temp_png_as_pdf.pdf");
    try {
      // PNG header in file named .pdf
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
      fs.writeFileSync(tmpPngAsPdf, pngHeader);
      assert.throws(
        () => verifyFileSignature(tmpPngAsPdf, "fake.pdf"),
        /Incohérence détectée entre l'extension/
      );
    } finally {
      if (fs.existsSync(tmpPngAsPdf)) fs.unlinkSync(tmpPngAsPdf);
    }
  });

  // 6. Test agent validator middleware
  runSyncTest("agentValidator valide un payload conforme", () => {
    const req = {
      body: {
        formData: {
          applicantType: "physique",
          secteurTravail: "SERVICES",
          region: "Casablanca-Settat",
        },
        lang: "fr",
        testId: 10,
        sessionId: "sess_abc123",
        userMessage: "Comment optimiser mon dossier ?",
      },
    };
    let calledNext = false;
    validateAgentPayload(req, {}, (err) => {
      assert.strictEqual(err, undefined);
      calledNext = true;
    });
    assert.strictEqual(calledNext, true);
  });

  runSyncTest("agentValidator rejette formData invalide ou manquant", () => {
    const req = { body: { formData: "not-an-object" } };
    let capturedErr = null;
    validateAgentPayload(req, {}, (err) => {
      capturedErr = err;
    });
    assert.ok(capturedErr);
    assert.strictEqual(capturedErr.name, "ValidationError");
  });

  runSyncTest("agentValidator rejette applicantType non reconnu", () => {
    const req = {
      body: {
        formData: {
          applicantType: "invalid_type",
        },
      },
    };
    let capturedErr = null;
    validateAgentPayload(req, {}, (err) => {
      capturedErr = err;
    });
    assert.ok(capturedErr);
    assert.strictEqual(capturedErr.name, "ValidationError");
  });

  runSyncTest("agentValidator rejette lang invalide", () => {
    const req = {
      body: {
        formData: { applicantType: "physique" },
        lang: "es", // Not in ['fr', 'ar']
      },
    };
    let capturedErr = null;
    validateAgentPayload(req, {}, (err) => {
      capturedErr = err;
    });
    assert.ok(capturedErr);
    assert.strictEqual(capturedErr.name, "ValidationError");
  });

  console.log("\n=======================================================");
  console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
  console.log("=======================================================\n");

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

main();
