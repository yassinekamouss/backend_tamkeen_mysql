/**
 * challenger_m1_r2_2_empirical.test.js
 *
 * Empirical Adversarial Challenge Suite (Milestone 1 Iteration 2 - Instance 2)
 * Targets:
 * - Feature F4: Helmet & Security Headers Activation & Evasion Resistance
 * - Feature F5: Private Uploads Isolation, Directory Traversal & Magic Bytes Spoofing
 * - Feature F6: Puppeteer PDF Hardening, Blink Script Suppression & Worker Pool Concurrency
 */

const assert = require("assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const express = require("express");
const FormData = require("form-data");
const puppeteer = require("puppeteer");

// Set environment for test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "empirical_adversarial_challenge_jwt_secret_m1_r2_instance2";

// Import modules under test
const { app } = require("../server");
const upload = require("../utils/uploadHelper");
const { verifyFileSignature } = upload;
const documentController = require("../controllers/documentController");
const defaultPool = require("../utils/pdfWorkerPool");
const { PdfWorkerPool } = require("../utils/pdfWorkerPool");
const handlebars = require("handlebars");

console.log("\n=======================================================");
console.log(" DÉBUT DU HARNAIS ADVERSARIAL — CHALLENGER M1 R2 (INSTANCE 2)");
console.log(" Features ciblées : F4 (Helmet), F5 (Uploads), F6 (Puppeteer)");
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

// Helper for multipart form upload to an Express router
function uploadFileStream(server, uploadPath, fieldName, filename, fileBuffer, contentType, extraFields = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(extraFields)) {
      form.append(k, String(v));
    }
    form.append(fieldName, fileBuffer, {
      filename,
      contentType,
    });

    const port = server.address().port;
    const reqOptions = {
      hostname: "127.0.0.1",
      port,
      path: uploadPath,
      method: "POST",
      headers: form.getHeaders(),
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
    form.pipe(req);
  });
}

