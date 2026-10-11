const TpmeProgramStrategy = require('./strategies/TpmeProgramStrategy');

class ProgramRegistry {
  constructor() {
    this.strategies = {
      // By default, program ID 1 is TPME (or fallback)
      1: TpmeProgramStrategy,
      'TPME': TpmeProgramStrategy,
    };
  }

  getStrategy(programId) {
    const strategy = this.strategies[programId] || this.strategies['TPME'];
    if (!strategy) {
      throw new Error(`Aucune stratégie trouvée pour le programme ID: ${programId}`);
    }
    return strategy;
  }

  registerStrategy(programId, strategy) {
    this.strategies[programId] = strategy;
  }
}

module.exports = new ProgramRegistry();
