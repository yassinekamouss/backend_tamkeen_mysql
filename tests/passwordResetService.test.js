const assert = require("assert");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { Op } = require("sequelize");

const {
  GENERIC_FORGOT_MESSAGE,
  INVALID_OR_EXPIRED_TOKEN_MESSAGE,
  RESET_TOKEN_TTL_MS,
  hashResetToken,
  requestClientPasswordReset,
  confirmClientPasswordReset,
  requestAdminPasswordReset,
  confirmAdminPasswordReset,
} = require("../services/passwordResetService");
const {
  getPrimaryFrontendUrl,
  getAdminFrontendPrefix,
} = require("../utils/emailTemplates");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS PASSWORD RESET (CLIENT & ADMIN - #10)");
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

function createInMemoryModel(records) {
  const rows = records.map((r) => {
    const row = { ...r };
    row.save = async () => row;
    return row;
  });

  return {
    rows,
    async findOne({ where }) {
      return (
        rows.find((row) => {
          for (const [key, cond] of Object.entries(where)) {
            if (cond && typeof cond === "object" && Object.prototype.hasOwnProperty.call(cond, Op.gt)) {
              const threshold = cond[Op.gt];
              if (!row[key] || new Date(row[key]).getTime() <= new Date(threshold).getTime()) {
                return false;
              }
            } else if (row[key] !== cond) {
              return false;
            }
          }
          return true;
        }) || null
      );
    },
  };
}

async function runTests() {
  const origFrontendOrigin = process.env.FRONTEND_ORIGIN;
  const origAdminUrlPrefix = process.env.ADMIN_URL_PREFIX;
  const origAdminFrontPrefix = process.env.ADMIN_FRONT_PREFIX;

  try {
    process.env.FRONTEND_ORIGIN = "https://app.example.com/, https://admin.example.com";
    process.env.ADMIN_URL_PREFIX = "/api/custom-admin-portal";
    delete process.env.ADMIN_FRONT_PREFIX;

    test("getPrimaryFrontendUrl et getAdminFrontendPrefix lisent strictement les variables d'env sans fallback hardcodé", () => {
      assert.strictEqual(getPrimaryFrontendUrl(), "https://app.example.com");
      assert.strictEqual(getAdminFrontendPrefix(), "/custom-admin-portal");

      const savedOrigin = process.env.FRONTEND_ORIGIN;
      const savedAdminPrefix = process.env.ADMIN_URL_PREFIX;
      try {
        delete process.env.FRONTEND_ORIGIN;
        assert.throws(() => getPrimaryFrontendUrl(), /FRONTEND_ORIGIN/);
        delete process.env.ADMIN_URL_PREFIX;
        assert.throws(() => getAdminFrontendPrefix(), /ADMIN_URL_PREFIX/);
      } finally {
        process.env.FRONTEND_ORIGIN = savedOrigin;
        process.env.ADMIN_URL_PREFIX = savedAdminPrefix;
      }
    });

    await testAsync("Client : rejette un e-mail vide ou mal formé (ValidationError 400)", async () => {
      const mockUser = createInMemoryModel([]);
      await assert.rejects(
        () => requestClientPasswordReset("pas-un-email", { User: mockUser }),
        (err) => err.statusCode === 400
      );
      await assert.rejects(
        () => requestClientPasswordReset("", { User: mockUser }),
        (err) => err.statusCode === 400
      );
    });

    await testAsync("Client : anti-énumération sur e-mail inconnu ou compte inactif", async () => {
      const sent = [];
      const mockUser = createInMemoryModel([
        {
          id: 2,
          email: "inactif@client.ma",
          isActive: false,
          password_hash: "old",
          reset_password_token_hash: null,
          reset_password_expires_at: null,
        },
      ]);
      const fakeSend = async (...args) => {
        sent.push(args);
        return { success: true };
      };

      const resUnknown = await requestClientPasswordReset("inconnu@client.ma", {
        User: mockUser,
        sendEmail: fakeSend,
      });
      const resInactive = await requestClientPasswordReset("INACTIF@CLIENT.MA", {
        User: mockUser,
        sendEmail: fakeSend,
      });

      assert.strictEqual(resUnknown.message, GENERIC_FORGOT_MESSAGE);
      assert.strictEqual(resInactive.message, GENERIC_FORGOT_MESSAGE);
      assert.strictEqual(resUnknown.dispatched, false);
      assert.strictEqual(resInactive.dispatched, false);
      assert.strictEqual(sent.length, 0);
      assert.strictEqual(mockUser.rows[0].reset_password_token_hash, null);
    });

    await testAsync("Client : stocke uniquement le hash SHA-256 (+60 min) et envoie un lien valide", async () => {
      const sent = [];
      const mockUser = createInMemoryModel([
        {
          id: 10,
          email: "porteur@entreprise.ma",
          applicantType: "morale",
          nomEntreprise: "Atlas Tech SARL",
          isActive: true,
          password_hash: null,
          registrationToken: "ancien-token-invitation",
          reset_password_token_hash: null,
          reset_password_expires_at: null,
        },
      ]);

      const before = Date.now();
      const res = await requestClientPasswordReset("  Porteur@Entreprise.MA ", {
        User: mockUser,
        sendEmail: async (to, subject, html) => {
          sent.push({ to, subject, html });
          return { success: true };
        },
      });
      const after = Date.now();

      assert.strictEqual(res.message, GENERIC_FORGOT_MESSAGE);
      assert.strictEqual(res.dispatched, true);
      assert.strictEqual(sent.length, 1);
      assert.strictEqual(sent[0].to, "porteur@entreprise.ma");

      const match = sent[0].html.match(/https:\/\/app\.example\.com\/reset-password\?token=([a-f0-9]{64})/);
      assert.ok(match, "Le lien client /reset-password?token=... doit figurer dans l'email");
      const rawToken = match[1];

      const savedUser = mockUser.rows[0];
      assert.notStrictEqual(savedUser.reset_password_token_hash, rawToken, "Le jeton brut ne doit jamais être stocké en clair");
      assert.strictEqual(savedUser.reset_password_token_hash, hashResetToken(rawToken));

      const expiresMs = savedUser.reset_password_expires_at.getTime();
      assert.ok(
        expiresMs >= before + RESET_TOKEN_TTL_MS - 1000 && expiresMs <= after + RESET_TOKEN_TTL_MS + 1000,
        "L'expiration doit être fixée à +60 minutes"
      );

      // Rejette un mot de passe trop court
      await assert.rejects(
        () => confirmClientPasswordReset(rawToken, "court7", { User: mockUser }),
        (err) => err.statusCode === 400
      );

      // Accepte la réinitialisation avec un mot de passe valide
      const confirmRes = await confirmClientPasswordReset(rawToken, "NouveauMotDePasse2026!", {
        User: mockUser,
      });
      assert.ok(confirmRes.message.includes("réinitialisé"));
      assert.strictEqual(await bcrypt.compare("NouveauMotDePasse2026!", savedUser.password_hash), true);
      assert.strictEqual(savedUser.reset_password_token_hash, null);
      assert.strictEqual(savedUser.reset_password_expires_at, null);
      assert.strictEqual(savedUser.registrationToken, null, "registrationToken doit être invalidé après reset");

      // Usage unique : une seconde utilisation du même jeton doit échouer
      await assert.rejects(
        () => confirmClientPasswordReset(rawToken, "AutreMotDePasse2026!", { User: mockUser }),
        (err) => err.statusCode === 400 && err.message === INVALID_OR_EXPIRED_TOKEN_MESSAGE
      );
    });

    await testAsync("Client : rejette un jeton expiré ou inconnu", async () => {
      const expiredRawToken = "a".repeat(64);
      const mockUser = createInMemoryModel([
        {
          id: 11,
          email: "expire@entreprise.ma",
          isActive: true,
          password_hash: "old",
          reset_password_token_hash: hashResetToken(expiredRawToken),
          reset_password_expires_at: new Date(Date.now() - 5000),
        },
      ]);

      await assert.rejects(
        () => confirmClientPasswordReset(expiredRawToken, "ValidePassword2026!", { User: mockUser }),
        (err) => err.statusCode === 400 && err.message === INVALID_OR_EXPIRED_TOKEN_MESSAGE
      );

      await assert.rejects(
        () => confirmClientPasswordReset("b".repeat(64), "ValidePassword2026!", { User: mockUser }),
        (err) => err.statusCode === 400 && err.message === INVALID_OR_EXPIRED_TOKEN_MESSAGE
      );
    });

    await testAsync("Admin : anti-énumération + lien obfusqué + reset à usage unique", async () => {
      const sent = [];
      const mockAdmin = createInMemoryModel([
        {
          id: 1,
          email: "admin@tamkeen.ma",
          username: "SuperAdmin",
          role: "Administrateur",
          password: "old_hashed_password",
          reset_password_token_hash: null,
          reset_password_expires_at: null,
        },
      ]);

      const unknownRes = await requestAdminPasswordReset("ghost@tamkeen.ma", {
        Admin: mockAdmin,
        sendEmail: async (to, subject, html) => {
          sent.push({ to, subject, html });
          return { success: true };
        },
      });
      assert.strictEqual(unknownRes.message, GENERIC_FORGOT_MESSAGE);
      assert.strictEqual(unknownRes.dispatched, false);
      assert.strictEqual(sent.length, 0);

      const okRes = await requestAdminPasswordReset("ADMIN@tamkeen.ma", {
        Admin: mockAdmin,
        sendEmail: async (to, subject, html) => {
          sent.push({ to, subject, html });
          return { success: true };
        },
      });
      assert.strictEqual(okRes.message, GENERIC_FORGOT_MESSAGE);
      assert.strictEqual(okRes.dispatched, true);
      assert.strictEqual(sent.length, 1);

      const match = sent[0].html.match(
        /https:\/\/app\.example\.com\/custom-admin-portal\/reset-password\?token=([a-f0-9]{64})/
      );
      assert.ok(match, "Le lien admin doit inclure le préfixe sécurisé");
      const rawToken = match[1];
      assert.strictEqual(mockAdmin.rows[0].reset_password_token_hash, hashResetToken(rawToken));

      await confirmAdminPasswordReset(rawToken, "AdminSecurePass#2026", { Admin: mockAdmin });
      assert.strictEqual(await bcrypt.compare("AdminSecurePass#2026", mockAdmin.rows[0].password), true);
      assert.strictEqual(mockAdmin.rows[0].reset_password_token_hash, null);
      assert.strictEqual(mockAdmin.rows[0].reset_password_expires_at, null);

      // Usage unique garanti côté admin également
      await assert.rejects(
        () => confirmAdminPasswordReset(rawToken, "SecondAdminPass#2026", { Admin: mockAdmin }),
        (err) => err.statusCode === 400
      );
    });

    test("Sécurité câblage : rate-limiter dédié, exclusion des colonnes sensibles et suppression de /:id/reset-password", () => {
      const serverCode = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
      const userCtrlCode = fs.readFileSync(path.join(__dirname, "../controllers/userController.js"), "utf8");
      const authCtrlCode = fs.readFileSync(path.join(__dirname, "../controllers/authController.js"), "utf8");
      const adminRoutesCode = fs.readFileSync(path.join(__dirname, "../routes/adminRoutes.js"), "utf8");
      const adminCtrl = require("../controllers/adminController");

      assert.ok(serverCode.includes('app.use("/api/auth/forgot-password", passwordResetLimiter)'));
      assert.ok(serverCode.includes('app.use("/api/auth/reset-password", passwordResetLimiter)'));
      assert.ok(serverCode.includes('app.use(adminPath + "/forgot-password", passwordResetLimiter)'));
      assert.ok(serverCode.includes('app.use(adminPath + "/reset-password", passwordResetLimiter)'));
      assert.ok(userCtrlCode.includes("reset_password_token_hash"));
      assert.ok(authCtrlCode.includes("reset_password_token_hash"));
      assert.strictEqual(
        adminRoutesCode.includes("/:id/reset-password"),
        false,
        "La route /:id/reset-password permettant à un admin de réinitialiser un autre admin doit être supprimée"
      );
      assert.strictEqual(
        adminCtrl.resetPassword,
        undefined,
        "adminController.resetPassword ne doit plus être exporté"
      );
    });
  } finally {
    process.env.FRONTEND_ORIGIN = origFrontendOrigin;
    process.env.ADMIN_URL_PREFIX = origAdminUrlPrefix;
    if (origAdminFrontPrefix === undefined) {
      delete process.env.ADMIN_FRONT_PREFIX;
    } else {
      process.env.ADMIN_FRONT_PREFIX = origAdminFrontPrefix;
    }
  }

  console.log(`\n=======================================================`);
  console.log(` RÉSULTAT : ${passed} / ${total} tests réussis (${Math.round((passed / total) * 100)}% SUCCÈS)`);
  console.log(`=======================================================\n`);

  if (passed !== total) process.exit(1);
}

runTests();
