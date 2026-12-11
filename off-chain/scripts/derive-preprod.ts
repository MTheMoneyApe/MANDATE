import { deserializeAddress, serializeAddressObj, pubKeyAddress } from "@meshsdk/core";
import { oracleDeployment } from "../src/vault/oracle.js";
import { vaultDeployment } from "../src/vault/builders.js";

function outputReference(value: string) {
  const match = /^([0-9a-f]{64})#(0|[1-9][0-9]{0,4})$/.exec(value);
  if (!match || Number(match[2]) > 65_535) throw new Error("Expected txHash#outputIndex");
  return { txHash: match[1], outputIndex: Number(match[2]) };
}

const [vaultRef, oracleRef, oracleUpdater, ownerHash, payout] = process.argv.slice(2);
if (!payout || ![oracleUpdater, ownerHash].every((hash) => /^[0-9a-f]{56}$/.test(hash ?? ""))) {
  throw new Error("Usage: derive-preprod <vault-ref> <oracle-ref> <updater-key-hash> <owner-key-hash> <payout>");
}
if (!payout.startsWith("addr_test1") || !deserializeAddress(payout).pubKeyHash) {
  throw new Error("Expected a Preprod payment-key payout address");
}
if (vaultRef === oracleRef || oracleUpdater === ownerHash) {
  throw new Error("Use distinct seeds and separate owner and publisher keys");
}

const vaultSeed = outputReference(vaultRef);
const oracleSeed = outputReference(oracleRef);
const vault = vaultDeployment(vaultSeed, 0);
const oracle = oracleDeployment(oracleSeed, oracleUpdater, 0);

console.log(JSON.stringify({
  network: "preprod",
  networkMagic: 1,
  abi: { vault: 3, oracle: 1 },
  status: "unverified",
  ownerHash,
  payout,
  oracleUpdater,
  oracleUpdaterEnterpriseAddress: serializeAddressObj(pubKeyAddress(oracleUpdater), 0),
  vault: { seed: vaultSeed, address: vault.address, policyId: vault.policyId, unit: vault.unit },
  oracle: { seed: oracleSeed, address: oracle.address, policyId: oracle.policyId, unit: oracle.unit },
  adapter: null,
  transactions: null,
}, null, 2));
