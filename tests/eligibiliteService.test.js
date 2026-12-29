const assert = require("assert");
const {
  normalizeIdentityText,
  verifierInfosIdentiques,
  gererUserExistant,
} = require("../services/eligibiliteService");

console.log("\n=======================================================");
console.log(" DÉBUT DES TESTS IDENTITÉ & MULTI-TESTS ÉLIGIBILITÉ (#4)");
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
  test("normalizeIdentityText normalise la casse, les espaces en bordure et les espaces multiples", () => {
    assert.strictEqual(normalizeIdentityText("  Atlas   Tech SARL "), "atlas tech sarl");
    assert.strictEqual(normalizeIdentityText(null), "");
    assert.strictEqual(normalizeIdentityText(undefined), "");
  });

  test("verifierInfosIdentiques accepte la même entreprise malgré casse/espaces différents", () => {
    const user = { applicantType: "morale", nomEntreprise: "Atlas Tech SARL" };
    assert.strictEqual(
      verifierInfosIdentiques(user, {
        applicantType: "morale",
        nomEntreprise: "  atlas   tech sarl ",
      }),
      true
    );
  });

  test("verifierInfosIdentiques bloque un autre nom d'entreprise ou changement physique/morale", () => {
    const user = { applicantType: "morale", nomEntreprise: "Atlas Tech SARL" };
    assert.strictEqual(
      verifierInfosIdentiques(user, {
        applicantType: "morale",
        nomEntreprise: "Beta Industrie SARL",
      }),
      false
    );
    assert.strictEqual(
      verifierInfosIdentiques(user, {
        applicantType: "physique",
        nom: "Alami",
        prenom: "Youssef",
        sexe: "Homme",
      }),
      false
    );
  });

  test("verifierInfosIdentiques accepte la même personne physique malgré casse/espaces", () => {
    const user = {
      applicantType: "physique",
      nom: "El Alami",
      prenom: "Salma",
      sexe: "Femme",
    };
    assert.strictEqual(
      verifierInfosIdentiques(user, {
        applicantType: "physique",
        nom: " el  alami ",
        prenom: "SALMA",
        sexe: "femme",
      }),
      true
    );
  });

  await testAsync("gererUserExistant bloque un changement de nom d'entreprise sans muter l'utilisateur", async () => {
    let saved = false;
    const user = {
      id: 1,
      applicantType: "morale",
      nomEntreprise: "Atlas Tech SARL",
      telephones: ["+212600000001"],
      save: async () => {
        saved = true;
      },
    };

    await assert.rejects(
      () =>
        gererUserExistant(
          user,
          {
            applicantType: "morale",
            nomEntreprise: "Autre Entreprise SARL",
            telephone: "+212699999999",
          },
          null
        ),
      /email est déjà utilisé/i
    );
    assert.strictEqual(saved, false);
    assert.deepStrictEqual(user.telephones, ["+212600000001"]);
  });

  await testAsync("gererUserExistant autorise un nouveau test pour la même entreprise (casse différente) et ajoute le nouveau téléphone", async () => {
    let saveCalls = 0;
    const user = {
      id: 2,
      applicantType: "morale",
      nomEntreprise: "Atlas Tech SARL",
      telephones: ["+212600000001"],
      save: async () => {
        saveCalls++;
      },
    };

    const result = await gererUserExistant(
      user,
      {
        applicantType: "morale",
        nomEntreprise: "  atlas tech sarl ",
        telephone: "+212600000002",
      },
      null
    );

    assert.strictEqual(result.id, 2);
    assert.strictEqual(saveCalls, 1);
    assert.deepStrictEqual(user.telephones, ["+212600000001", "+212600000002"]);
  });

  console.log(`\n=======================================================`);
  console.log(` RÉSULTAT : ${passed} / ${total} tests réussis (${Math.round((passed / total) * 100)}% SUCCÈS)`);
  console.log(`=======================================================\n`);

  if (passed !== total) process.exit(1);
}

runTests();
