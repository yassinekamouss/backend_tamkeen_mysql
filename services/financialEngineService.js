/**
 * Facade pour la rétrocompatibilité.
 * Utilise désormais le ProgramRegistry.
 */
const ProgramRegistry = require('./ProgramRegistry');

// Par défaut, l'ancien code s'attend au comportement TPME
const tpmeStrategy = ProgramRegistry.getStrategy(1);

module.exports = {
  ...tpmeStrategy
};
