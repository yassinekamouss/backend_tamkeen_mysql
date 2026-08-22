# AGENTS.md — Backend (Tamkeen / masubvention.ma)

> Guide de contexte et règles d'exécution pour les agents IA intervenant sur le backend Express.js.

---

## 1. Vue d'Ensemble & Métier
Ce dépôt est l'API backend de la plateforme d'éligibilité aux subventions et aides au Maroc (**masubvention.ma**).
- **Objectif principal** : Évaluer l'éligibilité des porteurs de projets aux programmes de financement via un moteur de règles (`Program.criteres`), gérer le catalogue des programmes et fournir un tableau de bord d'administration temps réel.
- **Déploiement cible** : Serveur VPS unique (Node.js/PM2, MySQL local/distant, Nginx en reverse proxy). *Ne pas introduire de configurations Kubernetes/EKS ni de services cloud managés complexes.*

---

## 2. Stack Technique & Runtime
- **Runtime** : Node.js (ESM / CommonJS selon package.json) + Express.js
- **Base de Données** : **MySQL** géré via **Sequelize ORM** (⚠️ *Ignorer toute mention historique de MongoDB dans la documentation*).
- **Initialisation DB** : `server.js` exécute `sequelize.sync({ alter: false })`. Pas de migrations manuelles systématiques sauf demande explicite.
- **Temps Réel** : Socket.IO (alertes et notifications pour l'espace admin).
- **Authentification & Sécurité** : JWT stocké via cookies sécurisés (`adminToken`), Helmet, CORS (`FRONTEND_ORIGIN`), Rate Limiting global.
- **Services Auxiliaires** : Nodemailer (emails de résultats), Multer (uploads sous `/uploads`).

---

## 3. Architecture & Flux Obligatoires

Toute nouvelle fonctionnalité ou modification doit respecter strictement ce flux en 4 couches :
 `routes/* --> controllers/* --> services/* --> models/*`

---

### Règles architecturales :
1. **Routes (`routes/`)** : Définition des endpoints, application des middlewares d'authentification (`authMiddleware.js`) et de validation légère (`middlewares/validate.js`).
2. **Contrôleurs (`controllers/`)** : Extraction des paramètres, orchestration des appels de services, enveloppement systématique avec `utils/asyncHandler.js`, réponses via `utils/apiResponse.js`.
3. **Services (`services/`)** : Contiennent **toute** la logique métier (calculs d'éligibilité, appels LLM, agrégations statistiques, etc.). Les contrôleurs ne doivent pas contenir de requêtes directes Sequelize complexes.
4. **Modèles (`models/`)** : Définition des entités Sequelize. Les champs multilingues ou dynamiques (`name`, `description`, `criteres`, `hero`) sont stockés sous forme de `JSON`.

---

## 4. Moteur d'Éligibilité & IA

### Flux `/api/test/eligibilite`
1. Réception du formulaire porteur de projet (Personne physique ou morale).
2. `services/eligibiliteService.js` identifie/crée l'enregistrement `Personne`.
3. Évaluation des règles via `utils/rulesEngine.js` et `utils/eligibilityHelpers.js` contre le JSON `Program.criteres` (compatible structure `react-querybuilder`).
4. Création de l'enregistrement `TestElegibilite`.
5. Émission de l'événement Socket.IO vers la room admin + journalisation d'activité (`utils/activity.js`) + envoi d'email au candidat.

### Agent Conseiller IA `/api/test/eligibilite/agent`
- Coordonné par `controllers/agentController.js` et `services/agentService.js`.
- Sérialise les programmes actifs et transmet un profil anonymisé à l'API LLM pour formuler des recommandations et pistes d'optimisation.

---

## 5. Conventions & Helpers Standard

Toujours réutiliser les patterns existants :
- **Gestion des erreurs** : `utils/asyncHandler.js` + `middlewares/errorHandler.js`.
- **Réponses API standardisées** : Utiliser impérativement `utils/apiResponse.js` :
  ```js
  return apiResponse.success(res, data, "Message optionnel", 200);
  return apiResponse.error(res, "Message d'erreur", 400);
  ```
- **Langue du code** : Code technique en anglais/français, mais logique métier, statuts et terminologie conservés en français.

---

## 6. Variables d'Environnement Clés (`.env`)

PORT=5000
NODE_ENV=production # ou development
DB_HOST=localhost
DB_NAME=masubvention_db
DB_USER=root
DB_PASS=secret
JWT_SECRET=super_secret_jwt_key
FRONTEND_ORIGIN=http://localhost:5173
ADMIN_URL_PREFIX=/x9zTAMkeen-secure-dashboard-77-center # Préfixe obfusqué

---

## 7. Directives strictes pour les Agents IA

- ❌ NE PAS générer de code lié à Mongoose / MongoDB.
- ❌ NE PAS inventer de nouvelles structures de réponses HTTP ; passer par apiResponse.js.
- ❌ NE PAS contourner le pattern Route $\rightarrow$ Controller $\rightarrow$ Service.
- ✅ TOUJOURS préserver la compatibilité de Program.criteres avec react-querybuilder.
- ✅ TOUJOURS vérifier l'impact sur Socket.IO et la journalisation d'activité (activityController) lors de modifications sur l'éligibilité.

---