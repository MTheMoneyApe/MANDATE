import { preprodReader } from "@/lib/wallet/preprod-server";
import { connection, NextResponse } from "next/server";
import { observeIdle } from "@/lib/domain/preprod-observation";
import type { VerifiedDeploymentManifest } from "@/lib/domain/vault-validator";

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
        "VAULT_DEPLOYMENT_UNAVAILABLE: No verified MANDATE vault contracts are deployed on Cardano Preprod.",
      fetchedAtMs: now,
    });
  }

  let manifest: VerifiedDeploymentManifest & { threadNftName?: string };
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
    !manifest || !manifest.threadNftName || !/^[a-f0-9]{64}$/.test(manifest.threadNftName) || manifest.network !== "preprod" ||
    manifest.abiVersion !== 3 ||
    !/^addr_test1[a-z0-9]{40,150}$/.test(manifest.vaultScriptAddress) ||
    !/^[a-f0-9]{56}$/.test(manifest.threadNftPolicyId)
  ) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "ABI_INCOMPATIBLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason:
        "Deployment manifest failed Preprod ABI v3 verification (expected script address, policy ID and exact threadNftName).",
      fetchedAtMs: now,
    });
  }

  const reader = preprodReader();
  if (!reader) {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "PROVIDER_UNAVAILABLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason:
        "Deployment manifest present, but no supported provider is configured.",
      fetchedAtMs: now,
    });
  }

  try {
    if ((await reader.network()).stale) throw new Error("Stale tip");
    const res = await reader.get(`/addresses/${encodeURIComponent(manifest.vaultScriptAddress)}/utxos`);

    if (!res.ok) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        code: "PROVIDER_UNAVAILABLE",
        deploymentVerified: false,
        vaults: [],
        rejectedCount: 0,
        reason: `Preprod vault UTxO query returned HTTP ${res.status}.`,
        fetchedAtMs: now,
      });
    }

    const rawUtxos = await res.json();
    if (!Array.isArray(rawUtxos)) throw new Error("Missing UTxO list");
    const name = manifest.threadNftName;
    const matches = rawUtxos.map(row => observeIdle(row, manifest, name)).filter(Boolean);
    const observation = matches.length === 1 && rawUtxos.length < 100 ? matches[0] : null;
    const rejectedCount = rawUtxos.length - matches.length;

    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "VAULT_DEPLOYMENT_UNAVAILABLE",
      deploymentVerified: false,
      vaults: [],
      observation,
      rejectedCount,
      reason: observation ? "Idle datum observed. Deployment approval remains pending." : `Queried ${rawUtxos.length} UTxO(s) on Preprod without a verified ABI v3 vault record.`,
      fetchedAtMs: now,
    });
  } catch {
    return NextResponse.json({
      status: "UNAVAILABLE",
      code: "PROVIDER_UNAVAILABLE",
      deploymentVerified: false,
      vaults: [],
      rejectedCount: 0,
      reason: "Network failure querying Preprod vault UTxOs.",
      fetchedAtMs: now,
    });
  }
}
