import { connection, NextResponse } from "next/server";
import {
  validateDiscoveredVaultUtxo,
  type RawDiscoveredVaultUtxo,
  type VerifiedDeploymentManifest,
} from "@/lib/domain/vault-validator";

/**
 * Server-side Vault Discovery endpoint.
 *
 * Reads verified Preprod deployment metadata from MANDATE_PREPROD_DEPLOYMENT_JSON.
 * Because M02-A has 0 Preprod deployments (Preprod is NO-GO), this endpoint
 * returns VAULT_DEPLOYMENT_UNAVAILABLE by default and NEVER invents policy IDs
 * or script addresses.
 */
export async function GET() {
  await connection();
  const now = Date.now();
  const rawManifest = process.env.MANDATE_PREPROD_DEPLOYMENT_JSON?.trim();

  if (!rawManifest) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "VAULT_DEPLOYMENT_UNAVAILABLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason:
        "VAULT_DEPLOYMENT_UNAVAILABLE: No verified MANDATE vault contracts are deployed on Cardano Preprod (M02-A Preprod status: NO-GO).",
      fetchedAtMs: now,
    });
  }

  let manifest: VerifiedDeploymentManifest;
  try {
    manifest = JSON.parse(rawManifest) as VerifiedDeploymentManifest;
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "ABI_INCOMPATIBLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason: "MANDATE_PREPROD_DEPLOYMENT_JSON is not valid JSON.",
      fetchedAtMs: now,
    });
  }

  if (
    manifest.network !== "preprod" ||
    manifest.abiVersion !== 1 ||
    !manifest.vaultScriptAddress ||
    !manifest.threadNftPolicyId
  ) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "ABI_INCOMPATIBLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason:
        "Deployment manifest failed Preprod ABI v1 verification (network, abiVersion, scriptAddress, or threadNftPolicyId invalid).",
      fetchedAtMs: now,
    });
  }

  const blockfrostKey = process.env.BLOCKFROST_PREPROD_API_KEY?.trim();
  if (!blockfrostKey) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "PROVIDER_UNAVAILABLE",
      deploymentVerified: true,
      vaults: [],
      rejectedCount: 0,
      reason:
        "Deployment manifest present, but BLOCKFROST_PREPROD_API_KEY is not configured server-side.",
      fetchedAtMs: now,
    });
  }

  try {
    const res = await fetch(
      `https://cardano-preprod.blockfrost.io/api/v0/addresses/${manifest.vaultScriptAddress}/utxos`,
      {
        headers: { project_id: blockfrostKey },
        cache: "no-store",
      }
    );

    if (!res.ok) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        code: "PROVIDER_UNAVAILABLE",
        deploymentVerified: true,
        vaults: [],
        rejectedCount: 0,
        reason: `Preprod vault UTxO query returned HTTP ${res.status}.`,
        fetchedAtMs: now,
      });
    }

    const rawUtxos = (await res.json()) as RawDiscoveredVaultUtxo[];
    let rejectedCount = 0;
    for (const u of rawUtxos) {
      const check = validateDiscoveredVaultUtxo(u, manifest);
      if (!check.valid) rejectedCount++;
    }

    return NextResponse.json({
      status: "LIVE",
      code: "OK",
      deploymentVerified: true,
      vaults: [],
      rejectedCount,
      reason: `Queried ${rawUtxos.length} UTxO(s) on Preprod (${rejectedCount} rejected by ABI v1 validator).`,
      fetchedAtMs: now,
    });
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "PROVIDER_UNAVAILABLE",
      deploymentVerified: true,
      vaults: [],
      rejectedCount: 0,
      reason: "Network failure querying Preprod vault UTxOs.",
      fetchedAtMs: now,
    });
  }
}
