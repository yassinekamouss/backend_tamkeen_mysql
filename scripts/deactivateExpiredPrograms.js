const cron = require("node-cron");
const Program = require("../models/Program");

cron.schedule(
  "0 0 * * *",
  async () => {
    try {
      const today = new Date();
      const [affected] = await Program.update(
        { isActive: false },
        {
          where: {
            isActive: true,
            DateFin: { [require("sequelize").Op.lt]: today },
          },
        }
      );

      console.log(
        `⏳ Vérification quotidienne : ${affected} programmes désactivés.`
      );
    } catch (err) {
      console.error("❌ Erreur lors de la désactivation automatique :", err);
    }
  },
  {
    timezone: "Africa/Casablanca",
  }
);
