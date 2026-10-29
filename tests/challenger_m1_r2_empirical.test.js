/**
 * challenger_m1_r2_empirical.test.js
 * 
 * EMPIRICAL ADVERSARIAL STRESS & CHALLENGE SUITE — MILESTONE 1 ITERATION 2
 * Challenger M1 R2 (Instance 1: Features F1, F2, F3)
 * 
 * Target Features:
 * - Feature F1: JWT Secret Hardening & Startup Check (Fail-fast production abort)
 * - Feature F2: Eligibility Routes PII Protection & Privilege Escalation (Route-level auth, IDOR, signed test tokens)
 * - Feature F3: LLM / Agent Rate Limiting & Payload Control (15 req/15min limiter, 5 turn session ceiling, payload security)
 */

const assert = require("assert");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { execSync, spawnSync } = require("child_process");
const jwt = require("jsonwebtoken");
const express = require("express");

// Set environment for test harness execution
process.env.NODE_ENV = "test";
const TEST_JWT_SECRET = "empirical_adversarial_challenger_m1_r2_secret_key_987654321";
process.env.JWT_SECRET = TEST_JWT_SECRET;

// Import application modules under test
const authMiddleware = require("../middlewares/authMiddleware");
const authAdmin = require("../middlewares/authAdmin");
const authClient = require("../middlewares/authClient");
const protectContactPreference = require("../middlewares/protectContactPreference");
const agentLimiter = require("../middlewares/agentLimiter");
const validateAgentPayload = require("../middlewares/agentValidator");
const errorHandler = require("../middlewares/errorHandler");
const testController = require("../controllers/testController");
const agentController = require("../controllers/agentController");
const testRoutes = require("../routes/testRoutes");
const User = require("../models/User");
const Admin = require("../models/Admin");
const TestElegibilite = require("../models/TestElegibilite");
const AgentConversation = require("../models/AgentConversation");

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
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
    failedTests++;
  }
}

function makeRequest(app, { method = "GET", url = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      const payload = body !== null ? (typeof body === "string" ? body : JSON.stringify(body)) : null;
      const reqHeaders = { ...headers };
      if (payload !== null && !reqHeaders["Content-Type"]) {
        reqHeaders["Content-Type"] = "application/json";
        reqHeaders["Content-Length"] = Buffer.byteLength(payload);
      }

      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          method,
          path: url,
          headers: reqHeaders,
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            server.close();
            let parsedBody = data;
            try {
              parsedBody = JSON.parse(data);
            } catch (_) {}
            resolve({ status: res.statusCode, headers: res.headers, body: parsedBody, raw: data });
          });
        }
      );

      req.on("error", (err) => {
        server.close();
        reject(err);
      });

      if (payload !== null) {
        req.write(payload);
      }
      req.end();
    });
  });
}

