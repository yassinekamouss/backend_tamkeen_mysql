const dotenv = require("dotenv");
dotenv.config();

// F1: Validation immédiate de la configuration de sécurité au chargement du module en production
function assertSecurityConfig() {
  if (process.env.NODE_ENV === "production") {
    const secret = process.env.JWT_SECRET;
    if (
      !secret ||
      !secret.trim() ||
      secret === "default_secret" ||
      secret === "secret"
    ) {
      const msg = "FATAL: JWT_SECRET environment variable is missing or insecure in production mode.";
      console.error(msg);
      throw new Error(msg);
    }
  }
}

// Déclenchement immédiat au top-level : avorte immédiatement si production sans secret valide
if (process.env.NODE_ENV === "production") {
  assertSecurityConfig();
}

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const { sequelize, connectDB } = require("./config/db");
require("./models/associations");
require("./models/Admin");
require("./models/User");
require("./models/Personne");
require("./models/Program");
require("./models/TestElegibilite");
require("./models/News");
require("./models/Activity");
require("./models/Partenaires");
require("./models/AgentConversation");
require("./models/DossierRequest");
require("./models/RequestMessage");
const Admin = require("./models/Admin");
const cookieParser = require("cookie-parser");
const cookie = require("cookie");

const path = require("path");
const app = express();


if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

const allowedOrigins = process.env.FRONTEND_ORIGIN
  ? process.env.FRONTEND_ORIGIN.split(",").map((s) => s.trim())
  : ["https://www.masubvention.ma"];

