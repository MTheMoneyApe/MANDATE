import { deserializeAddress, type IFetcher, type UTxO } from "@meshsdk/core";

const BPS = 10_000n;

export type SimulatedPool = {
  ref: UTxO["input"];
  feeBps: bigint;
};

export function simulatedSwap(
  reserveIn: bigint, reserveOut: bigint, offered: bigint, minimum: bigint, feeBps: bigint,
) {
  if (reserveIn <= 0n || reserveOut <= 0n || offered <= 0n || minimum <= 0n) {
    throw new Error("SIMULATED DEX requires positive atomic amounts");
  }
  if (feeBps < 0n || feeBps >= BPS) throw new Error("SIMULATED DEX fee out of range");

  // Keep the entire fee in the reserve. Round output down once, in ask atoms.
  const effective = offered * (BPS - feeBps);
  const received = reserveOut * effective / (reserveIn * BPS + effective);
  if (received < minimum) throw new Error("SIMULATED DEX quote below order minimum");
  return { received, nextIn: reserveIn + offered, nextOut: reserveOut - received };
}

/** Test-only, key-custodied pool. The exact live out-ref pins the reserves for this fill. */
export async function simulatedFill(
  provider: Pick<IFetcher, "fetchAddressUTxOs">, maker: string, pool: SimulatedPool,
  offerUnit: string, askUnit: string, offered: bigint, minimum: bigint,
) {
  const credential = deserializeAddress(maker);
  if (!credential.pubKeyHash || credential.scriptHash || offerUnit === askUnit ||
      (offerUnit !== "lovelace" && askUnit !== "lovelace")) {
    throw new Error("SIMULATED DEX requires a key custodian and an ADA/native-token pair");
  }
  const reserves = (await provider.fetchAddressUTxOs(maker)).find(({ input }) =>
    input.txHash === pool.ref.txHash && input.outputIndex === pool.ref.outputIndex,
  );
  if (!reserves || reserves.output.address !== maker || reserves.output.amount.length !== 2 ||
      reserves.output.dataHash || reserves.output.plutusData || reserves.output.scriptRef) {
    throw new Error("SIMULATED DEX reserve UTxO unavailable or invalid");
  }
  const amount = (unit: string) => BigInt(reserves.output.amount.find((asset) => asset.unit === unit)?.quantity ?? "0");
  const { received, nextIn, nextOut } = simulatedSwap(
    amount(offerUnit), amount(askUnit), offered, minimum, pool.feeBps,
  );
  return { maker, reserves, received, value: { [offerUnit]: nextIn, [askUnit]: nextOut } };
}
