const express = require("express");
const router = express.Router();
const News = require("../models/News");
const Program = require("../models/Program");

const getBaseUrl = () => {
  const envUrl = process.env.FRONTEND_ORIGIN || process.env.SITE_URL || process.env.PUBLIC_URL;
  if (envUrl) return envUrl.replace(/\/$/, "");
  return "https://masubvention.ma";
};

function formatXmlDate(date) {
  if (!date) return new Date().toISOString().split("T")[0];
  try {
    return new Date(date).toISOString().split("T")[0];
  } catch (e) {
    return new Date().toISOString().split("T")[0];
  }
}

function escapeXml(unsafe) {
  if (!unsafe) return "";
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

router.get("/", async (req, res) => {
  const BASE_URL = getBaseUrl();
  try {
    const todayStr = formatXmlDate(new Date());

    // Fetch published news
    const newsList = await News.findAll({
      where: { published: true },
      attributes: ["id", "slug", "updatedAt", "publishedAt"],
      order: [["publishedAt", "DESC"]],
    });

    // Fetch active programs
    const activePrograms = await Program.findAll({
      where: { isActive: true },
      attributes: ["id", "updatedAt", "DateDebut"],
    });

    let latestProgramMod = todayStr;
    if (activePrograms.length > 0) {
      const dates = activePrograms.map((p) => new Date(p.updatedAt || p.DateDebut).getTime());
      const maxDate = new Date(Math.max(...dates));
      latestProgramMod = formatXmlDate(maxDate);
    }

    let latestNewsMod = todayStr;
    if (newsList.length > 0) {
      const dates = newsList.map((n) => new Date(n.updatedAt || n.publishedAt).getTime());
      const maxDate = new Date(Math.max(...dates));
      latestNewsMod = formatXmlDate(maxDate);
    }

    // Static pages configuration
    const staticPages = [
      { loc: "/", lastmod: todayStr, changefreq: "daily", priority: "1.0", altFr: "/fr", altAr: "/ar" },
      { loc: "/fr", lastmod: todayStr, changefreq: "daily", priority: "0.9", altFr: "/fr", altAr: "/ar" },
      { loc: "/ar", lastmod: todayStr, changefreq: "daily", priority: "0.9", altFr: "/fr", altAr: "/ar" },
      { loc: "/programs", lastmod: latestProgramMod, changefreq: "daily", priority: "0.9", altFr: "/fr/programs", altAr: "/ar/programs" },
      { loc: "/fr/programs", lastmod: latestProgramMod, changefreq: "daily", priority: "0.8", altFr: "/fr/programs", altAr: "/ar/programs" },
      { loc: "/ar/programs", lastmod: latestProgramMod, changefreq: "daily", priority: "0.8", altFr: "/fr/programs", altAr: "/ar/programs" },
      { loc: "/news", lastmod: latestNewsMod, changefreq: "daily", priority: "0.8", altFr: "/fr/news", altAr: "/ar/news" },
      { loc: "/fr/news", lastmod: latestNewsMod, changefreq: "daily", priority: "0.8", altFr: "/fr/news", altAr: "/ar/news" },
      { loc: "/ar/news", lastmod: latestNewsMod, changefreq: "daily", priority: "0.8", altFr: "/fr/news", altAr: "/ar/news" },
      { loc: "/about", lastmod: todayStr, changefreq: "monthly", priority: "0.7", altFr: "/fr/about", altAr: "/ar/about" },
      { loc: "/fr/about", lastmod: todayStr, changefreq: "monthly", priority: "0.6", altFr: "/fr/about", altAr: "/ar/about" },
      { loc: "/ar/about", lastmod: todayStr, changefreq: "monthly", priority: "0.6", altFr: "/fr/about", altAr: "/ar/about" },
      { loc: "/faq", lastmod: todayStr, changefreq: "monthly", priority: "0.7", altFr: "/fr/faq", altAr: "/ar/faq" },
      { loc: "/fr/faq", lastmod: todayStr, changefreq: "monthly", priority: "0.6", altFr: "/fr/faq", altAr: "/ar/faq" },
      { loc: "/ar/faq", lastmod: todayStr, changefreq: "monthly", priority: "0.6", altFr: "/fr/faq", altAr: "/ar/faq" },
      { loc: "/privacy", lastmod: todayStr, changefreq: "yearly", priority: "0.3", altFr: "/fr/privacy", altAr: "/ar/privacy" },
      { loc: "/fr/privacy", lastmod: todayStr, changefreq: "yearly", priority: "0.3", altFr: "/fr/privacy", altAr: "/ar/privacy" },
      { loc: "/ar/privacy", lastmod: todayStr, changefreq: "yearly", priority: "0.3", altFr: "/fr/privacy", altAr: "/ar/privacy" },
    ];

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n`;

    // Render Static Pages
    staticPages.forEach((page) => {
      xml += `  <url>\n`;
      xml += `    <loc>${escapeXml(BASE_URL + page.loc)}</loc>\n`;
      xml += `    <lastmod>${page.lastmod}</lastmod>\n`;
      xml += `    <changefreq>${page.changefreq}</changefreq>\n`;
      xml += `    <priority>${page.priority}</priority>\n`;
      xml += `    <xhtml:link rel="alternate" hreflang="fr-MA" href="${escapeXml(BASE_URL + page.altFr)}"/>\n`;
      xml += `    <xhtml:link rel="alternate" hreflang="ar-MA" href="${escapeXml(BASE_URL + page.altAr)}"/>\n`;
      xml += `  </url>\n`;
    });

    // Render Dynamic News Articles
    newsList.forEach((item) => {
      const identifier = item.slug || item.id;
      const lastModDate = formatXmlDate(item.updatedAt || item.publishedAt);

      const paths = [
        { path: `/news/${identifier}`, priority: "0.8" },
        { path: `/fr/news/${identifier}`, priority: "0.7" },
        { path: `/ar/news/${identifier}`, priority: "0.7" },
      ];

      paths.forEach(({ path, priority }) => {
        xml += `  <url>\n`;
        xml += `    <loc>${escapeXml(BASE_URL + path)}</loc>\n`;
        xml += `    <lastmod>${lastModDate}</lastmod>\n`;
        xml += `    <changefreq>weekly</changefreq>\n`;
        xml += `    <priority>${priority}</priority>\n`;
        xml += `    <xhtml:link rel="alternate" hreflang="fr-MA" href="${escapeXml(BASE_URL + `/fr/news/${identifier}`)}"/>\n`;
        xml += `    <xhtml:link rel="alternate" hreflang="ar-MA" href="${escapeXml(BASE_URL + `/ar/news/${identifier}`)}"/>\n`;
        xml += `  </url>\n`;
      });
    });

    xml += `</urlset>`;

    res.header("Content-Type", "application/xml");
    res.send(xml);
  } catch (error) {
    console.error("Error generating sitemap:", error);
    res.status(500).send("Error generating sitemap");
  }
});

module.exports = router;
