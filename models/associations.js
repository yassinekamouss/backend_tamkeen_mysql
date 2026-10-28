const { sequelize } = require("../config/db");
const User = require("./User");
const Dossier = require("./Dossier");
const DossierData = require("./DossierData");
const TpmeStepperInput = require("./TpmeStepperInput");
const Document = require("./Document");
const DocumentRequirement = require("./DocumentRequirement");
const DossierRequest = require("./DossierRequest");
const RequestMessage = require("./RequestMessage");
const TestElegibilite = require("./TestElegibilite");
const Program = require("./Program");
const Activity = require("./Activity");
const News = require("./News");
const Partenaires = require("./Partenaires");
const AgentConversation = require("./AgentConversation");
const DocumentType = require("./DocumentType");
const JobQueue = require("./JobQueue");

const Admin = require("./Admin");


// User <-> Dossier (Client)
User.hasMany(Dossier, {
  as: "dossiers",
  foreignKey: "client_id",
});
Dossier.belongsTo(User, {
  as: "client",
  foreignKey: "client_id",
});

// Admin <-> Dossier (Consultant)
Admin.hasMany(Dossier, {
  as: "assignedDossiers",
  foreignKey: "consultant_id",
});
Dossier.belongsTo(Admin, {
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

// Dossier <-> TpmeStepperInput (1-to-1)
Dossier.hasOne(TpmeStepperInput, {
  as: "stepperInputs",
  foreignKey: "dossier_id",
});
TpmeStepperInput.belongsTo(Dossier, {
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

// Dossier <-> DossierRequest (1-to-N)
Dossier.hasMany(DossierRequest, {
  as: "dossierRequests",
  foreignKey: "dossier_id",
});
DossierRequest.belongsTo(Dossier, {
  as: "dossier",
  foreignKey: "dossier_id",
});

// DossierRequest <-> RequestMessage (1-to-N)
DossierRequest.hasMany(RequestMessage, {
  as: "messages",
  foreignKey: "request_id",
});
RequestMessage.belongsTo(DossierRequest, {
  as: "request",
  foreignKey: "request_id",
});

// DossierRequest <-> DocumentType
DossierRequest.belongsTo(DocumentType, {
  as: "documentType",
  foreignKey: "document_type_id",
});

module.exports = {
  sequelize,
  User,
  Admin,
  Dossier,
  DossierData,
  TpmeStepperInput,
  Document,
  DocumentRequirement,
  DossierRequest,
  RequestMessage,
  TestElegibilite,
  Program,
  Activity,
  News,
  Partenaires,
  AgentConversation,
  DocumentType,
  JobQueue,
};
