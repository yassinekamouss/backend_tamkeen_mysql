const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
// 1. IMPORT DU RATE LIMITER
// const rateLimit = require("express-rate-limit");
const { sequelize, connectDB } = require("./config/db");
require("./models/associations");
require("./models/Admin");
require("./models/Personne");
require("./models/Program");
require("./models/TestElegibilite");
require("./models/News");
require("./models/Activity");
require("./models/Partenaires");
require("./models/AgentConversation");
const Admin = require("./models/Admin");
const cookieParser = require("cookie-parser");
const cookie = require("cookie");

const path = require("path");
const app = express();


// 2. CONFIGURATION CRITIQUE POUR CPANEL
// Indispensable car Node.js est derrière Nginx/Apache sur cPanel.
// Sans ça, le rate limit voit l'IP du serveur (127.0.0.1) au lieu de celle du visiteur.
app.set('trust proxy', 1); // <--- AJOUT

// Middlewares
app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "https://www.masubvention.ma" || "http://localhost:5173",
    credentials: true,
  })
);
app.use(express.json());
app.use(cookieParser());


// 3. CONFIGURATION ET APPLICATION DU RATE LIMITER
// const limiter = rateLimit({
//   windowMs: 15 * 60 * 1000, // 15 minutes
//   max: 300, // J'ai mis 300 requêtes par 15min (plus large pour une app active)
//   message: {
//     error: "Trop de requêtes envoyées depuis cette IP, veuillez réessayer plus tard."
//   },
//   standardHeaders: true, // Retourne l'info dans les headers RateLimit-*
//   legacyHeaders: false, // Désactive les headers X-RateLimit-*
// });

// // Appliquer le limiteur à toutes les routes
// app.use(limiter); // <--- AJOUT


if (process.env.NODE_ENV === "production") {
  app.use("/uploads", express.static(path.join(__dirname, "../../public_html/uploads")));
} else {
  app.use("/uploads", express.static(path.join(__dirname, "uploads")));
}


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
app.use("/api/test", testRoutes);
app.use("/api/programs", programRoutes);
app.use(adminPath, adminRoutes);
app.use("/api/users", userRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/news", newsRoutes);
app.use("/api/partenaires", partenairesRoutes);

app.get("/debug-env", (req, res) => {
  res.json({ NODE_ENV: process.env.NODE_ENV });
});

// Supporter aussi les routes admin attendues par le frontend (/api/admin/news)
app.use(adminPath + "/news", newsRoutes);
// Admin activity feed
app.use(adminPath + "/activity", activityRoutes);

const PORT = process.env.PORT || 5000;

// Create HTTP server and attach Socket.IO
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin:
      process.env.FRONTEND_ORIGIN && process.env.FRONTEND_ORIGIN.split(","),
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
    await connectDB(); // 1. Connexion

    // 2. Synchronisation (MODIFIÉ)
    await sequelize.sync({ alter: false });
    // await sequelize.sync({ force: true });
    console.log("✅ Toutes les tables ont été synchronisées.");

    require("./scripts/deactivateExpiredPrograms"); // 3. Scripts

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

startServer();