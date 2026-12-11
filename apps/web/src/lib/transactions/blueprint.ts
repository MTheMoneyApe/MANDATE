/**
 * Server-side CIP-57 Plutus Blueprint loader (`blueprint/plutus.json`).
 *
 * Follows MANDATE Golden Rules 1 & 2:
 * - `blueprint/plutus.json` is the sole on-chain -> off-chain contract.
 * - `plutus.json` may be absent before an on-chain build; consumers must
 *   degrade gracefully (return `available: false`) and NEVER crash or
 *   fabricate script hashes / CBOR.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const REQUIRED_VALIDATORS = {
  vault: "vault.vault.mint",
  escrow: "test_escrow.test_escrow.mint",
} as const;

export interface CompiledValidatorEntry {
  title: string;
  hash: string;
  compiledCode: string;
}

export interface CompiledBlueprintStatus {
  available: boolean;
  blueprintPath: string;
  blueprintSha256: string | null;
  plutusVersion: string | null;
  vaultValidator: CompiledValidatorEntry | null;
  escrowValidator: CompiledValidatorEntry | null;
  reason: string;
}

function resolveBlueprintPath(customPath?: string): string {
  if (customPath) {
    return path.resolve(customPath);
  }
  const envPath = process.env.MANDATE_BLUEPRINT_PATH?.trim();
  if (envPath) {
    return path.resolve(envPath);
  }
  // When running from apps/web, repo root is ../..
  const fromAppsWeb = path.resolve(process.cwd(), "../../blueprint/plutus.json");
  if (fs.existsSync(fromAppsWeb)) {
    return fromAppsWeb;
  }
  return path.resolve(process.cwd(), "blueprint/plutus.json");
}

/**
 * Reads and validates the compiled CIP-57 blueprint (`blueprint/plutus.json`).
 * Returns `available: false` gracefully when absent or missing required validators.
 */
export function loadCompiledBlueprint(
  customPath?: string
): CompiledBlueprintStatus {
  const blueprintPath = resolveBlueprintPath(customPath);

  if (!fs.existsSync(blueprintPath)) {
    return {
      available: false,
      blueprintPath,
      blueprintSha256: null,
      plutusVersion: null,
      vaultValidator: null,
      escrowValidator: null,
      reason:
        "BLUEPRINT_UNAVAILABLE: Compiled CIP-57 blueprint (blueprint/plutus.json) is absent. Run `just build` with Aiken installed.",
    };
  }

  try {
    const raw = fs.readFileSync(blueprintPath, "utf8");
    const blueprintSha256 = crypto
      .createHash("sha256")
      .update(raw, "utf8")
      .digest("hex");
    const parsed = JSON.parse(raw) as {
      preamble?: { plutusVersion?: string };
      validators?: Array<{
        title?: unknown;
        hash?: unknown;
        compiledCode?: unknown;
      }>;
    };

    if (!parsed || !Array.isArray(parsed.validators)) {
      return {
        available: false,
        blueprintPath,
        blueprintSha256: null,
        plutusVersion: null,
        vaultValidator: null,
        escrowValidator: null,
        reason:
          "BLUEPRINT_UNAVAILABLE: blueprint/plutus.json is malformed (missing validators array).",
      };
    }

    const findValidator = (title: string): CompiledValidatorEntry | null => {
      const entry = parsed.validators?.find(
        (v) =>
          v &&
          v.title === title &&
          typeof v.hash === "string" &&
          v.hash.length > 0 &&
          typeof v.compiledCode === "string" &&
          v.compiledCode.length > 0
      );
      if (!entry) return null;
      return {
        title: entry.title as string,
        hash: entry.hash as string,
        compiledCode: entry.compiledCode as string,
      };
    };

    const vaultValidator = findValidator(REQUIRED_VALIDATORS.vault);
    const escrowValidator = findValidator(REQUIRED_VALIDATORS.escrow);

    if (!vaultValidator || !escrowValidator) {
      return {
        available: false,
        blueprintPath,
        blueprintSha256,
        plutusVersion: parsed.preamble?.plutusVersion ?? null,
        vaultValidator,
        escrowValidator,
        reason: `BLUEPRINT_UNAVAILABLE: blueprint/plutus.json is missing required validators (${REQUIRED_VALIDATORS.vault} and/or ${REQUIRED_VALIDATORS.escrow}).`,
      };
    }

    return {
      available: true,
      blueprintPath,
      blueprintSha256,
      plutusVersion: parsed.preamble?.plutusVersion ?? "v3",
      vaultValidator,
      escrowValidator,
      reason: "Compiled CIP-57 blueprint verified.",
    };
  } catch {
    return {
      available: false,
      blueprintPath,
      blueprintSha256: null,
      plutusVersion: null,
      vaultValidator: null,
      escrowValidator: null,
      reason:
        "BLUEPRINT_UNAVAILABLE: Failed to parse blueprint/plutus.json as valid CIP-57 JSON.",
    };
  }
}