// F4: Activation et configuration stricte de Helmet adaptée au reverse proxy Nginx et à l'API
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginEmbedderPolicy: false,
    frameguard: { action: "deny" },
    hidePoweredBy: true,
    xContentTypeOptions: true,
    contentSecurityPolicy: false,
    hsts:
      process.env.NODE_ENV === "production"
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
  })
);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(
  express.json({
    limit: "10mb",
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

app.use(cookieParser());


const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 300 : 3000,
  message: {
    error: "Trop de requêtes envoyées depuis cette IP, veuillez réessayer plus tard.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(generalLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 10 : 1000,
  message: {
    error: "Trop de tentatives de connexion, veuillez réessayer plus tard.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "production" ? 5 : 100,
  message: {
    success: false,
    message: "Trop de demandes de réinitialisation. Veuillez réessayer dans 15 minutes.",
    error: "Trop de demandes de réinitialisation. Veuillez réessayer dans 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});


// 3. SERVICE DES ASSETS PUBLICS UNIQUEMENT
const uploadsBaseDir = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.join(__dirname, "uploads");

// Support direct (/uploads/...) et via préfixe API (/api/uploads/...)
app.use(["/uploads/news", "/api/uploads/news"], express.static(path.join(uploadsBaseDir, "news")));
app.use(["/uploads/partenaires", "/api/uploads/partenaires"], express.static(path.join(uploadsBaseDir, "partenaires")));
app.use(["/uploads/programs", "/api/uploads/programs"], express.static(path.join(uploadsBaseDir, "programs")));

// Protection et routage des accès directs aux fichiers privés (dossiers & reports)
const authMiddleware = require("./middlewares/authMiddleware");
const documentController = require("./controllers/documentController");

app.get(
  ["/uploads/dossiers/:dossierId/:filename", "/api/uploads/dossiers/:dossierId/:filename"],
  authMiddleware,
  documentController.downloadDossierFile
);
app.get(
  ["/uploads/reports/:filename", "/api/uploads/reports/:filename"],
  authMiddleware,
  documentController.downloadReportFile
);


// 4. ROUTE RACINE : REDIRECTION (Plus professionnel que le texte brut)
app.get("/", (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.redirect("https://masubvention.ma");
  }

  res.json({ message: "API locale en cours d'exécution 🚀" });
});;

// Import middlewares & routes
const botMetaMiddleware = require("./middlewares/botMetaMiddleware");
const sitemapRoutes = require("./routes/sitemapRoutes");
const testRoutes = require("./routes/testRoutes");
const adminRoutes = require("./routes/adminRoutes");
const programRoutes = require("./routes/programRoutes");
const userRoutes = require("./routes/userRoutes");
const statsRoutes = require("./routes/statsRoutes");
const newsRoutes = require("./routes/newsRoutes");
const activityRoutes = require("./routes/activityRoutes");
const partenairesRoutes = require("./routes/partenairesRoutes");
const clientAuthRoutes = require("./routes/clientAuthRoutes");
const authRoutes = require("./routes/authRoutes");
const dossierRoutes = require("./routes/documentRoutes");
const adminDossierRoutes = require("./routes/adminDossierRoutes");
const documentTypeRoutes = require("./routes/documentTypeRoutes");
const adminDocumentTypeRoutes = require("./routes/adminDocumentTypeRoutes");
const internalRoutes = require("./routes/internalRoutes");

// 5. BOT META MIDDLEWARE FOR SOCIAL PREVIEWS
app.use(botMetaMiddleware);

// 6. SITEMAP ENDPOINTS
app.use("/sitemap.xml", sitemapRoutes);
app.use("/api/sitemap.xml", sitemapRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.json({ ok: true, uptime: process.uptime() });
});

// path vers admin dashboard
const adminPath = process.env.ADMIN_URL_PREFIX || "/api/admin";

// Routes API
app.use("/api/auth/forgot-password", passwordResetLimiter);
app.use("/api/auth/reset-password", passwordResetLimiter);
app.use("/api/auth", authRoutes);
app.use("/api/dossiers", dossierRoutes);
app.use("/api/documents", dossierRoutes);
app.use("/api/test", testRoutes);
app.use("/api/programs", programRoutes);
app.use("/api/document-types", documentTypeRoutes);
app.use(adminPath + "/login", authLimiter);
app.use(adminPath + "/forgot-password", passwordResetLimiter);
app.use(adminPath + "/reset-password", passwordResetLimiter);
app.use(adminPath, adminRoutes);
app.use("/api/users", userRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/news", newsRoutes);
app.use("/api/partenaires", partenairesRoutes);
app.use("/api/client-auth/forgot-password", passwordResetLimiter);
app.use("/api/client-auth/reset-password", passwordResetLimiter);
app.use("/api/client-auth", clientAuthRoutes);
app.use("/api/internal", internalRoutes);

// Support des routes admin de dossier (/api/admin/dossiers)
app.use(adminPath + "/dossiers", adminDossierRoutes);
app.use("/api/admin/dossiers", adminDossierRoutes);

// Supporter aussi les routes admin attendues par le frontend (/api/admin/news)
app.use(adminPath + "/news", newsRoutes);
app.use(adminPath + "/document-types", adminDocumentTypeRoutes);
app.use("/api/admin/document-types", adminDocumentTypeRoutes);
// Admin activity feed
app.use(adminPath + "/activity", activityRoutes);

// Unknown API routes -> structured 404 (must stay after every route)
const { NotFoundError } = require("./utils/customErrors");
app.use("/api", (req, res, next) => {
  next(new NotFoundError(`Route introuvable : ${req.method} ${req.originalUrl}`));
});

// Centralized error handler (must be the last middleware)
const errorHandler = require("./middlewares/errorHandler");
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

// Create HTTP server and attach Socket.IO
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

// Socket auth for admins
io.use(async (socket, next) => {
  try {
    const cookies = socket.handshake.headers.cookie
      ? cookie.parse(socket.handshake.headers.cookie)
      : {};

    const token = cookies.adminToken;

    if (!token) return next(new Error("unauthorized"));

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const admin = await Admin.findByPk(decoded.id, {
      attributes: ["id", "role"],
    });
    if (!admin) return next(new Error("unauthorized"));

    socket.data.admin = { id: String(admin.id), role: admin.role };
    next();
  } catch (e) {
    return next(new Error("unauthorized"));
  }
});

io.on("connection", (socket) => {
  // Join admins room
  socket.join("admins");
});

// Expose io to routes/controllers
app.set("io", io);

async function startServer() {
  try {
    assertSecurityConfig();
    await connectDB(); // 1. Connexion

    // 2. Synchronisation (MODIFIÉ)
    await sequelize.sync({ alter: false });
    console.log("✅ Toutes les tables ont été synchronisées.");

    // 3. Démarrage du moteur de file d'attente persistante (Transactional Outbox)
    const jobQueueEngine = require("./services/queue/jobQueueEngine");
    jobQueueEngine.start({ io });

    require("./scripts/deactivateExpiredPrograms");
    server.listen(PORT, () => {
      // 4. Démarrage
      console.log(`Server running on PORT: ${PORT}`);
    });
  } catch (error) {
    console.error(
      "Échec de connexion ou synchronisation DB, serveur non démarré",
      error
    );
    process.exit(1);
  }
}

// ==========================================
// PROCESS-LEVEL EXCEPTION SAFETY NET & SHUTDOWN
// ==========================================

function gracefulShutdown(signal) {
  console.warn(`[SHUTDOWN] Signal ${signal} reçu. Fermeture ordonnée en cours...`);
  server.close(async () => {
    console.log("[SHUTDOWN] Serveur HTTP fermé aux nouvelles requêtes.");
    try {
      const jobQueueEngine = require("./services/queue/jobQueueEngine");
      await jobQueueEngine.stop(8000);
      console.log("[SHUTDOWN] JobQueueEngine arrêté proprement.");
    } catch (qErr) {
      console.error("[SHUTDOWN] Erreur lors de l'arrêt de JobQueueEngine:", qErr);
    }

    try {
      await sequelize.close();
      console.log("[SHUTDOWN] Pool MySQL fermé avec succès.");
      process.exit(signal === "uncaughtException" ? 1 : 0);
    } catch (dbErr) {
      console.error("[SHUTDOWN] Erreur lors de la fermeture MySQL:", dbErr);
      process.exit(1);
    }
  });

  // Forcer l'arrêt si les connexions mettent plus de 10 secondes à se terminer
  setTimeout(() => {
    console.error("[SHUTDOWN] Délai d'arrêt propre dépassé (10s), terminaison forcée.");
    process.exit(1);
  }, 10000).unref();
}

process.on("unhandledRejection", (reason, promise) => {
  console.error("[SAFETY] Rejet asynchrone non intercepté détecté:", {
    reason: reason instanceof Error ? reason.stack || reason.message : reason,
    promise,
  });
  // Ne pas tuer le serveur immédiatement pour un rejet de tâche de fond, mais loguer l'anomalie
});

process.on("uncaughtException", (error) => {
  console.error("[FATAL] Exception non interceptée dans le processus Node:", error);
  gracefulShutdown("uncaughtException");
});

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));

if (require.main === module) {
  startServer();
}

module.exports = { app, server, startServer, assertSecurityConfig };