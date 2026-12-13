import { auditArtifacts, readArtifacts } from "./historical-evidence.js";

import { FeeDeficit } from "./witness-fee.js";

let code = "M11_MANIFEST";
try {
  if (process.argv.length !== 3) throw new Error();
  const data = readArtifacts(process.argv[2]);
  code = "M11_HISTORICAL_CHECK";
  const transactions = auditArtifacts(data);
  // Independent operator transcript, including envelope sizes (body IDs exclude witnesses).
  const recorded = [
    [14698, "806757", "0", "0"], [3232, "302253", "0", "0"], [2711, "279329", "0", "0"],
    [3610, "342913", "283923", "106029723"], [15418, "893378", "647359", "243937730"],
  ];
  code = "M11_RECORDED_METRICS";
  if (transactions.some((tx, i) => [tx.unsignedBytes, tx.feeLovelace, tx.memory, tx.steps]
    .some((value, j) => value !== recorded[i][j]))) throw new Error();
  console.log(JSON.stringify({
    status: "HISTORICAL_ECONOMICS_ONLY", observation: "SYNTHETIC-UNSIGNED-ONLY",
    currentValidityChecked: false, signingAllowed: false, transactions,
  }, null, 2));
} catch (error) {
  if (error instanceof FeeDeficit) code = "M11_FEE_DEFICIT";
  console.error(code + " Verification failed.");
  process.exitCode = 1;
}
