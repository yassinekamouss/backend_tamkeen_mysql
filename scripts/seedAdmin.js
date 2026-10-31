const bcrypt = require("bcryptjs");
const { connectDB, sequelize } = require("../config/db");
const Admin = require("../models/Admin");
const User = require("../models/User");

async function seedAdminAndUser() {
  try {
    await connectDB();
    await sequelize.sync({ alter: false });

    // 1. Seed Admin
    const adminEmail = "admin@tamkeen.ma";
    const existingAdmin = await Admin.findOne({ where: { email: adminEmail } });

    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash("Admin123!", 10);
      await Admin.create({
        email: adminEmail,
        username: "admin",
        password: hashedPassword,
        role: "Administrateur",
      });
      console.log(`✅ Compte Administrateur créé: ${adminEmail} / Admin123!`);
    } else {
      console.log(`ℹ️ Compte Administrateur déjà présent: ${adminEmail}`);
    }

    // 2. Seed Client User
    const clientEmail = "client@tamkeen.ma";
    const existingClient = await User.findOne({ where: { email: clientEmail } });

    if (!existingClient) {
      const hashedUserPass = await bcrypt.hash("User123!", 10);
      await User.create({
        email: clientEmail,
        password_hash: hashedUserPass,
        role: "CLIENT",
        applicantType: "morale",
        nom: "Dupont",
        prenom: "Jean",
        nomEntreprise: "Tamkeen Demo SARL",
        telephones: ["+212600000000"],
        isActive: true,
      });
      console.log(`✅ Compte Client créé: ${clientEmail} / User123!`);
    } else {
      console.log(`ℹ️ Compte Client déjà présent: ${clientEmail}`);
    }

    process.exit(0);
  } catch (error) {
    console.error("❌ Erreur seeding admin/user:", error);
    process.exit(1);
  }
}

seedAdminAndUser();
