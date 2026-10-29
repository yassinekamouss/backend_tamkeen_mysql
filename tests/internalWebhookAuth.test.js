const assert = require("assert");
const crypto = require("crypto");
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

// 6. Succès Webhook avec timestamp valide et signature HMAC valide
runTest("Autorise l'accès (next()) avec timestamp et signature HMAC valide", () => {
  const now = Math.floor(Date.now() / 1000);
  const body = { dossierId: 101, result_json: { status: "APPROVED" } };
  const bodyStr = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", TEST_SECRET).update(`${now}.${bodyStr}`).digest("hex");
  const req = {
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(now),
      "x-webhook-signature": sig,
    },
    body,
  };
  let nextCalled = false;
  internalAuthMiddleware(req, {}, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true);
});

// 7. Rejet si timestamp > 300s dans le passé (401)
runTest("Rejette avec 401 si le timestamp a plus de 5 minutes", () => {
  const stale = Math.floor(Date.now() / 1000) - 350;
  const body = { dossierId: 101 };
  const bodyStr = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", TEST_SECRET).update(`${stale}.${bodyStr}`).digest("hex");
  let statusCode = null;
  const res = {
    status: (code) => { statusCode = code; return { json: () => {} }; }
  };
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(stale),
      "x-webhook-signature": sig,
    },
    body,
  }, res, () => { nextCalled = true; });
  assert.strictEqual(statusCode, 401);
  assert.strictEqual(nextCalled, false);
});

// 8. Rejet si timestamp > 300s dans le futur (401)
runTest("Rejette avec 401 si le timestamp est dans le futur (> 300s)", () => {
  const future = Math.floor(Date.now() / 1000) + 400;
  const body = { dossierId: 101 };
  const bodyStr = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", TEST_SECRET).update(`${future}.${bodyStr}`).digest("hex");
  let statusCode = null;
  const res = {
    status: (code) => { statusCode = code; return { json: () => {} }; }
  };
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(future),
      "x-webhook-signature": sig,
    },
    body,
  }, res, () => { nextCalled = true; });
  assert.strictEqual(statusCode, 401);
  assert.strictEqual(nextCalled, false);
});

// 9. Rejet si signature invalide ou payload altéré (403)
runTest("Rejette avec 403 si la signature HMAC est altérée", () => {
  const now = Math.floor(Date.now() / 1000);
  const body = { dossierId: 101 };
  let statusCode = null;
  const res = {
    status: (code) => { statusCode = code; return { json: () => {} }; }
  };
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(now),
      "x-webhook-signature": "sha256=badsignature00000000000000000000000000000000000000000000000000000000",
    },
    body,
  }, res, () => { nextCalled = true; });
  assert.strictEqual(statusCode, 403);
  assert.strictEqual(nextCalled, false);
});

// 10. Rejet si horodatage présent mais signature manquante (401)
runTest("Rejette avec 401 si l'en-tête signature est manquant lors d'un webhook", () => {
  const now = Math.floor(Date.now() / 1000);
  let statusCode = null;
  const res = {
    status: (code) => { statusCode = code; return { json: () => {} }; }
  };
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(now),
    },
    body: { dossierId: 101 },
  }, res, () => { nextCalled = true; });
  assert.strictEqual(statusCode, 401);
  assert.strictEqual(nextCalled, false);
});

// 11. Succès avec signature incluant timestamp.nonce.body
runTest("Autorise l'accès avec signature HMAC calculée sur timestamp.nonce.body", () => {
  const now = Math.floor(Date.now() / 1000);
  const nonce = "unique-nonce-xyz-987";
  const body = { dossierId: 202, result_json: { test: true } };
  const bodyStr = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", TEST_SECRET).update(`${now}.${nonce}.${bodyStr}`).digest("hex");
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(now),
      "x-webhook-nonce": nonce,
      "x-webhook-signature": sig,
    },
    body,
  }, {}, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true);
});

// 12. Rejet anti-rejeu si le même nonce est réutilisé (403)
runTest("Rejette avec 403 si un nonce est rejoué dans la fenêtre de validité", () => {
  const now = Math.floor(Date.now() / 1000);
  const nonce = "unique-nonce-xyz-987"; // already used in test 11
  const body = { dossierId: 202, result_json: { test: true } };
  const bodyStr = JSON.stringify(body);
  const sig = "sha256=" + crypto.createHmac("sha256", TEST_SECRET).update(`${now}.${nonce}.${bodyStr}`).digest("hex");
  let statusCode = null;
  const res = {
    status: (code) => { statusCode = code; return { json: () => {} }; }
  };
  let nextCalled = false;
  internalAuthMiddleware({
    headers: {
      "x-internal-secret": TEST_SECRET,
      "x-webhook-timestamp": String(now),
      "x-webhook-nonce": nonce,
      "x-webhook-signature": sig,
    },
    body,
  }, res, () => { nextCalled = true; });
  assert.strictEqual(statusCode, 403);
  assert.strictEqual(nextCalled, false);
});

console.log("\n=======================================================");
console.log(` RÉSULTAT : ${passedTests} / ${totalTests} tests réussis (${Math.round((passedTests / totalTests) * 100)}% SUCCÈS)`);
console.log("=======================================================\n");

if (passedTests !== totalTests) {
  process.exit(1);
}

