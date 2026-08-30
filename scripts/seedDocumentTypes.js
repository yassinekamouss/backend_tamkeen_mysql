const { connectDB } = require("../config/db");
const DocumentType = require("../models/DocumentType");

const initialTypes = [
  { name: "L’attestation de régularité fiscal", is_active: true },
  { name: "Le RC", is_active: true },
  { name: "L’attestation d’affiliation CNSS", is_active: true },
  { name: "Modèle word (hypothèses financières et description du projet)", is_active: true },
];

async function seed() {
  try {
    await connectDB();
    // Synchroniser la table explicitement pour être sûr qu'elle existe avant l'insertion
    await DocumentType.sync({ alter: true });
    
    for (const type of initialTypes) {
      const existing = await DocumentType.findOne({ where: { name: type.name } });
      if (!existing) {
        await DocumentType.create(type);
        console.log(`[SEED] Ajouté : ${type.name}`);
      } else {
        console.log(`[SEED] Déjà existant : ${type.name}`);
      }
    }
    console.log("Seeding terminé avec succès.");
    process.exit(0);
  } catch (error) {
    console.error("Erreur lors du seeding :", error);
    process.exit(1);
  }
}

seed();
