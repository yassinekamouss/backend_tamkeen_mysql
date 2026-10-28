const mlopsDispatchHandler = require("./handlers/mlopsDispatchHandler");
const pdfVolet1Handler = require("./handlers/pdfVolet1Handler");

/**
 * Registre des handlers de tâches exécutables par le JobQueueEngine
 */
const jobRegistry = {
  MLOPS_DISPATCH: mlopsDispatchHandler,
  PDF_VOLET_1_DISPATCH: pdfVolet1Handler,
};

function getHandler(jobName) {
  return jobRegistry[jobName] || null;
}

function registerHandler(jobName, handlerFn) {
  jobRegistry[jobName] = handlerFn;
}

module.exports = {
  jobRegistry,
  getHandler,
  registerHandler,
};
