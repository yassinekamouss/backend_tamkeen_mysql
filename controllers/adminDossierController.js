/**
 * adminDossierController.js — Facade & Orchestrateur Central des Dossiers Administrateur
 *
 * Ce module agit comme une façade unifiée exposant l'ensemble des fonctionnalités
 * d'instruction, de révision et de livraison de dossiers pour l'espace d'administration.
 * L'implémentation métier est déléguée à des contrôleurs de domaine spécialisés
 * et des services dédiés pour garantir une haute cohésion et une maintenabilité optimale.
 *
 * Architecture modulaire :
 * - QueryController     : Consultation & vue 360° des dossiers
 * - ReportController    : Rendu HTML Handlebars & reprise sur incident PDF
 * - FinancialController : Mise à jour des données d'instruction & recalcul déterministe
 * - RequestController   : Communication client, demandes de pièces & retours
 * - WorkflowController  : Validation finale, assignation, fast-track & timeline Plan 3
 * - StepperController   : Édition Stepper consultant & déclenchement du pipeline MLOps
 * - pdfReportService    : Moteur de génération des livrables PDF
 */

const queryController = require("./admin/adminDossierQueryController");
const reportController = require("./admin/adminDossierReportController");
const financialController = require("./admin/adminDossierFinancialController");
const requestController = require("./admin/adminDossierRequestController");
const workflowController = require("./admin/adminDossierWorkflowController");
const stepperController = require("./admin/adminDossierStepperController");
const pdfReportService = require("../services/pdfReportService");

module.exports = {
  // 1. Consultation & Vue 360°
  getDossiers: queryController.getDossiers,
  getDossierById: queryController.getDossierById,

  // 2. Rendu & Génération PDF
  renderDossierReport: reportController.renderDossierReport,
  generatePdfReport: reportController.generatePdfReport,
  retryPdfGeneration: reportController.retryPdfGeneration,
  generatePdfInternal: pdfReportService.generatePdfInternal,
  prepareDossierReportData: pdfReportService.prepareDossierReportData,

  // 3. Données & Projections Financières
  updateDossierData: financialController.updateDossierData,
  recalculateDossierFinancials: financialController.recalculateDossierFinancials,

  // 4. Communication & Requêtes Client (Plan 2)
  createDossierRequest: requestController.createDossierRequest,
  replyToRequest: requestController.replyToRequest,
  resolveRequest: requestController.resolveRequest,
  returnToClient: requestController.returnToClient,

  // 5. Workflow FSM, Assignation & Validation
  validateDossier: workflowController.validateDossier,
  assignDossier: workflowController.assignDossier,
  fastTrackDeliver: workflowController.fastTrackDeliver,

  // 6. Stepper Consultant & Intégration MLOps
  consultantSaveStepper: stepperController.consultantSaveStepper,

  // 7. Suivi Postulation & Timeline (Plan 3)
  updatePostulationTimeline: workflowController.updatePostulationTimeline,
};
