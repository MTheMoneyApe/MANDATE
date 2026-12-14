// Only literal identifiers are rendered. Never stringify a thrown value, even a provider error.
const stages = [
  "CONFIG", "RESERVATIONS", "IDENTITIES", "PAYOUT", "REGISTRY", "HEALTH", "GENESIS",
  "TIP_START", "PARAMETERS_FETCH", "PARAMETERS_PARSE", "COST_MODELS",
  "UTXOS", "RECHECK", "OGMIOS_CONFIG", "OGMIOS_TIP", "BUILDER", "SLOT_CLOCK",
  "MINT_PLAN", "WINDOW_START", "DEPLOYMENTS", "REGISTRY_HASHES",
  "REF_VAULT", "REF_ORACLE", "REF_ESCROW", "MINT_ORACLE", "MINT_VAULT",
  "TIP_END", "SNAPSHOT", "WINDOW_END", "WINDOW_RECHECK", "EVIDENCE",
] as const;
const steps = [
  "CHECK", "ALIGNMENT", "FUTURE", "EXPIRED", "OWNER", "PUBLISHER", "FUNDING", "COMPARE", "ASSET", "DATUM", "SEED",
  "BUILD", "OUTPUT", "WITNESSES", "SERIALIZATION", "MINIMUM_FEE", "FEE_DEFICIT", "RECONCILE", "MIN_ADA", "COLLATERAL_RETURN", "COLLATERAL",
  "EXUNITS", "BALANCE", "FINAL_EVALUATION", "FINAL_BUDGET",
] as const;

export type Step = typeof steps[number];
type Stage = typeof stages[number];

export class Diagnostics {
  private stage: Stage = "CONFIG";
  private step: Step = "CHECK";
  private evaluation = false;

  enter(stage: Stage) {
    this.stage = stage;
    this.step = "CHECK";
    this.evaluation = false;
  }

  mark = (step: Step) => { this.step = step; };

  // Mesh may wrap an evaluator exception. Retain the checkpoint until a successful return.
  async evaluate<T>(run: () => Promise<T>) {
    this.evaluation = true;
    const value = await run();
    this.evaluation = false;
    return value;
  }

  failure() {
    const stage = stages.find(s => s === this.stage) ?? "UNKNOWN";
    const step = steps.find(s => s === this.step) ?? "UNKNOWN";
    const suffix = this.evaluation ? "_RPC" : "";
    return `M11_${stage}_${step}${suffix} Preflight failed at this checkpoint.`;
  }
}