async function runAdversarialSuite() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  // Dedicated test directory for uploads
  const testUploadDir = path.join(__dirname, "temp_challenger_m1_r2");
  if (!fs.existsSync(testUploadDir)) fs.mkdirSync(testUploadDir, { recursive: true });

  try {
    // =========================================================================
    // 1. FEATURE F6: PUPPETEER HARDENING, SCRIPT SUPPRESSION & WORKER POOL
    // =========================================================================
    console.log("\n--- [FEATURE F6] Puppeteer Hardening & Blink Script Suppression Tests ---");

    await test("F6-1: pdfReportService.js source passes both --disable-javascript and --blink-settings=scriptEnabled=false", () => {
      const pdfServiceSource = fs.readFileSync(path.join(__dirname, "../services/pdfReportService.js"), "utf8");
      assert.ok(
        pdfServiceSource.includes('"--disable-javascript"'),
        "Missing '--disable-javascript' switch in pdfReportService.js"
      );
      assert.ok(
        pdfServiceSource.includes('"--blink-settings=scriptEnabled=false"'),
        "Missing '--blink-settings=scriptEnabled=false' switch in pdfReportService.js"
      );
    });

    await test("F6-2: pdfReportService.js includes container isolation flags and V8 memory ceiling", () => {
      const pdfServiceSource = fs.readFileSync(path.join(__dirname, "../services/pdfReportService.js"), "utf8");
      assert.ok(pdfServiceSource.includes('"--no-sandbox"'), "Missing '--no-sandbox'");
      assert.ok(pdfServiceSource.includes('"--disable-setuid-sandbox"'), "Missing '--disable-setuid-sandbox'");
      assert.ok(pdfServiceSource.includes('"--disable-dev-shm-usage"'), "Missing '--disable-dev-shm-usage'");
      assert.ok(pdfServiceSource.includes('"--disable-gpu"'), "Missing '--disable-gpu'");
      assert.ok(pdfServiceSource.includes('"--no-zygote"'), "Missing '--no-zygote'");
      assert.ok(pdfServiceSource.includes("--js-flags=--max-old-space-size="), "Missing V8 memory ceiling flag");
    });

    await test("F6-3: Live Chromium execution proof: Blink script suppression neutralizes <script> execution", async () => {
      const browser = await puppeteer.launch({
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--no-zygote",
          "--disable-javascript",
          "--blink-settings=scriptEnabled=false",
        ],
      });

      try {
        const page = await browser.newPage();
        const maliciousHtml = `
          <!DOCTYPE html>
          <html>
            <head>
              <title>Safe Title</title>
              <script>
                window.pwned = true;
                document.title = "PWNED";
              </script>
            </head>
            <body>
              <h1>Adversarial Test</h1>
            </body>
          </html>
        `;
        await page.setContent(maliciousHtml);
        const title = await page.title();
        const pwnedValue = await page.evaluate(() => window.pwned).catch(() => undefined);

        assert.strictEqual(
          title,
          "Safe Title",
          `Page title was modified by script! Expected 'Safe Title' but got '${title}'`
        );
        assert.strictEqual(
          pwnedValue,
          undefined,
          `Script executed inside Chromium! Expected window.pwned to be undefined, got: ${pwnedValue}`
        );
      } finally {
        await browser.close();
      }
    });

    await test("F6-4: Live Chromium execution proof: Inline DOM event handlers (onload, onerror) are neutralized", async () => {
      const browser = await puppeteer.launch({
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--no-zygote",
          "--disable-javascript",
          "--blink-settings=scriptEnabled=false",
        ],
      });

      try {
        const page = await browser.newPage();
        const maliciousHtml = `
          <!DOCTYPE html>
          <body onload="window.body_onload=true">
            <img src="nonexistent.png" onerror="window.img_onerror=true" />
          </body>
        `;
        await page.setContent(maliciousHtml);
        const bodyOnload = await page.evaluate(() => window.body_onload).catch(() => undefined);
        const imgOnerror = await page.evaluate(() => window.img_onerror).catch(() => undefined);

        assert.strictEqual(bodyOnload, undefined, "onload event handler executed in Chromium!");
        assert.strictEqual(imgOnerror, undefined, "onerror event handler executed in Chromium!");
      } finally {
        await browser.close();
      }
    });

    await test("F6-5: pdfWorkerPool concurrency is strictly clamped to 1 on VPS environment", () => {
      const stats = defaultPool.getStats();
      assert.strictEqual(stats.concurrencyLimit, 1, `Pool concurrency limit must be 1, got ${stats.concurrencyLimit}`);
      assert.strictEqual(stats.running, 0, "No active workers should be running in idle state");
    });

    await test("F6-6: pdfWorkerPool serializes burst concurrent tasks and handles timeout without deadlocking", async () => {
      const testPool = new PdfWorkerPool(1, 60); // 60ms timeout
      let activeWorkers = 0;
      let maxObservedConcurrency = 0;
      const order = [];

      // Task 1: hangs longer than timeout
      const hangTask = () => new Promise(() => {}); // never resolves
      // Task 2: valid fast task
      const fastTask = async () => {
        activeWorkers++;
        if (activeWorkers > maxObservedConcurrency) maxObservedConcurrency = activeWorkers;
        await new Promise((r) => setTimeout(r, 10));
        order.push(2);
        activeWorkers--;
        return "fast_result";
      };

      let task1Failed = false;
      try {
        await testPool.enqueue(hangTask);
      } catch (err) {
        task1Failed = true;
        assert.ok(err.message.includes("Timeout"), "Expected timeout error for hanging task");
      }
      assert.strictEqual(task1Failed, true, "Hanging task must trigger timeout");

      // Pool must recover immediately and allow fastTask to execute
      const res2 = await testPool.enqueue(fastTask);
      assert.strictEqual(res2, "fast_result", "Pool must process subsequent task after timeout");
      assert.strictEqual(maxObservedConcurrency, 1, "Concurrency must never exceed 1");
      assert.strictEqual(testPool.getStats().running, 0, "Running worker count must return to 0");
    });

    // =========================================================================
    // 2. FEATURE F5: PRIVATE UPLOADS ISOLATION, DIRECTORY TRAVERSAL & SIGNATURES
    // =========================================================================
    console.log("\n--- [FEATURE F5] Private Uploads & Magic Bytes Stress Tests ---");

    await test("F5-1: Direct unauthenticated GET /uploads/dossiers/1/secret.pdf returns 401 Unauthorized", async () => {
      const res = await makeRequest(server, { path: "/uploads/dossiers/1/secret.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized, got ${res.statusCode}`);
    });

    await test("F5-2: Direct unauthenticated GET /uploads/reports/Rapport_Investissement_1_test.pdf returns 401", async () => {
      const res = await makeRequest(server, { path: "/uploads/reports/Rapport_Investissement_1_test.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized, got ${res.statusCode}`);
    });

    await test("F5-3: Direct unauthenticated GET /api/dossiers/1/files/secret.pdf returns 401", async () => {
      const res = await makeRequest(server, { path: "/api/dossiers/1/files/secret.pdf", method: "GET" });
      assert.strictEqual(res.statusCode, 401, `Expected 401 Unauthorized, got ${res.statusCode}`);
    });

    await test("F5-4: Directory listing attacks on /uploads, /uploads/dossiers, /uploads/reports never return 200", async () => {
      const paths = ["/uploads", "/uploads/", "/uploads/dossiers", "/uploads/dossiers/", "/uploads/reports", "/uploads/reports/"];
      for (const p of paths) {
        const res = await makeRequest(server, { path: p, method: "GET" });
        assert.notStrictEqual(res.statusCode, 200, `Directory listing on ${p} must not return 200 OK`);
      }
    });

    await test("F5-5: Case-manipulation and double-slash evasion attempts on /uploads/dossiers are blocked", async () => {
      const evasionPaths = [
        "/UPLOADS/dossiers/1/secret.pdf",
        "/uploads/Dossiers/1/secret.pdf",
        "/uploads//dossiers/1/secret.pdf",
        "/uploads/./dossiers/1/secret.pdf",
      ];
      for (const p of evasionPaths) {
        const res = await makeRequest(server, { path: p, method: "GET" });
        assert.notStrictEqual(res.statusCode, 200, `Evasion path ${p} must not bypass protection with 200 OK`);
      }
    });

    await test("F5-6: Path traversal attempt on /uploads/dossiers/1/..%2f..%2fpackage.json is rejected", async () => {
      const res = await makeRequest(server, {
        path: "/uploads/dossiers/1/..%2f..%2fpackage.json",
        method: "GET",
      });
      assert.notStrictEqual(res.statusCode, 200, "Path traversal must never return 200 OK");
      assert.ok(!res.body.includes('"name": "backendtamkeen"'), "Must never expose package.json contents");
    });

    await test("F5-7: downloadDossierFile unit handler rejects traversal payloads (.. , \\ , \\0 , /etc/passwd)", async () => {
      const traversalInputs = [
        "../../package.json",
        "..\\..\\package.json",
        "secret.pdf\0.txt",
        "....//....//etc/passwd",
        "/etc/shadow",
      ];

      for (const badName of traversalInputs) {
        const req = {
          params: { dossierId: "1", filename: badName },
          user: { id: 1, role: "CLIENT" },
        };
        const res = {
          setHeader: () => {},
          sendFile: () => { throw new Error(`CRITICAL: sendFile executed for ${badName}`); },
        };

        let caught = null;
        try {
          await documentController.downloadDossierFile(req, res, (err) => { caught = err; });
        } catch (err) {
          caught = err;
        }

        assert.ok(caught !== null, `downloadDossierFile must throw an error for ${badName}`);
      }
    });

    await test("F5-8: downloadReportFile unit handler rejects traversal payloads", async () => {
      const traversalInputs = [
        "../../server.js",
        "..\\..\\server.js",
        "Rapport_Investissement_1_../../../server.js",
        "Rapport_Investissement_1_test.pdf\0.sh",
      ];

      for (const badName of traversalInputs) {
        const req = {
          params: { filename: badName },
          user: { id: 1, role: "CLIENT" },
        };
        const res = {
          setHeader: () => {},
          sendFile: () => { throw new Error(`CRITICAL: sendFile executed for ${badName}`); },
        };

        let caught = null;
        try {
          await documentController.downloadReportFile(req, res, (err) => { caught = err; });
        } catch (err) {
          caught = err;
        }

        assert.ok(caught !== null, `downloadReportFile must throw an error for ${badName}`);
      }
    });

    // Mount dedicated upload test router on express app for live HTTP upload tests
    const uploadTestApp = express();
    uploadTestApp.use(express.json());

    // Single upload test endpoint
    uploadTestApp.post(
      "/test-upload-single",
      upload.single("file"),
      (req, res) => {
        res.json({
          success: true,
          filename: req.file.filename,
          path: req.file.path,
        });
      }
    );

    // Multi-file batch upload test endpoint
    uploadTestApp.post(
      "/test-upload-fields",
      upload.fields([
        { name: "doc1", maxCount: 1 },
        { name: "doc2", maxCount: 1 },
      ]),
      (req, res) => {
        res.json({
          success: true,
          files: req.files,
        });
      }
    );

    // Error handler
    uploadTestApp.use((err, req, res, next) => {
      res.status(err.statusCode || 400).json({ error: err.message });
    });

    const uploadServer = http.createServer(uploadTestApp);
    await new Promise((resolve) => uploadServer.listen(0, "127.0.0.1", resolve));

    try {
      await test("F5-9: Live HTTP multipart upload of text disguised as PDF fails and leaves ZERO disk residue", async () => {
        const fakePdfContent = Buffer.from("Plain text content pretending to be a financial statement.");
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "statement.pdf",
          fakePdfContent,
          "application/pdf",
          { dossier_id: 101 }
        );

        assert.strictEqual(res.statusCode, 400, `Expected HTTP 400, got ${res.statusCode}`);
        assert.ok(
          res.body.includes("Signature binaire du fichier invalide ou non reconnue") ||
          res.body.includes("Incohérence"),
          `Expected signature error, got body: ${res.body}`
        );

        // Verify dossier directory contains 0 orphaned files
        const dossierDir = path.join(__dirname, "../uploads/dossiers/101");
        if (fs.existsSync(dossierDir)) {
          const files = fs.readdirSync(dossierDir);
          assert.strictEqual(files.length, 0, `Spoofed file was NOT unlinked from disk: ${files.join(", ")}`);
        }
      });

      await test("F5-10: Live HTTP multipart upload of PHP script disguised as PDF fails and deletes file", async () => {
        const phpPayload = Buffer.from("<?php system($_GET['c']); ?>");
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "malicious.pdf",
          phpPayload,
          "application/pdf",
          { dossier_id: 102 }
        );

        assert.strictEqual(res.statusCode, 400);
        const dossierDir = path.join(__dirname, "../uploads/dossiers/102");
        if (fs.existsSync(dossierDir)) {
          const files = fs.readdirSync(dossierDir);
          assert.strictEqual(files.length, 0, `PHP payload was NOT unlinked: ${files.join(", ")}`);
        }
      });

      await test("F5-11: Live HTTP multipart upload of Linux ELF binary disguised as PNG fails and deletes file", async () => {
        const elfBinary = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00]);
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "avatar.png",
          elfBinary,
          "image/png",
          { dossier_id: 103 }
        );

        assert.strictEqual(res.statusCode, 400);
        const dossierDir = path.join(__dirname, "../uploads/dossiers/103");
        if (fs.existsSync(dossierDir)) {
          const files = fs.readdirSync(dossierDir);
          assert.strictEqual(files.length, 0, `ELF binary was NOT unlinked: ${files.join(", ")}`);
        }
      });

      await test("F5-12: Live HTTP multipart upload with extension/content mismatch (Real PNG bytes named .pdf) is rejected", async () => {
        const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "mismatch.pdf",
          pngBytes,
          "application/pdf",
          { dossier_id: 104 }
        );

        assert.strictEqual(res.statusCode, 400);
        assert.ok(
          res.body.includes("Incohérence détectée entre l'extension"),
          `Expected mismatch error, got: ${res.body}`
        );
        const dossierDir = path.join(__dirname, "../uploads/dossiers/104");
        if (fs.existsSync(dossierDir)) {
          const files = fs.readdirSync(dossierDir);
          assert.strictEqual(files.length, 0, `Mismatched file was NOT unlinked: ${files.join(", ")}`);
        }
      });

      await test("F5-13: Live HTTP multipart upload with zero-byte file is rejected and unlinked", async () => {
        const zeroBytes = Buffer.alloc(0);
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "empty.pdf",
          zeroBytes,
          "application/pdf",
          { dossier_id: 105 }
        );

        assert.strictEqual(res.statusCode, 400);
        assert.ok(res.body.includes("Fichier vide ou corrompu"), `Expected empty file error, got: ${res.body}`);
      });

      await test("F5-14: Live HTTP multipart upload with authentic PDF magic bytes (%PDF-1.4) succeeds with randomized filename", async () => {
        const authenticPdf = Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
        const res = await uploadFileStream(
          uploadServer,
          "/test-upload-single",
          "file",
          "valid_statement.pdf",
          authenticPdf,
          "application/pdf",
          { dossier_id: 106 }
        );

        assert.strictEqual(res.statusCode, 200, `Expected HTTP 200, got ${res.statusCode}: ${res.body}`);
        const parsed = JSON.parse(res.body);
        assert.strictEqual(parsed.success, true);
        assert.notStrictEqual(parsed.filename, "valid_statement.pdf", "Filename must be randomized!");
        assert.ok(parsed.filename.endsWith(".pdf"), "Safe extension must be preserved");
        assert.ok(fs.existsSync(parsed.path), "Saved file must exist on disk");

        // Clean up created test file
        try { fs.unlinkSync(parsed.path); } catch (_) {}
      });

      await test("F5-15: Multi-file batch upload (upload.fields): 1 bad file causes immediate wipe of ALL files in batch", async () => {
        const validPdf = Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
        const fakePdf = Buffer.from("Corrupted bad data");

        // Send multipart form with doc1 (valid) and doc2 (corrupted)
        const form = new FormData();
        form.append("dossier_id", "107");
        form.append("doc1", validPdf, { filename: "doc1.pdf", contentType: "application/pdf" });
        form.append("doc2", fakePdf, { filename: "doc2.pdf", contentType: "application/pdf" });

        const reqOptions = {
          hostname: "127.0.0.1",
          port: uploadServer.address().port,
          path: "/test-upload-fields",
          method: "POST",
          headers: form.getHeaders(),
        };

        const res = await new Promise((resolve, reject) => {
          const req = http.request(reqOptions, (r) => {
            let data = "";
            r.on("data", (chunk) => { data += chunk; });
            r.on("end", () => resolve({ statusCode: r.statusCode, body: data }));
          });
          req.on("error", reject);
          form.pipe(req);
        });

        assert.strictEqual(res.statusCode, 400);

        // Verify that NEITHER doc1 nor doc2 was left orphaned on disk
        const dossierDir = path.join(__dirname, "../uploads/dossiers/107");
        if (fs.existsSync(dossierDir)) {
          const files = fs.readdirSync(dossierDir);
          assert.strictEqual(
            files.length,
            0,
            `Atomic batch cleanup failed! Leftover files in folder: ${files.join(", ")}`
          );
        }
      });
    } finally {
      await new Promise((resolve) => uploadServer.close(resolve));
      // Clean up dossier test folders
      for (let id = 101; id <= 107; id++) {
        const dir = path.join(__dirname, `../uploads/dossiers/${id}`);
        try { fs.rmdirSync(dir); } catch (_) {}
      }
    }

    // =========================================================================
    // 3. FEATURE F4: HELMET & SECURITY HEADERS ACTIVATION & EVASION RESISTANCE
    // =========================================================================
    console.log("\n--- [FEATURE F4] Helmet & Security Headers Stress Tests ---");

    await test("F4-1: Helmet injects cross-origin-resource-policy: cross-origin on live endpoints", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["cross-origin-resource-policy"], "cross-origin");
    });

    await test("F4-2: Helmet injects x-frame-options: DENY on live endpoints", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
    });

    await test("F4-3: Helmet injects x-content-type-options: nosniff", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
    });

    await test("F4-4: Helmet injects x-download-options: noopen", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["x-download-options"], "noopen");
    });

    await test("F4-5: Helmet injects x-dns-prefetch-control: off", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["x-dns-prefetch-control"], "off");
    });

    await test("F4-6: Express x-powered-by header is completely suppressed (information disclosure defense)", async () => {
      const res = await makeRequest(server, { path: "/api/test/eligibilite/agent", method: "GET" });
      assert.strictEqual(res.headers["x-powered-by"], undefined, "X-Powered-By must NOT be present in response headers");
    });

    await test("F4-7: Security headers persist on 404 Not Found error responses", async () => {
      const res = await makeRequest(server, { path: "/api/nonexistent_route_404", method: "GET" });
      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(res.headers["cross-origin-resource-policy"], "cross-origin");
      assert.strictEqual(res.headers["x-powered-by"], undefined);
    });

    await test("F4-8: Client header forging attacks (X-Powered-By, X-Frame-Options: ALLOWALL) cannot override server headers", async () => {
      const res = await makeRequest(server, {
        path: "/api/test/eligibilite/agent",
        method: "GET",
        headers: {
          "X-Powered-By": "PHP/7.4.3",
          "X-Frame-Options": "ALLOWALL",
        },
      });
      assert.strictEqual(res.headers["x-frame-options"], "DENY");
      assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
      assert.strictEqual(res.headers["x-powered-by"], undefined);
    });

    await test("F4-9: CORS allows authorized frontend origin (credentials: true) and denies unauthorized origin", async () => {
      // 1. Authorized origin from environment
      const configuredOrigin = (process.env.FRONTEND_ORIGIN || "https://www.masubvention.ma").split(",")[0].trim();
      const authOriginRes = await makeRequest(server, {
        path: "/api/test/eligibilite/agent",
        method: "GET",
        headers: {
          Origin: configuredOrigin,
        },
      });
      assert.strictEqual(
        authOriginRes.headers["access-control-allow-origin"],
        configuredOrigin,
        "Authorized origin must receive Access-Control-Allow-Origin header"
      );
      assert.strictEqual(
        authOriginRes.headers["access-control-allow-credentials"],
        "true",
        "CORS must allow credentials"
      );

      // 2. Unauthorized attacker origin
      const badOriginRes = await makeRequest(server, {
        path: "/api/test/eligibilite/agent",
        method: "GET",
        headers: {
          Origin: "https://attacker.evil.com",
        },
      });
      assert.notStrictEqual(
        badOriginRes.headers["access-control-allow-origin"],
        "https://attacker.evil.com",
        "Attacker origin must NEVER receive Access-Control-Allow-Origin header"
      );
    });

    await test("F4-10: Production HSTS configuration assertion in server.js (31536000s, includeSubDomains)", () => {
      const serverSource = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
      assert.ok(serverSource.includes("hsts:"), "server.js must configure HSTS");
      assert.ok(serverSource.includes("31536000"), "HSTS maxAge must be 31536000 (1 year)");
      assert.ok(serverSource.includes("includeSubDomains: true"), "HSTS must include subdomains");
    });

  } finally {
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmdirSync(testUploadDir); } catch (_) {}
  }
}

runAdversarialSuite().then(() => {
  console.log("\n=======================================================");
  console.log(` RÉSUMÉ DU HARNAIS ADVERSARIAL : ${passedTests} / ${totalTests} tests réussis`);
  if (failures.length > 0) {
    console.log(` ÉCHECS CONSTATÉS (${failures.length}) :`);
    failures.forEach((f, i) => console.log(`   ${i + 1}. ${f.test}: ${f.error}`));
    console.log("=======================================================\n");
    process.exit(1);
  } else {
    console.log(" VERDICT EMPIRIQUE : 100% SUCCÈS — AUCUNE FAILLE DÉTECTÉE SUR F4, F5, F6");
    console.log("=======================================================\n");
    process.exit(0);
  }
}).catch((err) => {
  console.error("FATAL ERROR IN TEST SUITE:", err);
  process.exit(1);
});