async function runAll() {
  console.log("\n=======================================================");
  console.log(" DÉBUT DU HARNAIS DE STRESS ADVERSARIAL (CHALLENGER M1 R2)");
  console.log(" Features: F1 (JWT Hardening), F2 (PII & Route Auth), F3 (Agent Rate Limit & Payload)");
  console.log("=======================================================\n");

  const serverPath = path.resolve(__dirname, "../server.js");

  // =========================================================================
  // SECTION 1: FEATURE F1 — JWT SECRET HARDENING & STARTUP ABORTION
  // =========================================================================
  console.log("\n--- [F1] JWT Hardening & Fail-Fast Startup Abort Scenarios ---");

  // 1.1: Spawning Node requiring server.js with NODE_ENV=production and empty JWT_SECRET
  await test("F1-ADV-1: Process terminates with exit code 1 when NODE_ENV=production and JWT_SECRET=''", () => {
    const res = spawnSync("node", ["-e", "process.env.NODE_ENV='production'; process.env.JWT_SECRET=''; require('./server.js');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 1, `Expected exit code 1, got ${res.status}`);
    assert(
      res.stderr.includes("FATAL: JWT_SECRET environment variable is missing or insecure in production mode"),
      `Expected fatal message in stderr, got: ${res.stderr}`
    );
  });

  // 1.2: Spawning Node requiring server.js with NODE_ENV=production and JWT_SECRET='default_secret'
  await test("F1-ADV-2: Process terminates with exit code 1 when JWT_SECRET='default_secret'", () => {
    const res = spawnSync("node", ["-e", "process.env.NODE_ENV='production'; process.env.JWT_SECRET='default_secret'; require('./server.js');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 1, `Expected exit code 1, got ${res.status}`);
    assert(
      res.stderr.includes("FATAL: JWT_SECRET environment variable is missing or insecure in production mode"),
      `Expected fatal message in stderr, got: ${res.stderr}`
    );
  });

  // 1.3: Spawning Node requiring server.js with NODE_ENV=production and JWT_SECRET='secret'
  await test("F1-ADV-3: Process terminates with exit code 1 when JWT_SECRET='secret'", () => {
    const res = spawnSync("node", ["-e", "process.env.NODE_ENV='production'; process.env.JWT_SECRET='secret'; require('./server.js');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 1, `Expected exit code 1, got ${res.status}`);
    assert(
      res.stderr.includes("FATAL: JWT_SECRET environment variable is missing or insecure in production mode"),
      `Expected fatal message in stderr, got: ${res.stderr}`
    );
  });

  // 1.4: Spawning Node requiring server.js with NODE_ENV=production and whitespace-only secret
  await test("F1-ADV-4: Process terminates with exit code 1 when JWT_SECRET contains only whitespace", () => {
    const res = spawnSync("node", ["-e", "process.env.NODE_ENV='production'; process.env.JWT_SECRET='    '; require('./server.js');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 1, `Expected exit code 1, got ${res.status}`);
    assert(
      res.stderr.includes("FATAL: JWT_SECRET environment variable is missing or insecure in production mode"),
      `Expected fatal message in stderr, got: ${res.stderr}`
    );
  });

  // 1.5: Clean environment (env -i) with NODE_ENV=production and no JWT_SECRET
  await test("F1-ADV-5: Clean isolated environment (env -i) terminates with exit code 1", () => {
    const res = spawnSync("env", ["-i", `PATH=${process.env.PATH}`, "NODE_ENV=production", "node", "-e", "require('./server.js');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 1, `Expected exit code 1 in clean environment, got ${res.status}`);
    assert(
      res.stderr.includes("FATAL: JWT_SECRET environment variable is missing or insecure in production mode"),
      `Expected fatal message in stderr, got: ${res.stderr}`
    );
  });

  // 1.6: Valid strong JWT_SECRET passes cleanly with exit code 0
  await test("F1-ADV-6: Process starts successfully (code 0) when valid strong JWT_SECRET provided", () => {
    const res = spawnSync("node", ["-e", "process.env.NODE_ENV='production'; process.env.JWT_SECRET='strong_production_secret_key_12345'; require('./server.js'); console.log('OK');"], {
      cwd: path.resolve(__dirname, ".."),
      encoding: "utf-8",
    });
    assert.strictEqual(res.status, 0, `Expected exit code 0, got ${res.status}. Stderr: ${res.stderr}`);
    assert(res.stdout.includes("OK"), `Expected stdout OK, got: ${res.stdout}`);
  });

  // 1.7: Forged JWT signed with 'default_secret' rejected by authMiddleware
  await test("F1-ADV-7: authMiddleware strictly rejects token forged with 'default_secret'", async () => {
    const forgedToken = jwt.sign({ id: 1, role: "admin", isAdminTable: true }, "default_secret");
    const app = express();
    app.use(express.json());
    app.get("/guarded", authMiddleware, (req, res) => res.json({ secret: "data" }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/guarded",
      headers: { Authorization: `Bearer ${forgedToken}` },
    });
    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
    assert.strictEqual(res.body.code, "INVALID_TOKEN");
  });

  // 1.8: Alg='none' token strictly rejected by authMiddleware
  await test("F1-ADV-8: authMiddleware strictly rejects alg='none' token bypass", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ id: 1, role: "admin", isAdminTable: true })).toString("base64url");
    const noneToken = `${header}.${payload}.`;

    const app = express();
    app.use(express.json());
    app.get("/guarded", authMiddleware, (req, res) => res.json({ secret: "data" }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/guarded",
      headers: { Authorization: `Bearer ${noneToken}` },
    });
    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
    assert.strictEqual(res.body.code, "INVALID_TOKEN");
  });

  // 1.9: Token with tampered payload rejected
  await test("F1-ADV-9: authMiddleware strictly rejects token with tampered payload bytes", async () => {
    const validToken = jwt.sign({ id: 10, role: "Client" }, TEST_JWT_SECRET);
    const parts = validToken.split(".");
    // Tamper payload
    const tamperedPayload = Buffer.from(JSON.stringify({ id: 1, role: "Administrateur" })).toString("base64url");
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const app = express();
    app.use(express.json());
    app.get("/guarded", authMiddleware, (req, res) => res.json({ secret: "data" }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/guarded",
      headers: { Authorization: `Bearer ${tamperedToken}` },
    });
    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
    assert.strictEqual(res.body.code, "INVALID_TOKEN");
  });

  // =========================================================================
  // SECTION 2: FEATURE F2 — ELIGIBILITY ROUTES PII PROTECTION & PRIVILEGE ESCALATION
  // =========================================================================
  console.log("\n--- [F2] Eligibility Routes PII Protection & Privilege Escalation ---");

  // 2.1: Verify router declaration has protectContactPreference attached
  await test("F2-ADV-1: testRoutes.js binds protectContactPreference middleware to PATCH /eligibilite/:id/contact", () => {
    const routeFile = path.resolve(__dirname, "../routes/testRoutes.js");
    const content = fs.readFileSync(routeFile, "utf-8");
    const patchRegex = /router\.patch\(\s*["']\/eligibilite\/:id\/contact["']\s*,\s*protectContactPreference\s*,\s*testController\.updateContactPreference\s*\)/;
    assert(patchRegex.test(content), "Route PATCH /eligibilite/:id/contact must directly bind protectContactPreference middleware");
  });

  // 2.2: PATCH /eligibilite/:id/contact without any authentication or testToken -> 401
  await test("F2-ADV-2: PATCH /eligibilite/:id/contact unauthenticated request rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: 12,
      update: async () => {},
    });

    try {
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        body: { wannaBeContacted: true },
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
      assert(res.body.message.includes("Accès refusé"), `Expected error message, got: ${JSON.stringify(res.body)}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.3: PATCH /eligibilite/:id/contact with forged testToken (signed with different secret) -> 401
  await test("F2-ADV-3: PATCH /eligibilite/:id/contact with testToken signed with attacker secret rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: 12,
      update: async () => {},
    });

    try {
      const attackerToken = jwt.sign({ testId: 77, type: "test_access" }, "attacker_secret_key");
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        headers: { "x-test-token": attackerToken },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.4: PATCH /eligibilite/:id/contact with mismatched testId in testToken -> 401
  await test("F2-ADV-4: PATCH /eligibilite/:id/contact with mismatched testId in token (token id 999 vs route id 77) rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: 12,
      update: async () => {},
    });

    try {
      const mismatchedToken = jwt.sign({ testId: 999, type: "test_access" }, TEST_JWT_SECRET);
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        headers: { "x-test-token": mismatchedToken },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized for mismatched testId, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.5: PATCH /eligibilite/:id/contact with token missing required purpose/type -> 401
  await test("F2-ADV-5: PATCH /eligibilite/:id/contact with token having wrong purpose (e.g. type='other') rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: null,
      update: async () => {},
    });

    try {
      const wrongPurposeToken = jwt.sign({ testId: 77, type: "arbitrary_session" }, TEST_JWT_SECRET);
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        headers: { "x-test-token": wrongPurposeToken },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.6: PATCH /eligibilite/:id/contact with expired testToken -> 401
  await test("F2-ADV-6: PATCH /eligibilite/:id/contact with expired testToken rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: null,
      update: async () => {},
    });

    try {
      // Create expired token
      const expiredToken = jwt.sign({ testId: 77, type: "test_access" }, TEST_JWT_SECRET, { expiresIn: -10 });
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        headers: { "x-test-token": expiredToken },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized for expired token, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.7: PATCH /eligibilite/:id/contact with valid signed testToken succeeds and leaks ZERO PII
  await test("F2-ADV-7: PATCH /eligibilite/:id/contact with valid testToken succeeds (200) and returns NO PII", async () => {
    let updateCalledWith = null;
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 77,
      client_id: null,
      nom: "SecretNom",
      email: "secret@example.com",
      telephone: "0600000000",
      cin: "AB123456",
      update: async (fields) => {
        updateCalledWith = fields;
      },
    });

    try {
      const validToken = jwt.sign({ testId: 77, type: "test_access" }, TEST_JWT_SECRET, { expiresIn: "2h" });
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/77/contact",
        headers: { "x-test-token": validToken },
        body: {},
      });

      assert.strictEqual(res.status, 200, `Expected 200 OK, got ${res.status}`);
      assert.deepStrictEqual(updateCalledWith, { wannaBeContacted: true });
      assert.strictEqual(res.body.testId, 77);
      assert.strictEqual(res.body.wannaBeContacted, true);
      // PII Leakage Assertions
      assert.strictEqual(res.body.nom, undefined, "Sensitive applicant name must NOT be returned");
      assert.strictEqual(res.body.email, undefined, "Sensitive applicant email must NOT be returned");
      assert.strictEqual(res.body.telephone, undefined, "Sensitive applicant phone must NOT be returned");
      assert.strictEqual(res.body.cin, undefined, "Sensitive CIN must NOT be returned");
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.8: IDOR: Client 10 attempts to update test belonging to Client 20 -> 401
  await test("F2-ADV-8: IDOR check blocks Client 10 token from updating Client 20 test record", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 88,
      client_id: 20, // Belongs to Client 20
      update: async () => {},
    });

    try {
      const client10Token = jwt.sign({ id: 10, role: "Client" }, TEST_JWT_SECRET);
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/88/contact",
        headers: { Authorization: `Bearer ${client10Token}` },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 for unauthorized client, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.9: Admin can update contact preference for any test
  await test("F2-ADV-9: Admin token is authorized to update contact preference", async () => {
    let updated = false;
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 88,
      client_id: 20,
      update: async () => {
        updated = true;
      },
    });

    try {
      const adminToken = jwt.sign({ id: 1, role: "Administrateur", isAdminTable: true }, TEST_JWT_SECRET);
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/88/contact",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {},
      });

      assert.strictEqual(res.status, 200, `Expected 200 OK for admin, got ${res.status}`);
      assert.strictEqual(updated, true);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // 2.10: Non-numeric and negative ID parameters handled safely
  await test("F2-ADV-10: Non-numeric or negative ID parameter returns 400 Bad Request safely", async () => {
    const app = express();
    app.use(express.json());
    app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
    app.use(errorHandler);

    const res1 = await makeRequest(app, {
      method: "PATCH",
      url: "/eligibilite/invalid_id/contact",
    });
    assert.strictEqual(res1.status, 400, `Expected 400 for non-numeric ID, got ${res1.status}`);

    const res2 = await makeRequest(app, {
      method: "PATCH",
      url: "/eligibilite/-10/contact",
    });
    assert.strictEqual(res2.status, 400, `Expected 400 for negative ID, got ${res2.status}`);
  });

  // 2.11: Non-existent test ID returns 404 Not Found
  await test("F2-ADV-11: Non-existent test ID returns 404 Not Found cleanly", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async () => null;

    try {
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/99999999/contact",
      });
      assert.strictEqual(res.status, 404, `Expected 404, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // =========================================================================
  // SECTION 3: FEATURE F3 — AGENT RATE LIMITING & PAYLOAD CONTROL
  // =========================================================================
  console.log("\n--- [F3] Agent Rate Limiting & Payload Control ---");

  // 3.1: Adversarial spamming: Exceeding 15 requests in rate limit window triggers 429
  await test("F3-ADV-1: Rate limiter rejects request 16 with HTTP 429 in production mode", async () => {
    const savedEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    // Clean require of rate limiter for production mode test
    delete require.cache[require.resolve("../middlewares/agentLimiter")];
    const prodAgentLimiter = require("../middlewares/agentLimiter");

    const app = express();
    app.set("trust proxy", 1);
    app.use(prodAgentLimiter);
    app.post("/test-agent", (req, res) => res.json({ success: true }));

    let lastStatus = null;
    let rateLimitedBody = null;

    // Send 16 requests from the same IP (127.0.0.1)
    for (let i = 1; i <= 16; i++) {
      const res = await makeRequest(app, {
        method: "POST",
        url: "/test-agent",
        headers: { "X-Forwarded-For": "203.0.113.195" },
      });
      lastStatus = res.status;
      if (res.status === 429) {
        rateLimitedBody = res.body;
      }
    }

    process.env.NODE_ENV = savedEnv;
    delete require.cache[require.resolve("../middlewares/agentLimiter")];

    assert.strictEqual(lastStatus, 429, `Expected request 16 to be rate limited with 429, got ${lastStatus}`);
    assert.strictEqual(rateLimitedBody.success, false);
    assert.strictEqual(rateLimitedBody.rateLimited, true);
    assert(rateLimitedBody.error.includes("Trop de requêtes"), `Expected rate limit error message, got: ${rateLimitedBody.error}`);
  });

  // 3.2: Session Turn Limit: Reaching MAX_TURNS_PER_SESSION (5) escalates with rateLimited: true
  await test("F3-ADV-2: Session turn count >= 5 returns rateLimited: true and escalates to human advisor", async () => {
    const origCount = AgentConversation.count;
    // Mock conversation count returning 5
    AgentConversation.count = async () => 5;

    try {
      const app = express();
      app.use(express.json());
      app.post("/agent", agentController.consultAgent);

      const res = await makeRequest(app, {
        method: "POST",
        url: "/agent",
        body: {
          formData: { applicantType: "morale" },
          sessionId: "sess_test_turn_limit_123",
          lang: "fr",
        },
      });

      assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}`);
      assert.strictEqual(res.body.rateLimited, true, "Response must include rateLimited: true");
      assert.strictEqual(res.body.data.escalate, true, "Response must include escalate: true");
      assert(res.body.data.agentMessage.includes("limite"), `Expected limit message, got: ${res.body.data.agentMessage}`);
    } finally {
      AgentConversation.count = origCount;
    }
  });

  // 3.3: Payload size > 25 KB is rejected with 400
  await test("F3-ADV-3: Payload size > 25 KB is strictly rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json({ limit: "10mb" }));
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const bloatString = "X".repeat(26000);
    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: {
        formData: { applicantType: "physique", bloat: bloatString },
      },
    });

    assert.strictEqual(res.status, 400, `Expected 400 Bad Request, got ${res.status}`);
    assert(res.body.message.includes("25 Ko"), `Expected 25 Ko message, got: ${res.body.message}`);
  });

  // 3.4: Field count in formData > 35 keys is rejected with 400
  await test("F3-ADV-4: Field count in formData > 35 is strictly rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const floodedFormData = { applicantType: "physique" };
    for (let i = 0; i < 40; i++) {
      floodedFormData[`field_${i}`] = `value_${i}`;
    }

    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: { formData: floodedFormData },
    });

    assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
    assert(res.body.details && res.body.details.some((d) => d.includes("35")), `Expected details mentioning 35 keys, got: ${JSON.stringify(res.body.details)}`);
  });

  // 3.5: String bomb > 500 characters in individual formData field is rejected with 400
  await test("F3-ADV-5: String bomb > 500 chars in formData field rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: {
        formData: {
          applicantType: "physique",
          maliciousDescription: "A".repeat(501),
        },
      },
    });

    assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
    assert(res.body.details && res.body.details.some((d) => d.includes("500")), `Expected details mentioning 500 chars: ${JSON.stringify(res.body.details)}`);
  });

  // 3.6: Path traversal attempt in sessionId is rejected with 400
  await test("F3-ADV-6: Path traversal attempt in sessionId ('../../etc/passwd') rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: {
        formData: { applicantType: "physique" },
        sessionId: "../../etc/shadow",
      },
    });

    assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
    assert(res.body.details && res.body.details.some((d) => d.includes("sessionId")), `Expected details mentioning sessionId: ${JSON.stringify(res.body.details)}`);
  });

  // 3.7: Invalid applicantType rejected with 400
  await test("F3-ADV-7: Invalid applicantType (e.g. 'root', 'admin') rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: {
        formData: { applicantType: "super_admin" },
      },
    });

    assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
    assert(res.body.details && res.body.details.some((d) => d.includes("applicantType")));
  });

  // 3.8: Invalid language code rejected with 400
  await test("F3-ADV-8: Invalid language code ('en', '<script>') rejected with HTTP 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/agent",
      body: {
        formData: { applicantType: "physique" },
        lang: "<script>alert(1)</script>",
      },
    });

    assert.strictEqual(res.status, 400, `Expected 400, got ${res.status}`);
    assert(res.body.details && res.body.details.some((d) => d.includes("lang")));
  });

  // 3.9: Contact preference spamming resilience: 30 concurrent unauthorized requests consistently return 401
  await test("F3-ADV-9: Contact preference spamming (30 rapid unauthorized requests) consistently returns 401 without resource exhaustion", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 99,
      client_id: 15,
      update: async () => {},
    });

    try {
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", protectContactPreference, testController.updateContactPreference);
      app.use(errorHandler);

      const promises = [];
      for (let i = 0; i < 30; i++) {
        promises.push(
          makeRequest(app, {
            method: "PATCH",
            url: "/eligibilite/99/contact",
            headers: { "x-test-token": `invalid_token_spam_${i}` },
          })
        );
      }

      const results = await Promise.all(promises);
      for (const res of results) {
        assert.strictEqual(res.status, 401, `Expected 401 for spam request, got ${res.status}`);
      }
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  console.log("\n=======================================================");
  console.log(` HARNAIS ADVERSARIAL TERMINÉ : ${passedTests} / ${totalTests} RÉUSSIS`);
  if (failedTests > 0) {
    console.error(` ✗ ÉCHECS DÉTECTÉS : ${failedTests}`);
    for (const f of failures) {
      console.error(`   - ${f.test}: ${f.error}`);
    }
    console.log("=======================================================\n");
    process.exit(1);
  } else {
    console.log(" ✓ TOUS LES TESTS DE STRESS ADVERSARIAUX ONT RÉUSSI (100% SUCCÈS)");
    console.log("=======================================================\n");
  }
}

runAll().catch((err) => {
  console.error("Crash dans le harnais:", err);
  process.exit(1);
});
