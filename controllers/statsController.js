const { Op, fn, col } = require("sequelize");
const Program = require("../models/Program");
const Personne = require("../models/Personne");
const TestElegibilite = require("../models/TestElegibilite");
const asyncHandler = require("../utils/asyncHandler");

exports.getAdminStats = asyncHandler(async (req, res) => {
  const [totalUsers, totalPrograms, activePrograms, totalTests] =
    await Promise.all([
      Personne.count(),
      Program.count(),
      Program.count({ where: { isActive: true } }),
      TestElegibilite.count(),
    ]);

  const since = new Date();
  since.setDate(since.getDate() - 7);

  const [newUsers7d, tests7d] = await Promise.all([
    Personne.count({ where: { createdAt: { [Op.gte]: since } } }),
    TestElegibilite.count({ where: { createdAt: { [Op.gte]: since } } }),
  ]);

  const topSectorsRaw = await TestElegibilite.findAll({
    attributes: [[fn("COUNT", col("id")), "count"], "secteurTravail"],
    group: ["secteurTravail"],
    order: [[fn("COUNT", col("id")), "DESC"]],
    limit: 5,
  });
  const topSectors = topSectorsRaw.map((r) => ({
    _id: r.get("secteurTravail"),
    count: parseInt(r.get("count"), 10),
  }));

  const activeByRegionRaw = await TestElegibilite.findAll({
    attributes: [[fn("COUNT", col("id")), "count"], "region"],
    group: ["region"],
    order: [[fn("COUNT", col("id")), "DESC"]],
    limit: 5,
  });
  const activeByRegion = activeByRegionRaw.map((r) => ({
    _id: r.get("region"),
    count: parseInt(r.get("count"), 10),
  }));

  return res.json({
    success: true,
    totals: { totalUsers, totalPrograms, activePrograms, totalTests },
    last7d: { newUsers: newUsers7d, tests: tests7d },
    topSectors,
    activeByRegion,
  });
});
