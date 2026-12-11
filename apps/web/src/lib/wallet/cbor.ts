/**
 * Maintained Cardano CBOR decoding backed by `@meshsdk/core-cst` (MeshJS v2.0.1).
 *
 * Replaces any custom CBOR parser:
 * - Preserves arbitrary-precision `bigint` for lovelace and native assets.
 * - Rejects malformed hex, trailing bytes, invalid addresses, and negative amounts.
 */

import { Address, HexBlob, Serialization } from "@meshsdk/core-cst";

export interface DecodedNativeAsset {
  policyId: string;
  assetNameHex: string;
  unit: string;
  quantity: string; // BigInt decimal string
}

export interface DecodedBalance {
  lovelace: string; // BigInt decimal string
  assets: DecodedNativeAsset[];
}

export interface DecodedUtxo {
  txHash: string;
  outputIndex: number;
  addressHex: string;
  addressBech32: string;
  addressNetworkId: 0 | 1;
  lovelace: string;
  assets: DecodedNativeAsset[];
}

function assertCanonicalHex(hex: string, label: string): HexBlob {
  if (typeof hex !== "string") {
    throw new Error(`${label} must be a hex string`);
  }
  const clean = hex.trim().toLowerCase();
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    throw new Error(`Malformed ${label}: invalid hex encoding`);
  }
  return HexBlob(clean);
}

function extractValue(value: Serialization.Value): DecodedBalance {
  const coin = value.coin();
  if (typeof coin !== "bigint" || coin < 0n) {
    throw new Error("Malformed CIP-30 Value: negative or invalid lovelace");
  }

  const assets: DecodedNativeAsset[] = [];
  const multiasset = value.multiasset();
  if (multiasset) {
    for (const [assetId, qty] of multiasset.entries()) {
      if (typeof qty !== "bigint" || qty < 0n) {
        throw new Error("Malformed CIP-30 Value: negative native asset quantity");
      }
      const unit = String(assetId).toLowerCase();
      if (unit.length < 56) {
        throw new Error("Malformed CIP-30 Value: invalid asset policy ID length");
      }
      assets.push({
        policyId: unit.slice(0, 56),
        assetNameHex: unit.slice(56),
        unit,
        quantity: qty.toString(),
      });
    }
  }

  // Deterministic ordering by asset unit
  assets.sort((a, b) => a.unit.localeCompare(b.unit));

  return {
    lovelace: coin.toString(),
    assets,
  };
}

export function decodeCip30AddressHex(addressHex: string): {
  bech32: string;
  networkId: 0 | 1;
} {
  const hex = assertCanonicalHex(addressHex, "CIP-30 address");
  let parsed: Address;
  try {
    parsed = Address.fromBytes(hex);
  } catch (err) {
    throw new Error(
      `Malformed CIP-30 address: ${err instanceof Error ? err.message : "invalid bytes"}`
    );
  }
  const net = parsed.getNetworkId();
  if (net !== 0 && net !== 1) {
    throw new Error(`Unsupported Cardano address network ID: ${String(net)}`);
  }
  return {
    bech32: parsed.toBech32(),
    networkId: net,
  };
}

export function decodeCip30Balance(cborHex: string): DecodedBalance {
  const hex = assertCanonicalHex(cborHex, "CIP-30 balance CBOR");
  let value: Serialization.Value;
  try {
    value = Serialization.Value.fromCbor(hex);
  } catch (err) {
    throw new Error(
      `Malformed CIP-30 balance CBOR: ${err instanceof Error ? err.message : "decode failed"}`
    );
  }

  // Reject trailing unconsumed bytes by checking canonical round-trip byte length
  const reader = new Serialization.CborReader(hex);
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0) {
    throw new Error("Malformed CIP-30 balance CBOR: trailing bytes detected");
  }

  return extractValue(value);
}

export function decodeCip30Utxo(cborHex: string): DecodedUtxo {
  const hex = assertCanonicalHex(cborHex, "CIP-30 UTxO CBOR");
  let utxo: Serialization.TransactionUnspentOutput;
  try {
    utxo = Serialization.TransactionUnspentOutput.fromCbor(hex);
  } catch (err) {
    throw new Error(
      `Malformed CIP-30 UTxO CBOR: ${err instanceof Error ? err.message : "decode failed"}`
    );
  }

  const reader = new Serialization.CborReader(hex);
  reader.readEncodedValue();
  if (reader.getBytesRemaining() !== 0) {
    throw new Error("Malformed CIP-30 UTxO CBOR: trailing bytes detected");
  }

  const input = utxo.input();
  const output = utxo.output();
  const txHash = String(input.transactionId()).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(txHash)) {
    throw new Error("Malformed CIP-30 UTxO: transactionId must be 32 bytes");
  }

  const outputIndex = Number(input.index());
  if (!Number.isInteger(outputIndex) || outputIndex < 0) {
    throw new Error("Malformed CIP-30 UTxO: invalid output index");
  }

  const address = output.address();
  const net = address.getNetworkId();
  if (net !== 0 && net !== 1) {
    throw new Error(`Malformed CIP-30 UTxO: unsupported address network ${String(net)}`);
  }

  const value = extractValue(output.amount());

  return {
    txHash,
    outputIndex,
    addressHex: String(address.toBytes()).toLowerCase(),
    addressBech32: address.toBech32(),
    addressNetworkId: net,
    lovelace: value.lovelace,
    assets: value.assets,
  };
}
