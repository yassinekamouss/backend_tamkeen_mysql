require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { connectDB } = require("../config/db");
const News = require("../models/News");

async function run() {
  try {
    await connectDB();
    const file = path.join(__dirname, "..", "news_data.json");
    const raw = fs.readFileSync(file, "utf8");
    const items = JSON.parse(raw);

    // Normaliser les documents pour correspondre au schéma
    const docs = items.map((n) => ({
      // id sera auto-incrémenté si non fourni
      title: n.title,
      excerpt: n.excerpt,
      content: n.content,
      image: n.image || "",
      category: n.category,
      author: n.author,
      featured: !!n.featured,
      externalUrl: n.externalUrl || "",
      publishedAt: n.publishedAt ? new Date(n.publishedAt) : new Date(),
      slug: n.slug,
      published: n.published !== false,
    }));

    // Upsert by slug or title (manual for MySQL)
    let inserted = 0;
    for (const d of docs) {
      const where = d.slug ? { slug: d.slug } : { title: d.title };
      const existing = await News.findOne({ where });
      if (existing) {
        await News.update(d, { where });
        inserted += 1;
      } else {
        await News.create(d);
        inserted += 1;
      }
    }

    console.log(`Seed terminé: ${inserted} enregistrements traités.`);
    process.exit(0);
  } catch (err) {
    console.error("Seed échoué:", err);
    process.exit(1);
  }
}

run();
