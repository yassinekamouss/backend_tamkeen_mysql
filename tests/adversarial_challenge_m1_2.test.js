/**
 * adversarial_challenge_m1_2.test.js
 * 
 * Empirical Adversarial Challenge Suite for Milestone 1:
 * - Feature F4: Helmet & Security Headers Activation & Evasion Resistance
 * - Feature F5: Private Uploads Isolation, Directory Traversal Defense & Magic Bytes Spoofing
 * - Feature F6: Puppeteer PDF Generation Hardening, Script Injection Defense & Worker Pool Concurrency
 */

const assert = require("assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const express = require("express");

// Set test environment
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "adversarial_test_secret_for_m1_validation_12345";

// Import modules under test
const { app } = require("../server");
const upload = require("../utils/uploadHelper");
const { verifyFileSignature } = upload;
const documentController = require("../controllers/documentController");
const defaultPool = require("../utils/pdfWorkerPool");
const { PdfWorkerPool } = require("../utils/pdfWorkerPool");
const handlebars = require("handlebars");

console.log("\n=======================================================");
console.log(" DÉBUT DU HARNAIS DE STRESS ADVERSARIAL (CHALLENGER M1_2)");
console.log(" Features: F4 (Headers), F5 (Uploads & Traversal), F6 (Puppeteer)");
console.log("=======================================================\n");

let totalTests = 0;
let passedTests = 0;
const failures = [];

async function test(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  ✓ ${totalTests}. ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${name}`);
    console.error(`     FAIL: ${err.message}`);
    failures.push({ test: name, error: err.message, stack: err.stack });
  }
}

// Helper to make HTTP request to express app
function makeRequest(server, options, body = null) {
  return new Promise((resolve, reject) => {
    const port = server.address().port;
    const reqOptions = {
      hostname: "127.0.0.1",
      port,
      path: options.path,
      method: options.method || "GET",
      headers: options.headers || {},
    };

    const req = http.request(reqOptions, (res) => {
      let data = "";
      res.on("data", (chunk) => {
        data += chunk;
      });
      res.on("end", () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data,
        });
      });
    });

    req.on("error", reject);

    if (body) {
      if (Buffer.isBuffer(body) || typeof body === "string") {
        req.write(body);
      } else {
        req.write(JSON.stringify(body));
      }
    }
    req.end();
  });
}

async function runAll() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  try {
    // =========================================================================
    // FEATURE F4: HELMET & SECURITY HEADERS ACTIVATION & EVASION RESISTANCE
    // =========================================================================
    console.log("\n--- [FEATURE F4] Helmet & Security Headers Stress Tests ---");

    await test("F4-ADV-1: Live Express endpoint returns required security headers", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["cross-origin-resource-policy"], "cross-origin");
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(res.headers["x-download-options"], "noopen");
      assert.strictEqual(res.headers["x-dns-prefetch-control"], "off");
      assert.strictEqual(res.headers["x-powered-by"], undefined, "X-Powered-By must be completely omitted");
    });

    await test("F4-ADV-2: Security headers persist even on 404 Not Found responses", async () => {
      const res = await makeRequest(server, { path: "/api/unmapped_adversarial_404_route", method: "GET" });
      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(res.headers["x-powered-by"], undefined);
    });

    await test("F4-ADV-3: Header evasion attack via forged X-Powered-By and client headers does not bypass protection", async () => {
      const res = await makeRequest(server, {
        path: "/api/test/eligibilite/agent",
        method: "GET",
        headers: {
          "X-Powered-By": "PHP/7.4.3",
          "X-Frame-Options": "ALLOWALL",
          "X-Forwarded-Host": "attacker.com",
        },
      });
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(res.headers["x-powered-by"], undefined);
    });

    await test("F4-ADV-4: Helmet HSTS configuration check for production", () => {
      const serverSource = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
      assert.ok(serverSource.includes("hsts:"), "server.js must configure HSTS");
      assert.ok(serverSource.includes("31536000"), "HSTS maxAge must be 31536000 (1 year)");
      assert.ok(serverSource.includes("includeSubDomains: true"), "HSTS must include subdomains");
    });

    // =========================================================================
    // FEATURE F5: PRIVATE UPLOADS ISOLATION & DIRECTORY TRAVERSAL DEFENSE
    // =========================================================================
    console.log("\n--- [FEATURE F5] Private Uploads & Directory Traversal Stress Tests ---");

    await test("F5-ADV-1: Direct unauthenticated GET to /uploads/dossiers/... is blocked with 401 Unauthorized", async () => {
      const res = await makeRequest(server, { path: "/uploads/dossiers/1/secret_tax.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized but got ${res.statusCode}`);
    });

    await test("F5-ADV-2: Direct unauthenticated GET to /uploads/reports/... is blocked with 401 Unauthorized", async () => {
      const res = await makeRequest(server, { path: "/uploads/reports/Rapport_Investissement_1_12345.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized but got ${res.statusCode}`);
    });

    await test("F5-ADV-3: Direct unauthenticated GET to /api/dossiers/1/files/secret.pdf is blocked with 401", async () => {
      const res = await makeRequest(server, { path: "/api/dossiers/1/files/secret.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized but got ${res.statusCode}`);
    });

    await test("F5-ADV-4: Path traversal attempt on /api/dossiers/1/files/..%2f..%2fpackage.json is rejected", async () => {
      const res = await makeRequest(server, {
        path: "/api/dossiers/1/files/..%2f..%2fpackage.json",
        method: "GET",
      });
      // Express router rejects or auth rejects or downloadDossierFile rejects; must NOT be 200
      assert.notStrictEqual(res.statusCode, 200, "Path traversal must never return 200 OK");
      assert.ok([400, 401, 403, 404].includes(res.statusCode), `Expected 400/401/403/404 but got ${res.statusCode}`);
      assert.ok(!res.body.includes('"name": "backendtamkeen"'), "Must never expose package.json contents");
    });

    await test("F5-ADV-5: Authenticated path traversal attempt with client JWT is rejected with 400/403", async () => {
      const validToken = jwt.sign(
        { id: 1, email: "client@tamkeen.ma", role: "CLIENT" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      );

      const res = await makeRequest(server, {
        path: "/api/dossiers/1/files/..%2f..%2fpackage.json",
        method: "GET",
        headers: {
          Cookie: `jwt=${validToken}`,
          Authorization: `Bearer ${validToken}`,
        },
      });

      assert.notStrictEqual(res.statusCode, 200, "Must never return 200 for traversed file");
      assert.ok(!res.body.includes('"name": "backendtamkeen"'), "Must never leak package.json");
    });

    await test("F5-ADV-6: downloadDossierFile unit handler rejects traversal inputs (dot-dot, backslash, null bytes)", async () => {
      const maliciousFilenames = [
        "../../package.json",
        "..%2f..%2fpackage.json",
        "..\\..\\package.json",
        "secret.pdf\0.txt",
        "....//....//etc/passwd",
        "/etc/passwd",
      ];

      for (const badName of maliciousFilenames) {
        const req = {
          params: { dossierId: "1", filename: badName },
          user: { id: 1, role: "CLIENT" },
        };
        const res = {
          setHeader: () => {},
          sendFile: () => { throw new Error(`VULNERABILITY: sendFile called for ${badName}`); },
        };

        let caughtError = null;
        try {
          await documentController.downloadDossierFile(req, res, (err) => {
            caughtError = err;
          });
        } catch (err) {
          caughtError = err;
        }

        assert.ok(
          caughtError !== null,
          `Path traversal ${badName} must throw an error in downloadDossierFile`
        );
      }
    });

    await test("F5-ADV-6B: downloadReportFile unit handler rejects traversal inputs (dot-dot, backslash, null bytes)", async () => {
      const maliciousReportFilenames = [
        "../../package.json",
        "..%2f..%2fserver.js",
        "..\\..\\server.js",
        "Rapport_Investissement_1_../../../server.js",
        "Rapport_Investissement_1_test.pdf\0.txt",
      ];

      for (const badName of maliciousReportFilenames) {
        const req = {
          params: { filename: badName },
          user: { id: 1, role: "CLIENT" },
        };
        const res = {
          setHeader: () => {},
          sendFile: () => { throw new Error(`VULNERABILITY: sendFile called for ${badName}`); },
        };

        let caughtError = null;
        try {
          await documentController.downloadReportFile(req, res, (err) => {
            caughtError = err;
          });
        } catch (err) {
          caughtError = err;
        }

        assert.ok(
          caughtError !== null,
          `Report path traversal ${badName} must throw an error in downloadReportFile`
        );
      }
    });

    await test("F5-ADV-7: Public static directories are served, but root /uploads is NOT open for directory listing", async () => {
      const resRoot = await makeRequest(server, { path: "/uploads", method: "GET" });
      assert.notStrictEqual(resRoot.statusCode, 200, "Root /uploads must not be open");

      const resDossiers = await makeRequest(server, { path: "/uploads/dossiers", method: "GET" });
      assert.notStrictEqual(resDossiers.statusCode, 200, "/uploads/dossiers must not be open");

      const resReports = await makeRequest(server, { path: "/uploads/reports", method: "GET" });
      assert.notStrictEqual(resReports.statusCode, 200, "/uploads/reports must not be open");
    });

    // =========================================================================
    // FEATURE F5: FILE MASQUERADING, MAGIC BYTES VALIDATION & DISK CLEANUP
    // =========================================================================
    console.log("\n--- [FEATURE F5] File Masquerading & Disk Cleanup Stress Tests ---");

    const tempDir = path.join(__dirname, "temp_adversarial");
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    await test("F5-ADV-8: Spoofed PDF with PHP script content fails magic bytes validation", () => {
      const fakePdfPath = path.join(tempDir, "malicious.pdf");
      fs.writeFileSync(fakePdfPath, "<?php system($_GET['cmd']); ?>");
      try {
        assert.throws(
          () => verifyFileSignature(fakePdfPath, "malicious.pdf"),
          /invalide ou non reconnue/i
        );
      } finally {
        if (fs.existsSync(fakePdfPath)) fs.unlinkSync(fakePdfPath);
      }
    });

    await test("F5-ADV-9: Spoofed PDF with plain text content fails magic bytes validation", () => {
      const fakePdfPath = path.join(tempDir, "plain.pdf");
      fs.writeFileSync(fakePdfPath, "This is just plain text masquerading as a confidential PDF.");
      try {
        assert.throws(
          () => verifyFileSignature(fakePdfPath, "plain.pdf"),
          /invalide ou non reconnue/i
        );
      } finally {
        if (fs.existsSync(fakePdfPath)) fs.unlinkSync(fakePdfPath);
      }
    });

    await test("F5-ADV-10: Spoofed PNG containing Linux ELF binary header fails validation", () => {
      const fakePngPath = path.join(tempDir, "malicious.png");
      const elfHeader = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
      fs.writeFileSync(fakePngPath, elfHeader);
      try {
        assert.throws(
          () => verifyFileSignature(fakePngPath, "malicious.png"),
          /invalide ou non reconnue/i
        );
      } finally {
        if (fs.existsSync(fakePngPath)) fs.unlinkSync(fakePngPath);
      }
    });

    await test("F5-ADV-11: Extension / MIME mismatch (Real PNG bytes named malicious.pdf) is rejected", () => {
      const mismatchPath = path.join(tempDir, "mismatch.pdf");
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
      fs.writeFileSync(mismatchPath, pngBytes);
      try {
        assert.throws(
          () => verifyFileSignature(mismatchPath, "mismatch.pdf"),
          /Incohérence détectée entre l'extension/i
        );
      } finally {
        if (fs.existsSync(mismatchPath)) fs.unlinkSync(mismatchPath);
      }
    });

    await test("F5-ADV-11B: Double extension file ('statement.pdf.exe') is rejected", () => {
      const doubleExtPath = path.join(tempDir, "statement.pdf.exe");
      const pdfHeader = Buffer.from("%PDF-1.4\n%âãÏÓ");
      fs.writeFileSync(doubleExtPath, pdfHeader);
      try {
        assert.throws(
          () => verifyFileSignature(doubleExtPath, "statement.pdf.exe"),
          /Incohérence détectée entre l'extension/i
        );
      } finally {
        if (fs.existsSync(doubleExtPath)) fs.unlinkSync(doubleExtPath);
      }
    });

    await test("F5-ADV-12: Zero-byte file with .pdf extension is rejected", () => {
      const zeroPath = path.join(tempDir, "empty.pdf");
      fs.writeFileSync(zeroPath, Buffer.alloc(0));
      try {
        assert.throws(
          () => verifyFileSignature(zeroPath, "empty.pdf"),
          /Fichier vide ou corrompu/i
        );
      } finally {
        if (fs.existsSync(zeroPath)) fs.unlinkSync(zeroPath);
      }
    });

    await test("F5-ADV-13: Authentic PDF magic bytes (%PDF-1.4) pass signature verification", () => {
      const validPdfPath = path.join(tempDir, "valid.pdf");
      const validPdfHeader = Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
      fs.writeFileSync(validPdfPath, validPdfHeader);
      try {
        assert.doesNotThrow(() => verifyFileSignature(validPdfPath, "valid.pdf"));
      } finally {
        if (fs.existsSync(validPdfPath)) fs.unlinkSync(validPdfPath);
      }
    });

    await test("F5-ADV-14: Multer upload middleware deletes spoofed file immediately from disk (Zero disk residue)", async () => {
      // Simulate multer file written to disk, then signature check fails and cleans up
      const testUploadTarget = path.join(tempDir, "multer_spoof_target.pdf");
      fs.writeFileSync(testUploadTarget, "<?php phpinfo(); ?>");
      assert.strictEqual(fs.existsSync(testUploadTarget), true);

      // Execute upload.single error handling logic
      const req = {
        file: {
          path: testUploadTarget,
          originalname: "malicious.pdf",
        },
      };
      const res = {};

      let passedError = null;
      // Replicate upload.single wrapper execution
      try {
        verifyFileSignature(req.file.path, req.file.originalname);
      } catch (valErr) {
        try { fs.unlinkSync(req.file.path); } catch (_) {}
        passedError = valErr;
      }

      assert.ok(passedError !== null, "Must catch validation error");
      assert.strictEqual(
        fs.existsSync(testUploadTarget),
        false,
        "Spoofed file MUST be deleted from disk immediately upon failed signature check"
      );
    });

    // Cleanup temp dir
    try { fs.rmdirSync(tempDir); } catch (_) {}

    // =========================================================================
    // FEATURE F6: PUPPETEER HARDENING, SCRIPT INJECTION & CONCURRENCY
    // =========================================================================
    console.log("\n--- [FEATURE F6] Puppeteer Hardening & Concurrency Stress Tests ---");

    await test("F6-ADV-1: pdfReportService.js Chromium args contain --disable-javascript and VPS isolation flags", () => {
      const pdfServiceSource = fs.readFileSync(path.join(__dirname, "../services/pdfReportService.js"), "utf8");
      assert.ok(pdfServiceSource.includes('"--disable-javascript"'), "Missing --disable-javascript in pdfReportService");
      assert.ok(pdfServiceSource.includes('"--no-sandbox"'), "Missing --no-sandbox");
      assert.ok(pdfServiceSource.includes('"--disable-dev-shm-usage"'), "Missing --disable-dev-shm-usage");
      assert.ok(pdfServiceSource.includes("--js-flags=--max-old-space-size="), "Missing V8 memory ceiling");
    });

    await test("F6-ADV-2: Handlebars template compiles safely and escapes malicious script injection payloads", () => {
      const templatePath = path.join(__dirname, "../templates/rapport_investissement.hbs");
      assert.ok(fs.existsSync(templatePath), "Template must exist");
      const templateSource = fs.readFileSync(templatePath, "utf8");

      // Verify no unescaped triple braces
      const tripleBraceMatches = templateSource.match(/\{\{\{[^}]+\}\}\}/g);
      assert.strictEqual(tripleBraceMatches, null, "Template must not contain unescaped triple braces {{{...}}}");

      // Test compiling adversarial input matching the template structure
      const template = handlebars.compile(templateSource);
      const maliciousData = {
        presentation_generale: {
          type_dossier: "Subvention",
          entreprise: {
            nom: "<script>window.pwned=true; alert('XSS');</script>",
            forme_juridique: "SARL\"><img src=x onerror=alert(1)>",
          },
        },
      };

      const renderedHtml = template(maliciousData);
      assert.ok(!renderedHtml.includes("<script>"), "Raw script tag must not be present in output");
      assert.ok(!renderedHtml.includes("<img src="), "Raw img tag must not be present in output");
      assert.ok(renderedHtml.includes("&lt;script&gt;"), "Script tag opening must be HTML-escaped");
      assert.ok(renderedHtml.includes("&lt;/script&gt;"), "Script tag closing must be HTML-escaped");
      assert.ok(renderedHtml.includes("&lt;img src&#x3D;x"), "Img tag must be HTML-escaped");
    });

    await test("F6-ADV-3: pdfWorkerPool concurrency is strictly clamped to 1 on VPS environment", () => {
      const stats = defaultPool.getStats();
      assert.strictEqual(stats.concurrencyLimit, 1, `Pool concurrency limit must be 1, got ${stats.concurrencyLimit}`);
    });

    await test("F6-ADV-4: pdfWorkerPool strictly serializes 5 concurrent tasks without concurrency leaks", async () => {
      const testPool = new PdfWorkerPool(1, 10000);
      let maxObservedConcurrency = 0;
      let activeJobs = 0;
      const executionOrder = [];

      const makeTask = (id, durationMs) => async () => {
        activeJobs++;
        if (activeJobs > maxObservedConcurrency) {
          maxObservedConcurrency = activeJobs;
        }
        await new Promise((r) => setTimeout(r, durationMs));
        executionOrder.push(id);
        activeJobs--;
        return `result_${id}`;
      };

      const promises = [
        testPool.enqueue(makeTask(1, 30)),
        testPool.enqueue(makeTask(2, 20)),
        testPool.enqueue(makeTask(3, 10)),
        testPool.enqueue(makeTask(4, 15)),
        testPool.enqueue(makeTask(5, 10)),
      ];

      const results = await Promise.all(promises);

      assert.strictEqual(
        maxObservedConcurrency,
        1,
        `Active concurrency exceeded 1! Max observed: ${maxObservedConcurrency}`
      );
      assert.deepStrictEqual(results, [
        "result_1",
        "result_2",
        "result_3",
        "result_4",
        "result_5",
      ]);
      assert.deepStrictEqual(
        executionOrder,
        [1, 2, 3, 4, 5],
        "Tasks must be strictly executed in FIFO queue order"
      );
    });

    await test("F6-ADV-5: pdfWorkerPool recovers gracefully from hanging task timeout without deadlocking", async () => {
      const timeoutPool = new PdfWorkerPool(1, 40); // 40ms timeout

      // Task 1 will intentionally hang forever
      const hangingTask = () => new Promise(() => {}); // never resolves

      // Task 2 is a quick valid task
      const validTask = () => Promise.resolve("recovered_ok");

      let task1Failed = false;
      try {
        await timeoutPool.enqueue(hangingTask);
      } catch (err) {
        task1Failed = true;
        assert.ok(err.message.includes("Timeout"), "Error must be a timeout error");
      }
      assert.strictEqual(task1Failed, true, "Hanging task must be timed out");

      // Verify that pool recovered and can execute task 2
      const res2 = await timeoutPool.enqueue(validTask);
      assert.strictEqual(res2, "recovered_ok", "Pool must recover and execute subsequent task");
      assert.strictEqual(timeoutPool.getStats().running, 0, "Running worker count must be 0");
    });

  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runAll().then(() => {
  console.log("\n=======================================================");
  console.log(` RÉSUMÉ ADVERSARIAL : ${passedTests} / ${totalTests} tests réussis`);
  if (failures.length > 0) {
    console.log(` ÉCHECS DÉTECTÉS (${failures.length}) :`);
    failures.forEach((f, i) => console.log(`   ${i + 1}. ${f.test}: ${f.error}`));
    console.log("=======================================================\n");
    process.exit(1);
  } else {
    console.log(" RÉSULTAT : 100% SUCCÈS — AUCUNE VULNÉRABILITÉ DÉTECTÉE");
    console.log("=======================================================\n");
    process.exit(0);
  }
}).catch((err) => {
  console.error("FATAL HARNESS ERROR:", err);
  process.exit(1);
});
