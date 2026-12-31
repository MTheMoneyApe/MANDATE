import { connection, NextResponse } from "next/server";
import {
  validateDiscoveredVaultUtxo,
  type RawDiscoveredVaultUtxo,
  type VerifiedDeploymentManifest,
} from "@/lib/domain/vault-validator";
import {
  buildPreprodVaultRecord,
  decodeInlineVaultDatum,
} from "@/lib/domain/vault-datum-decoder";
import type { VaultRecord } from "@/lib/types/ui";

interface BlockfrostAddressUtxo {
  address?: string;
  tx_hash?: string;
  output_index?: number;
  amount?: { unit: string; quantity: string }[];
  inline_datum?: unknown;
  // Also allow already-normalized RawDiscoveredVaultUtxo shape
  txHash?: string;
  outputIndex?: number;
  assets?: { unit: string; quantity: string }[];
  inlineDatum?: unknown;
}

function normalizeBlockfrostUtxo(
  raw: BlockfrostAddressUtxo,
  fallbackAddress: string
): RawDiscoveredVaultUtxo {
  const txHash = (raw.tx_hash ?? raw.txHash ?? "").toLowerCase();
  const outputIndex =
    typeof raw.output_index === "number"
      ? raw.output_index
      : typeof raw.outputIndex === "number"
        ? raw.outputIndex
        : -1;
  const address = raw.address ?? fallbackAddress;
  const assets = Array.isArray(raw.amount)
    ? raw.amount
    : Array.isArray(raw.assets)
      ? raw.assets
      : [];
  const rawInline = raw.inline_datum !== undefined ? raw.inline_datum : raw.inlineDatum;
  const decodedDatum = decodeInlineVaultDatum(rawInline);

  return {
    txHash,
    outputIndex,
    address,
    assets,
    inlineDatum: decodedDatum,
  };
}

/**
 * Decodes and validates Blockfrost Preprod UTxOs into real ABI v4 `VaultRecord[]`.
 * Strictly fail-closed: rejects missing/invalid Thread NFTs, non-v4 datums, and
 * malformed inline CBOR/JSON. Never injects demo fixtures.
 */
export function decodePreprodVaultUtxos(
  rawUtxos: BlockfrostAddressUtxo[],
  manifest: VerifiedDeploymentManifest
): { vaults: VaultRecord[]; rejectedCount: number } {
  const vaults: VaultRecord[] = [];
  let rejectedCount = 0;

  for (const raw of rawUtxos) {
    const normalized = normalizeBlockfrostUtxo(raw, manifest.vaultScriptAddress);
    const check = validateDiscoveredVaultUtxo(normalized, manifest);
    if (!check.valid || !check.datum || !check.threadNftUnit) {
      rejectedCount++;
      continue;
    }

    const threadNftPolicy = manifest.threadNftPolicyId.toLowerCase();
    const threadNftUnitLower = check.threadNftUnit.toLowerCase();
    const threadNftName = threadNftUnitLower.startsWith(threadNftPolicy)
      ? threadNftUnitLower.slice(threadNftPolicy.length)
      : "";

    vaults.push(
      buildPreprodVaultRecord({
        txHash: normalized.txHash,
        outputIndex: normalized.outputIndex,
        assets: normalized.assets,
        datum: check.datum,
        threadNftPolicy,
        threadNftName,
      })
    );
  }

  return { vaults, rejectedCount };
}

/**
 * Server-side Vault Discovery endpoint.
 *
 * Reads verified Preprod deployment metadata from MANDATE_PREPROD_DEPLOYMENT_JSON
 * and queries Blockfrost Preprod for live ABI v4 Vault UTxOs.
 * Gracefully returns UNAVAILABLE with empty vaults when env vars are absent;
 * never silently mixes demo fixtures into live API responses.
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
        "VAULT_DEPLOYMENT_UNAVAILABLE: No verified MANDATE vault contracts are configured via MANDATE_PREPROD_DEPLOYMENT_JSON.",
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
    manifest.abiVersion !== 4 ||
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
        "Deployment manifest failed Preprod ABI v4 verification (expected network='preprod' and abiVersion=4).",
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

    if (res.status === 404) {
      return NextResponse.json({
        status: "LIVE",
        code: "OK",
        deploymentVerified: true,
        vaults: [],
        rejectedCount: 0,
        reason: "Queried 0 UTxO(s) at Preprod vault script address (no active vaults yet).",
        fetchedAtMs: now,
      });
    }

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

    const rawUtxos = (await res.json()) as BlockfrostAddressUtxo[];
    const { vaults, rejectedCount } = decodePreprodVaultUtxos(
      Array.isArray(rawUtxos) ? rawUtxos : [],
      manifest
    );

    return NextResponse.json({
      status: "LIVE",
      code: "OK",
      deploymentVerified: true,
      vaults,
      rejectedCount,
      reason: `Decoded ${vaults.length} valid ABI v4 Preprod vault(s) from ${Array.isArray(rawUtxos) ? rawUtxos.length : 0} UTxO(s) (${rejectedCount} rejected by ABI v4 validator).`,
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
