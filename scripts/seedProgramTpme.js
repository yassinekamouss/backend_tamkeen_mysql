const { connectDB } = require("../config/db");
const Program = require("../models/Program");

/**
 * Script de peuplement du Programme officiel CRI Procédure 1029 :
 * "Dispositif de soutien spécifique aux TPME" (Charte de l'Investissement)
 * Réf : https://www.cri-invest.ma/procedures/1029
 * Loi-cadre n° 03-22 & Décret n° 2.25.342
 */
async function seedTpmeProgram() {
  try {
    await connectDB();
    await Program.sync({ alter: false });

    const programData = {
      name: {
        fr: "Dispositif de soutien spécifique aux TPME (Charte de l'Investissement)",
        ar: "نظام الدعم الخاص بالمقاولات الصغيرة جدا والصغرى والمتوسطة (ميثاق الاستثمار)",
      },
      description: {
        fr: "Dispositif étatique prévu par la Loi-cadre 03-22 et le Décret 2.25.342. Octroi de primes à l'investissement (prime territoriale jusqu'à 15%, prime emploi jusqu'à 10%, prime activité prioritaire de 10%) pour les projets d'investissement entre 1M et 50M MAD portés par des TPME (CA <= 50M MAD).",
        ar: "نظام الدعم الخاص بالاستثمار لفائدة المقاولات الصغيرة جدا والصغرى والمتوسطة في إطار ميثاق الاستثمار الجديد (القانون الإطار 03-22 والمرسوم 2.25.342). منح مالية تصل إلى 30% من مبلغ الاستثمار الإجمالي.",
      },
      isActive: true,
      DateDebut: new Date("2026-01-01"),
      DateFin: null,
      link: "https://www.cri-invest.ma/procedures/1029",
      hero: {
        isHero: true,
        badge: "Programme Phare 2026",
        image: "",
      },
      has_volets: true,
      criteres: {
        combinator: "and",
        rules: [
          {
            field: "type_applicant",
            operator: "=",
            value: "morale",
          },
          {
            field: "chiffre_affaires",
            operator: "<=",
            value: 50000000,
          },
        ],
      },
      math_config: {
        cnss_rate: 1.2109,
        plafond_global_prime: 0.30,
        primes: {
          territoriale_zone_a: 0.10,
          territoriale_zone_b: 0.15,
          sectorielle: 0.10,
          emploi_min: 0.05,
          emploi_mid: 0.07,
          emploi_max: 0.10,
        },
        profils_croissance: {
          STANDARD: [0.20, 0.70, 0.85, 1.0, 1.0, 1.0],
          PRUDENT: [0.15, 0.50, 0.75, 0.90, 1.0, 1.0],
          RAPIDE: [0.40, 0.80, 1.0, 1.0, 1.0, 1.0],
        },
      },
    };

    // Chercher si le programme existe déjà
    const existing = await Program.findOne();
    if (existing) {
      await existing.update(programData);
      console.log(`✅ Programme mis à jour avec succès (ID: ${existing.id}) : ${programData.name.fr}`);
    } else {
      const created = await Program.create(programData);
      console.log(`✅ Nouveau programme créé avec succès (ID: ${created.id}) : ${programData.name.fr}`);
    }

    process.exit(0);
  } catch (error) {
    console.error("❌ Erreur lors de l'insertion du programme TPME :", error);
    process.exit(1);
  }
}

seedTpmeProgram();
