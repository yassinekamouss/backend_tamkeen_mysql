const assert = require("assert");
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const { assertSecurityConfig } = require("../server");
const authAdmin = require("../middlewares/authAdmin");
const User = require("../models/User");
const Admin = require("../models/Admin");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS DE SÉCURITÉ AUTH & ROUTES ÉLIGIBILITÉ (M1)");
console.log("=======================================================\n");

let passed = 0;
let total = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✓ ${total}. ${name}`);
    passed++;
  } catch (e) {
    console.error(`  ✗ ${total}. ${name}`);
    console.error(`     Erreur: ${e.message}`);
  }
}

async function testAsync(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ✓ ${total}. ${name}`);
    passed++;
  } catch (e) {
    console.error(`  ✗ ${total}. ${name}`);
    console.error(`     Erreur: ${e.message}`);
  }
}

async function runTests() {
  // 1. Test JWT_SECRET Production Startup Check
  test("assertSecurityConfig lève une erreur fatale si JWT_SECRET manque en production", () => {
    const origEnv = process.env.NODE_ENV;
    const origSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.JWT_SECRET;
      assert.throws(
        () => assertSecurityConfig(),
        /FATAL: JWT_SECRET environment variable is missing/
      );
    } finally {
      process.env.NODE_ENV = origEnv;
      process.env.JWT_SECRET = origSecret;
    }
  });

  test("assertSecurityConfig lève une erreur si JWT_SECRET vaut 'default_secret' en production", () => {
    const origEnv = process.env.NODE_ENV;
    const origSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      process.env.JWT_SECRET = "default_secret";
      assert.throws(
        () => assertSecurityConfig(),
        /FATAL: JWT_SECRET environment variable is missing or insecure/
      );
    } finally {
      process.env.NODE_ENV = origEnv;
      process.env.JWT_SECRET = origSecret;
    }
  });

  test("assertSecurityConfig accepte un secret sécurisé en production", () => {
    const origEnv = process.env.NODE_ENV;
    const origSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      process.env.JWT_SECRET = "une_cle_secrete_hautement_securisee_2026";
      assert.doesNotThrow(() => assertSecurityConfig());
    } finally {
      process.env.NODE_ENV = origEnv;
      process.env.JWT_SECRET = origSecret;
    }
  });

  // 2. Élimination du fallback 'default_secret' dans les fichiers sources
  test("authController.js ne contient plus 'default_secret'", () => {
    const content = fs.readFileSync(path.join(__dirname, "../controllers/authController.js"), "utf8");
    assert.strictEqual(content.includes("default_secret"), false, "authController contient encore default_secret");
  });

  test("authMiddleware.js ne contient plus 'default_secret'", () => {
    const content = fs.readFileSync(path.join(__dirname, "../middlewares/authMiddleware.js"), "utf8");
    assert.strictEqual(content.includes("default_secret"), false, "authMiddleware contient encore default_secret");
  });

  // 3. authAdmin Middleware Rejection for Non-Admins
  await testAsync("authAdmin rejette un utilisateur client avec 403 Forbidden", async () => {
    const origSecret = process.env.JWT_SECRET;
    const origFindByPk = User.findByPk;
    try {
      process.env.JWT_SECRET = "test_secret_for_auth_admin";
      User.findByPk = async () => ({
        id: 10,
        email: "client@test.com",
        role: "CLIENT",
        isActive: true,
      });

      const token = jwt.sign({ id: 10, email: "client@test.com", role: "CLIENT" }, process.env.JWT_SECRET);
      const req = {
        headers: {},
        cookies: { authToken: token },
        originalUrl: "/api/test/eligibilite",
      };
      const res = {};

      const err = await new Promise((resolve) => {
        authAdmin(req, res, (error) => {
          resolve(error);
        });
      });

      assert.ok(err, "authAdmin aurait dû renvoyer une erreur");
      assert.strictEqual(err.statusCode || err.status, 403, "Le statut doit être 403 Forbidden");
    } finally {
      process.env.JWT_SECRET = origSecret;
      User.findByPk = origFindByPk;
    }
  });

  // 4. authAdmin Middleware Acceptance for Admin
  await testAsync("authAdmin autorise un administrateur avec next() sans erreur", async () => {
    const origSecret = process.env.JWT_SECRET;
    const origAdminFindByPk = Admin.findByPk;
    try {
      process.env.JWT_SECRET = "test_secret_for_auth_admin";
      Admin.findByPk = async () => ({
        id: 1,
        email: "admin@test.com",
        role: "Administrateur",
      });

      const token = jwt.sign(
        { id: 1, email: "admin@test.com", role: "Administrateur", isAdminTable: true },
        process.env.JWT_SECRET
      );
      const req = {
        headers: {},
        cookies: { adminToken: token },
        originalUrl: "/api/test/eligibilite",
      };
      const res = {};

      const err = await new Promise((resolve) => {
        authAdmin(req, res, (error) => {
          resolve(error);
        });
      });

      assert.strictEqual(err, undefined, "authAdmin ne doit pas renvoyer d'erreur pour un admin");
      assert.ok(req.user, "req.user doit être renseigné");
      assert.strictEqual(req.user.role, "Administrateur");
    } finally {
      process.env.JWT_SECRET = origSecret;
      Admin.findByPk = origAdminFindByPk;
    }
  });

  // 5. Test de la liaison des middlewares dans routes/testRoutes.js
  test("testRoutes.js applique authAdmin sur GET /eligibilite et authClient sur les routes personnelles", () => {
    const content = fs.readFileSync(path.join(__dirname, "../routes/testRoutes.js"), "utf8");
    assert.ok(content.includes('router.get("/eligibilite", authAdmin,'), "GET /eligibilite doit être protégé par authAdmin");
    assert.ok(content.includes('router.get("/eligibilite/personne/:id", authClient,'), "GET /eligibilite/personne/:id doit être protégé par authClient");
    assert.ok(content.includes('router.get("/eligibilite/user/:id", authClient,'), "GET /eligibilite/user/:id doit être protégé par authClient");
    assert.ok(content.includes('router.get("/eligibilite/phones", authClient,'), "GET /eligibilite/phones doit être protégé par authClient");
    assert.ok(content.includes('router.post(\n  "/eligibilite/agent",\n  agentLimiter,\n  validateAgentPayload,'), "POST /eligibilite/agent doit être protégé par agentLimiter et validateAgentPayload");
  });

  console.log(`\n=======================================================`);
  console.log(` RÉSULTAT : ${passed} / ${total} tests réussis (${Math.round((passed / total) * 100)}% SUCCÈS)`);
  console.log(`=======================================================\n`);

  if (passed !== total) process.exit(1);
}

runTests();
