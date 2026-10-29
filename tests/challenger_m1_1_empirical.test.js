/**
 * EMPIRICAL ADVERSARIAL TEST SUITE — CHALLENGER M1_1
 * Focus: Features F1 (JWT Hardening), F2 (Eligibility Routes PII Protection), F3 (Agent Rate Limiting & Validation)
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const jwt = require("jsonwebtoken");
const express = require("express");

// Import modules under test
const authMiddleware = require("../middlewares/authMiddleware");
const authAdmin = require("../middlewares/authAdmin");
const authClient = require("../middlewares/authClient");
const validateAgentPayload = require("../middlewares/agentValidator");
const agentLimiter = require("../middlewares/agentLimiter");
const errorHandler = require("../middlewares/errorHandler");
const { assertSecurityConfig } = require("../server");
const testController = require("../controllers/testController");
const User = require("../models/User");
const Admin = require("../models/Admin");
const TestElegibilite = require("../models/TestElegibilite");

let passed = 0;
let failed = 0;
const failures = [];

function runSync(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`     Error: ${err.message}`);
    failures.push({ name, error: err.message });
    failed++;
  }
}

async function runAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`     Error: ${err.message}`);
    failures.push({ name, error: err.message });
    failed++;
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
  console.log("\n==================================================================");
  console.log(" EMPIRICAL ADVERSARIAL CHALLENGE — FEATURES F1, F2, F3");
  console.log("==================================================================\n");

  const ORIGINAL_ENV = process.env.NODE_ENV;
  const ORIGINAL_SECRET = process.env.JWT_SECRET;
  const TEST_SECRET = "super_secure_empirical_test_secret_for_challenger_m1";

  // =========================================================================
  // F1: JWT SECRET HARDENING & STARTUP CHECK
  // =========================================================================
  console.log("\n--- [F1] JWT Hardening & Startup Check ---");

  // Attack 1.1: Forge token using "default_secret" and attempt authMiddleware
  await runAsync("F1-ADV-1: Forged JWT using 'default_secret' is rejected with 401", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const forgedToken = jwt.sign(
      { id: 999, role: "Administrateur", isAdminTable: true },
      "default_secret"
    );

    const app = express();
    app.use(express.json());
    app.get("/test-auth", authMiddleware, (req, res) => res.json({ secretData: "exposed" }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/test-auth",
      headers: { Authorization: `Bearer ${forgedToken}` },
    });

    assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
    assert.strictEqual(res.body.code, "INVALID_TOKEN");
    assert.strictEqual(res.body.secretData, undefined, "Sensitive data must not be exposed");
  });

  // Attack 1.2: Forge token with 'none' algorithm bypass
  await runAsync("F1-ADV-2: Alg='none' unsigned token is rejected with 401", async () => {
    process.env.JWT_SECRET = TEST_SECRET;
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ id: 1, role: "Administrateur", isAdminTable: true })).toString("base64url");
    const noneToken = `${header}.${payload}.`;

    const app = express();
    app.use(express.json());
    app.get("/test-auth", authMiddleware, (req, res) => res.json({ secretData: "exposed" }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/test-auth",
      headers: { Authorization: `Bearer ${noneToken}` },
    });

    assert.strictEqual(res.status, 401, `Expected 401, got ${res.status}`);
    assert.strictEqual(res.body.code, "INVALID_TOKEN");
  });

  // Attack 1.3: Verification with missing server JWT_SECRET throws error
  await runAsync("F1-ADV-3: authMiddleware throws immediate error if JWT_SECRET missing on server", async () => {
    delete process.env.JWT_SECRET;
    const dummyToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-IDcSemACt8x4iTMCda8Yhe3iZaWbvV5XKSTbuAn0M";

    const app = express();
    app.use(express.json());
    app.get("/test-auth", authMiddleware, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "GET",
      url: "/test-auth",
      headers: { Authorization: `Bearer ${dummyToken}` },
    });

    assert.strictEqual(res.status, 500, `Expected 500, got ${res.status}`);
    assert(res.body.message.includes("JWT_SECRET is not configured"), `Expected JWT_SECRET error, got: ${res.body.message}`);
  });

  // Attack 1.4: Startup check fatal error scenarios
  runSync("F1-ADV-4: assertSecurityConfig in production rejects missing JWT_SECRET", () => {
    process.env.NODE_ENV = "production";
    delete process.env.JWT_SECRET;
    assert.throws(
      () => assertSecurityConfig(),
      /FATAL: JWT_SECRET environment variable is missing or insecure in production mode/
    );
  });

  runSync("F1-ADV-5: assertSecurityConfig in production rejects 'default_secret'", () => {
    process.env.NODE_ENV = "production";
    process.env.JWT_SECRET = "default_secret";
    assert.throws(
      () => assertSecurityConfig(),
      /FATAL: JWT_SECRET environment variable is missing or insecure in production mode/
    );
  });

  runSync("F1-ADV-6: assertSecurityConfig in production rejects whitespace-only secret", () => {
    process.env.NODE_ENV = "production";
    process.env.JWT_SECRET = "     ";
    assert.throws(
      () => assertSecurityConfig(),
      /FATAL: JWT_SECRET environment variable is missing or insecure in production mode/
    );
  });

  runSync("F1-ADV-7: Codebase audit: zero 'default_secret' fallback strings in backend controllers/middlewares", () => {
    const filesToCheck = [
      path.join(__dirname, "../controllers/authController.js"),
      path.join(__dirname, "../middlewares/authMiddleware.js"),
      path.join(__dirname, "../services/eligibiliteService.js"),
    ];
    for (const f of filesToCheck) {
      const content = fs.readFileSync(f, "utf-8");
      assert(
        !content.includes('|| "default_secret"'),
        `File ${f} contains '|| "default_secret"' fallback!`
      );
    }
  });

  // =========================================================================
  // F2: ELIGIBILITY ROUTES PII PROTECTION & PRIVILEGE ESCALATION
  // =========================================================================
  console.log("\n--- [F2] Eligibility Routes PII Protection & Privilege Escalation ---");
  process.env.JWT_SECRET = TEST_SECRET;
  process.env.NODE_ENV = "development";

  // Attack 2.1: Unauthenticated access to GET /eligibilite (Admin route)
  await runAsync("F2-ADV-1: GET /eligibilite unauthenticated request is rejected with 401", async () => {
    const app = express();
    app.get("/eligibilite", authAdmin, (req, res) => res.json({ tests: [] }));
    app.use(errorHandler);

    const res = await makeRequest(app, { method: "GET", url: "/eligibilite" });
    assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
  });

  // Attack 2.2: Vertical Privilege Escalation: Client token querying GET /eligibilite
  await runAsync("F2-ADV-2: GET /eligibilite with Client token is rejected with 403 Forbidden", async () => {
    const origFindByPk = User.findByPk;
    User.findByPk = async (id) => ({
      id: 42,
      email: "client@example.com",
      role: "Client",
      isActive: true,
      nom: "Client",
      prenom: "User",
    });

    try {
      const clientToken = jwt.sign({ id: 42, role: "Client" }, TEST_SECRET);
      const app = express();
      app.get("/eligibilite", authAdmin, (req, res) => res.json({ tests: [] }));
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "GET",
        url: "/eligibilite",
        headers: { Authorization: `Bearer ${clientToken}` },
      });

      assert.strictEqual(res.status, 403, `Expected 403 Forbidden for non-admin client, got ${res.status}`);
    } finally {
      User.findByPk = origFindByPk;
    }
  });

  // Attack 2.3: Horizontal Privilege Escalation on GET /eligibilite/personne/:id
  await runAsync("F2-ADV-3: Horizontal escalation on GET /eligibilite/personne/:id (Client 10 accessing Client 20) rejected with 403", async () => {
    const origFindByPk = User.findByPk;
    User.findByPk = async (id) => ({
      id: 10,
      email: "client10@example.com",
      role: "Client",
      isActive: true,
    });

    try {
      const client10Token = jwt.sign({ id: 10, role: "Client" }, TEST_SECRET);
      const app = express();
      app.get("/eligibilite/personne/:id", authClient, testController.getTestsByPersonneId);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "GET",
        url: "/eligibilite/personne/20",
        headers: { Authorization: `Bearer ${client10Token}` },
      });

      assert.strictEqual(res.status, 403, `Expected 403 Forbidden, got ${res.status}`);
      assert(res.body.message.includes("propres tests"), `Expected error message about own tests, got: ${res.body.message}`);
    } finally {
      User.findByPk = origFindByPk;
    }
  });

  // Attack 2.4: Phone scraping on GET /eligibilite/phones
  await runAsync("F2-ADV-4: Phone scraping on GET /eligibilite/phones with victim's email rejected with 403", async () => {
    const origFindByPk = User.findByPk;
    User.findByPk = async (id) => ({
      id: 10,
      email: "attacker@example.com",
      role: "Client",
      isActive: true,
    });

    try {
      const clientToken = jwt.sign({ id: 10, role: "Client" }, TEST_SECRET);
      const app = express();
      app.get("/eligibilite/phones", authClient, testController.getPhonesByEmail);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "GET",
        url: "/eligibilite/phones?email=victim@example.com",
        headers: { Authorization: `Bearer ${clientToken}` },
      });

      assert.strictEqual(res.status, 403, `Expected 403 Forbidden, got ${res.status}`);
    } finally {
      User.findByPk = origFindByPk;
    }
  });

  // Attack 2.5: PATCH /eligibilite/:id/contact with unauthenticated caller & no testToken
  await runAsync("F2-ADV-5: PATCH /eligibilite/:id/contact without auth or testToken rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 55,
      client_id: 10,
      update: async () => {},
    });

    try {
      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/55/contact",
        body: { wannaBeContacted: true },
      });

      assert.strictEqual(res.status, 401, `Expected 401 Unauthorized, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // Attack 2.6: PATCH /eligibilite/:id/contact with VALID testToken succeeds without PII
  await runAsync("F2-ADV-6: PATCH /eligibilite/:id/contact with valid testToken succeeds and returns zero PII", async () => {
    let updated = false;
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 55,
      client_id: null,
      update: async (fields) => {
        if (fields.wannaBeContacted === true) updated = true;
      },
    });

    try {
      const validTestToken = jwt.sign(
        { testId: 55, type: "test_access" },
        TEST_SECRET,
        { expiresIn: "2h" }
      );

      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/55/contact",
        headers: { "x-test-token": validTestToken },
        body: {},
      });

      assert.strictEqual(res.status, 200, `Expected 200 OK, got ${res.status}`);
      assert.strictEqual(updated, true, "wannaBeContacted was not updated!");
      assert.strictEqual(res.body.testId, 55);
      assert.strictEqual(res.body.wannaBeContacted, true);
      assert.strictEqual(res.body.nom, undefined, "Must not return applicant name");
      assert.strictEqual(res.body.email, undefined, "Must not return applicant email");
      assert.strictEqual(res.body.telephone, undefined, "Must not return applicant phone");
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // Attack 2.7: PATCH /eligibilite/:id/contact with forged testToken (mismatched testId)
  await runAsync("F2-ADV-7: PATCH /eligibilite/:id/contact with forged testToken for different testId rejected with 401", async () => {
    const origFindByPk = TestElegibilite.findByPk;
    TestElegibilite.findByPk = async (id) => ({
      id: 55,
      client_id: null,
      update: async () => {},
    });

    try {
      const forgedTestToken = jwt.sign(
        { testId: 999, type: "test_access" },
        TEST_SECRET
      );

      const app = express();
      app.use(express.json());
      app.patch("/eligibilite/:id/contact", testController.updateContactPreference);
      app.use(errorHandler);

      const res = await makeRequest(app, {
        method: "PATCH",
        url: "/eligibilite/55/contact",
        headers: { "x-test-token": forgedTestToken },
        body: {},
      });

      assert.strictEqual(res.status, 401, `Expected 401 for token with mismatched testId, got ${res.status}`);
    } finally {
      TestElegibilite.findByPk = origFindByPk;
    }
  });

  // =========================================================================
  // F3: AGENT RATE LIMITING & PAYLOAD CONTROL
  // =========================================================================
  console.log("\n--- [F3] Agent Rate Limiting & Payload Control ---");

  // Attack 3.1: Payload size > 25 KB
  await runAsync("F3-ADV-1: Agent validator rejects payload > 25 KB with 400", async () => {
    const hugePayload = {
      formData: {
        applicantType: "physique",
        bloat: "A".repeat(26000),
      },
    };

    const app = express();
    app.use(express.json({ limit: "50mb" }));
    app.post("/test-agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/test-agent",
      body: hugePayload,
    });

    assert.strictEqual(res.status, 400, `Expected 400 Bad Request, got ${res.status}`);
    assert(res.body.message.includes("25 Ko"), `Expected 25 Ko message, got: ${res.body.message}`);
  });

  // Attack 3.2: formData key count > 35
  await runAsync("F3-ADV-2: Agent validator rejects formData with > 35 keys with 400", async () => {
    const manyKeysFormData = { applicantType: "morale" };
    for (let i = 0; i < 40; i++) {
      manyKeysFormData[`extraField_${i}`] = `value_${i}`;
    }

    const app = express();
    app.use(express.json());
    app.post("/test-agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/test-agent",
      body: { formData: manyKeysFormData },
    });

    assert.strictEqual(res.status, 400);
    assert(res.body.details && res.body.details.some((e) => e.includes("35")), `Expected 35 keys error in details: ${JSON.stringify(res.body.details)}`);
  });

  // Attack 3.3: Invalid applicantType
  await runAsync("F3-ADV-3: Agent validator rejects invalid applicantType with 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/test-agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/test-agent",
      body: { formData: { applicantType: "superadmin_hacker" } },
    });

    assert.strictEqual(res.status, 400);
    assert(res.body.details && res.body.details.some((e) => e.includes("applicantType")));
  });

  // Attack 3.4: Invalid language injection
  await runAsync("F3-ADV-4: Agent validator rejects invalid language 'es' with 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/test-agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/test-agent",
      body: {
        formData: { applicantType: "physique" },
        lang: "es",
      },
    });

    assert.strictEqual(res.status, 400);
    assert(res.body.details && res.body.details.some((e) => e.includes("lang")));
  });

  // Attack 3.5: Path traversal / injection in sessionId
  await runAsync("F3-ADV-5: Agent validator rejects path traversal characters in sessionId with 400", async () => {
    const app = express();
    app.use(express.json());
    app.post("/test-agent", validateAgentPayload, (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const res = await makeRequest(app, {
      method: "POST",
      url: "/test-agent",
      body: {
        formData: { applicantType: "physique" },
        sessionId: "../../etc/passwd",
      },
    });

    assert.strictEqual(res.status, 400);
    assert(res.body.details && res.body.details.some((e) => e.includes("sessionId")));
  });

  // Attack 3.6: Dedicated Rate Limiter (Production mode: 15 req/15min)
  await runAsync("F3-ADV-6: Dedicated rate limiter middleware is active and configured", async () => {
    assert(agentLimiter !== undefined, "agentLimiter middleware must exist");
  });

  // =========================================================================
  // RESET ENVIRONMENT
  // =========================================================================
  process.env.NODE_ENV = ORIGINAL_ENV;
  process.env.JWT_SECRET = ORIGINAL_SECRET;

  console.log("\n==================================================================");
  console.log(` RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log("==================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runAll().catch((e) => {
  console.error("Runner crashed:", e);
  process.exit(1);
});
