const News = require("../models/News");
const { Op } = require("sequelize");

const SOCIAL_BOT_REGEX = /facebookexternalhit|LinkedInBot|Twitterbot|WhatsApp|Slackbot|TelegramBot|Discordbot|Pinterest|SkypeUriPreview/i;

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Express middleware to intercept social media bots and render pre-rendered HTML metadata
 * for dynamic pages (e.g., News articles).
 */
const botMetaMiddleware = async (req, res, next) => {
  const userAgent = req.headers["user-agent"] || "";

  if (!SOCIAL_BOT_REGEX.test(userAgent)) {
    return next();
  }

  // Match news detail routes: /news/:slugOrId, /fr/news/:slugOrId, /ar/news/:slugOrId
  const newsMatch = req.path.match(/^\/(?:(fr|ar)\/)?news\/([^/]+)$/);

  if (!newsMatch) {
    return next();
  }

  const lang = newsMatch[1] || "fr";
  const slugOrId = newsMatch[2];

  try {
    const isId = !isNaN(Number(slugOrId));
    const whereClause = isId ? { id: Number(slugOrId) } : { slug: slugOrId };

    const article = await News.findOne({ where: whereClause });

    if (!article) {
      return next();
    }

    const titleRaw = article.title ? (article.title[lang] || article.title.fr || article.title.ar || "") : "";
    const title = escapeHtml(titleRaw);

    const contentRaw = article.excerpt
      ? (article.excerpt[lang] || article.excerpt.fr || article.excerpt.ar || "")
      : article.content
      ? (article.content[lang] || article.content.fr || article.content.ar || "")
      : "";
    const description = escapeHtml(contentRaw.substring(0, 160).replace(/\s+/g, " ").trim());

    const rawDomain = process.env.FRONTEND_ORIGIN || process.env.SITE_URL || process.env.PUBLIC_URL || "https://masubvention.ma";
    const frontendDomain = rawDomain.replace(/\/$/, "");
    const canonicalUrl = `${frontendDomain}${req.path}`;

    let imageUrl = `${frontendDomain}/image_logo.webp`;
    if (article.image) {
      imageUrl = article.image.startsWith("http")
        ? article.image
        : `${frontendDomain}/uploads/news/${article.image}`;
    }

    const html = `<!DOCTYPE html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Tamkeen</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${canonicalUrl}">
  
  <!-- Open Graph -->
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="MaSubvention">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:title" content="${title} | Tamkeen">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${imageUrl}">
  <meta property="og:locale" content="${lang === "ar" ? "ar_MA" : "fr_FR"}">
  
  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title} | Tamkeen">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${imageUrl}">
</head>
<body>
  <h1>${title}</h1>
  <p>${description}</p>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(html);
  } catch (error) {
    console.error("Error in botMetaMiddleware:", error);
    return next();
  }
};

module.exports = botMetaMiddleware;
