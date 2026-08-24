const { sequelize } = require("../config/db");
const User = require("./User");
const Dossier = require("./Dossier");
const DossierData = require("./DossierData");
const Document = require("./Document");
const DocumentRequirement = require("./DocumentRequirement");
const ConsultantRequest = require("./ConsultantRequest");
const TestElegibilite = require("./TestElegibilite");
const Program = require("./Program");
const Activity = require("./Activity");
const News = require("./News");
const Partenaires = require("./Partenaires");
const AgentConversation = require("./AgentConversation");

const Admin = require("./Admin");

// User <-> Admin (Consultant Associé)
User.belongsTo(Admin, {
  as: "consultantAssocie",
  foreignKey: "consultantAssocieId",
});
Admin.hasMany(User, {
  as: "candidats",
  foreignKey: "consultantAssocieId",
});

// User <-> Dossier (Client)
User.hasMany(Dossier, {
  as: "dossiers",
  foreignKey: "client_id",
});
Dossier.belongsTo(User, {
  as: "client",
  foreignKey: "client_id",
});

// User <-> Dossier (Consultant)
User.hasMany(Dossier, {
  as: "assignedDossiers",
  foreignKey: "consultant_id",
});
Dossier.belongsTo(User, {
  as: "consultant",
  foreignKey: "consultant_id",
});

// User <-> TestElegibilite
User.hasMany(TestElegibilite, {
  as: "tests",
  foreignKey: "client_id",
});
TestElegibilite.belongsTo(User, {
  as: "client",
  foreignKey: "client_id",
});
TestElegibilite.belongsTo(User, {
  as: "personne",
  foreignKey: "client_id",
});
TestElegibilite.belongsTo(User, {
  as: "user",
  foreignKey: "client_id",
});

// TestElegibilite <-> Dossier (Optionnel)
TestElegibilite.hasMany(Dossier, {
  as: "dossiers",
  foreignKey: "test_id",
});
Dossier.belongsTo(TestElegibilite, {
  as: "testElegibilite",
  foreignKey: "test_id",
});

// Dossier <-> DossierData (1-to-1)
Dossier.hasOne(DossierData, {
  as: "dossierData",
  foreignKey: "dossier_id",
});
DossierData.belongsTo(Dossier, {
  as: "dossier",
  foreignKey: "dossier_id",
});

// Dossier <-> Document (1-to-N)
Dossier.hasMany(Document, {
  as: "documents",
  foreignKey: "dossier_id",
});
Document.belongsTo(Dossier, {
  as: "dossier",
  foreignKey: "dossier_id",
});

// User <-> Document (Uploader)
User.hasMany(Document, {
  as: "uploadedDocuments",
  foreignKey: "uploader_id",
});
Document.belongsTo(User, {
  as: "uploader",
  foreignKey: "uploader_id",
});

// Dossier <-> DocumentRequirement (1-to-N)
Dossier.hasMany(DocumentRequirement, {
  as: "requirements",
  foreignKey: "dossier_id",
});
DocumentRequirement.belongsTo(Dossier, {
  as: "dossier",
  foreignKey: "dossier_id",
});

// DocumentRequirement <-> Document (1-to-1 / Optional FK)
DocumentRequirement.belongsTo(Document, {
  as: "uploadedDocument",
  foreignKey: "uploaded_document_id",
});
Document.hasOne(DocumentRequirement, {
  as: "requirement",
  foreignKey: "uploaded_document_id",
});

// Dossier <-> ConsultantRequest (1-to-N)
Dossier.hasMany(ConsultantRequest, {
  as: "consultantRequests",
  foreignKey: "dossier_id",
});
ConsultantRequest.belongsTo(Dossier, {
  as: "dossier",
  foreignKey: "dossier_id",
});

module.exports = {
  sequelize,
  User,
  Dossier,
  DossierData,
  Document,
  DocumentRequirement,
  ConsultantRequest,
  TestElegibilite,
  Program,
  Activity,
  News,
  Partenaires,
  AgentConversation,
};
