const { connectDB } = require("../config/db");
const DocumentType = require("../models/DocumentType");

const initialTypes = [
  { name: "Attestation de Régularité Fiscale", is_active: true },
  { name: "Registre de Commerce (RC)", is_active: true },
  { name: "Attestation d'Affiliation CNSS", is_active: true },
  { name: "Relevé d'identité bancaire (RIB)", is_active: true },
  { name: "Modèle word (hypothèses financières et description du projet)", is_active: true },
  { name: "Plan d'affaires / Business Plan", is_active: true },
  { name: "Contrat de bail ou titre foncier", is_active: true },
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
