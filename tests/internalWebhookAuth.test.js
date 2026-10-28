const assert = require("assert");
const internalAuthMiddleware = require("../middlewares/internalAuthMiddleware");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS D'AUTHENTIFICATION DU WEBHOOK INTERNE");
console.log("=======================================================\n");

let passedTests = 0;
let totalTests = 0;

function runTest(description, testFn) {
  totalTests++;
  try {
    testFn();
    console.log(`  ✓ ${totalTests}. ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  ✗ ${totalTests}. ${description}`);
    console.error(`     Erreur: ${err.message}`);
  }
}

const TEST_SECRET = "test_internal_webhook_secret_key_12345";
process.env.INTERNAL_WEBHOOK_SECRET = TEST_SECRET;

// 1. Rejet si aucun en-tête d'authentification n'est fourni (401)
runTest("Rejette la requête avec 401 si aucun secret n'est fourni", () => {
  const req = { headers: {} };
  let statusCode = null;
  let responseData = null;
  const res = {
    status: (code) => {
      statusCode = code;
      return {
        json: (data) => {
          responseData = data;
        },
      };
    },
  };
  let nextCalled = false;
  const next = () => { nextCalled = true; };

  internalAuthMiddleware(req, res, next);

  assert.strictEqual(statusCode, 401);
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(responseData.success, false);
});

// 2. Rejet si le secret est invalide (403)
runTest("Rejette la requête avec 403 si le secret fourni est invalide", () => {
  const req = { headers: { "x-internal-secret": "wrong_secret_key" } };
  let statusCode = null;
  let responseData = null;
  const res = {
    status: (code) => {
      statusCode = code;
      return {
        json: (data) => {
          responseData = data;
        },
      };
    },
  };
  let nextCalled = false;
  const next = () => { nextCalled = true; };

  internalAuthMiddleware(req, res, next);

  assert.strictEqual(statusCode, 403);
  assert.strictEqual(nextCalled, false);
});

// 3. Rejet si le secret a une longueur différente (403)
runTest("Rejette la requête avec 403 si la longueur du secret diffère", () => {
  const req = { headers: { "x-internal-secret": TEST_SECRET + "_extra" } };
  let statusCode = null;
  const res = {
    status: (code) => {
      statusCode = code;
      return { json: () => {} };
    },
  };
  let nextCalled = false;
  const next = () => { nextCalled = true; };

  internalAuthMiddleware(req, res, next);

  assert.strictEqual(statusCode, 403);
  assert.strictEqual(nextCalled, false);
});

// 4. Succès via l'en-tête X-Internal-Secret valide
runTest("Autorise l'accès (next()) si X-Internal-Secret est exact", () => {
  const req = { headers: { "x-internal-secret": TEST_SECRET } };
  let nextCalled = false;
  const next = () => { nextCalled = true; };

  internalAuthMiddleware(req, {}, next);

  assert.strictEqual(nextCalled, true);
});

// 5. Succès via l'en-tête Authorization Bearer valide
runTest("Autorise l'accès (next()) si Authorization: Bearer <secret> est exact", () => {
  const req = { headers: { authorization: `Bearer ${TEST_SECRET}` } };
  let nextCalled = false;
  const next = () => { nextCalled = true; };

  internalAuthMiddleware(req, {}, next);

  assert.strictEqual(nextCalled, true);
});

console.log("\n=======================================================");
console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
console.log("=======================================================\n");

if (passedTests !== totalTests) {
  process.exit(1);
}
