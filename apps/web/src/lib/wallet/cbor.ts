/**
 * Minimal, deterministic CBOR decoder for CIP-30 wallet return values
 * (`getBalance()` Value and `getUtxos()` TransactionUnspentOutput).
 *
 * Uses BigInt for all integer quantities to guarantee zero precision loss
 * on lovelace and native asset amounts.
 */

export type CborValue =
  | bigint
  | Uint8Array
  | string
  | CborValue[]
  | Map<CborValue, CborValue>
  | boolean
  | null;

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error("Invalid hex string in CIP-30 payload");
  }
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

class CborReader {
  private offset = 0;
  constructor(private readonly data: Uint8Array) {}

  private readByte(): number {
    if (this.offset >= this.data.length) {
      throw new Error("Unexpected end of CBOR input");
    }
    return this.data[this.offset++];
  }

  private readUint(additionalInfo: number): bigint {
    if (additionalInfo < 24) return BigInt(additionalInfo);
    if (additionalInfo === 24) return BigInt(this.readByte());
    if (additionalInfo === 25) {
      return BigInt((this.readByte() << 8) | this.readByte());
    }
    if (additionalInfo === 26) {
      let val = 0n;
      for (let i = 0; i < 4; i++) val = (val << 8n) | BigInt(this.readByte());
      return val;
    }
    if (additionalInfo === 27) {
      let val = 0n;
      for (let i = 0; i < 8; i++) val = (val << 8n) | BigInt(this.readByte());
      return val;
    }
    throw new Error(`Unsupported CBOR integer info: ${additionalInfo}`);
  }

  private readBytes(length: number): Uint8Array {
    if (this.offset + length > this.data.length) {
      throw new Error("Unexpected end of CBOR byte slice");
    }
    const slice = this.data.slice(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  read(): CborValue {
    const initial = this.readByte();
    const major = initial >> 5;
    const info = initial & 0x1f;

    switch (major) {
      case 0: // unsigned int
        return this.readUint(info);
      case 1: // negative int
        return -1n - this.readUint(info);
      case 2: {
        // byte string
        if (info === 31) {
          const chunks: Uint8Array[] = [];
          while (this.data[this.offset] !== 0xff) {
            const next = this.read();
            if (!(next instanceof Uint8Array)) {
              throw new Error("Expected byte chunk in indefinite CBOR bytes");
            }
            chunks.push(next);
          }
          this.offset++;
          const total = chunks.reduce((acc, c) => acc + c.length, 0);
          const merged = new Uint8Array(total);
          let pos = 0;
          for (const c of chunks) {
            merged.set(c, pos);
            pos += c.length;
          }
          return merged;
        }
        return this.readBytes(Number(this.readUint(info)));
      }
      case 3: {
        // UTF-8 text string
        const bytes = this.readBytes(Number(this.readUint(info)));
        return new TextDecoder().decode(bytes);
      }
      case 4: {
        // array
        const arr: CborValue[] = [];
        if (info === 31) {
          while (this.data[this.offset] !== 0xff) {
            arr.push(this.read());
          }
          this.offset++;
          return arr;
        }
        const len = Number(this.readUint(info));
        for (let i = 0; i < len; i++) arr.push(this.read());
        return arr;
      }
      case 5: {
        // map
        const map = new Map<CborValue, CborValue>();
        if (info === 31) {
          while (this.data[this.offset] !== 0xff) {
            const k = this.read();
            const v = this.read();
            map.set(k, v);
          }
          this.offset++;
          return map;
        }
        const len = Number(this.readUint(info));
        for (let i = 0; i < len; i++) {
          const k = this.read();
          const v = this.read();
          map.set(k, v);
        }
        return map;
      }
      case 6: {
        // semantic tag — unwrap payload
        this.readUint(info);
        return this.read();
      }
      case 7: {
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new Error(`Unsupported CBOR simple value: ${info}`);
      }
      default:
        throw new Error(`Unsupported CBOR major type: ${major}`);
    }
  }
}

export function decodeCborHex(hex: string): CborValue {
  const reader = new CborReader(hexToBytes(hex));
  return reader.read();
}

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

function parseValueNode(node: CborValue): DecodedBalance {
  if (typeof node === "bigint") {
    return { lovelace: node.toString(), assets: [] };
  }
  if (Array.isArray(node) && node.length >= 2 && typeof node[0] === "bigint") {
    const lovelace = node[0].toString();
    const assets: DecodedNativeAsset[] = [];
    const multiAsset = node[1];
    if (multiAsset instanceof Map) {
      for (const [policyKey, assetMap] of multiAsset.entries()) {
        if (!(policyKey instanceof Uint8Array) || !(assetMap instanceof Map)) {
          continue;
        }
        const policyId = bytesToHex(policyKey);
        for (const [nameKey, qtyVal] of assetMap.entries()) {
          if (!(nameKey instanceof Uint8Array) || typeof qtyVal !== "bigint") {
            continue;
          }
          const assetNameHex = bytesToHex(nameKey);
          assets.push({
            policyId,
            assetNameHex,
            unit: `${policyId}${assetNameHex}`,
            quantity: qtyVal.toString(),
          });
        }
      }
    }
    return { lovelace, assets };
  }
  throw new Error("Malformed CIP-30 Value CBOR structure");
}

export function decodeCip30Balance(cborHex: string): DecodedBalance {
  return parseValueNode(decodeCborHex(cborHex));
}

export interface DecodedUtxo {
  txHash: string;
  outputIndex: number;
  addressHex: string;
  lovelace: string;
  assets: DecodedNativeAsset[];
}

export function decodeCip30Utxo(cborHex: string): DecodedUtxo {
  const root = decodeCborHex(cborHex);
  if (!Array.isArray(root) || root.length < 2) {
    throw new Error("Malformed CIP-30 UTxO CBOR structure");
  }
  const input = root[0];
  const output = root[1];
  if (!Array.isArray(input) || input.length < 2) {
    throw new Error("Malformed CIP-30 UTxO input tuple");
  }
  const txHashBytes = input[0];
  const indexBig = input[1];
  if (!(txHashBytes instanceof Uint8Array) || typeof indexBig !== "bigint") {
    throw new Error("Malformed CIP-30 UTxO input fields");
  }

  let addressBytes: Uint8Array | null = null;
  let valueNode: CborValue | null = null;

  // Alonzo / Shelley array output: [address, value, ?datumHash]
  if (Array.isArray(output) && output.length >= 2) {
    if (output[0] instanceof Uint8Array) {
      addressBytes = output[0];
      valueNode = output[1];
    }
  } else if (output instanceof Map) {
    // Babbage / Conway map output: { 0: address, 1: value, ... }
    const addr = output.get(0n);
    const val = output.get(1n);
    if (addr instanceof Uint8Array && val !== undefined) {
      addressBytes = addr;
      valueNode = val;
    }
  }

  if (!addressBytes || valueNode === null) {
    throw new Error("Malformed CIP-30 UTxO output structure");
  }

  const parsedValue = parseValueNode(valueNode);
  return {
    txHash: bytesToHex(txHashBytes),
    outputIndex: Number(indexBig),
    addressHex: bytesToHex(addressBytes),
    lovelace: parsedValue.lovelace,
    assets: parsedValue.assets,
  };
}
