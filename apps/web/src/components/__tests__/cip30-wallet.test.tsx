import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  detectCip30Wallets,
  readCip30WalletSnapshot,
  type Cip30WalletApi,
} from "@/lib/wallet/cip30";
import { WalletProvider, useWallet } from "@/components/wallet/wallet-provider";

// Valid CBOR hex for 15_000_000 lovelace (15 ADA) = uint32 0x00e4e1c0 -> 1a00e4e1c0
const CBOR_15_ADA = "1a00e4e1c0";
// Valid CBOR hex for a UTxO tuple: [[h'01020304', 0], [h'00aabb', 15000000]]
// 82 (array 2)
//   82 (input array 2) 44 01020304 (bytes 4) 00 (index 0)
//   82 (output array 2) 43 00aabb (address bytes 3) 1a 00e4e1c0 (15 ADA)
const CBOR_UTXO_15_ADA = "8282440102030400824300aabb1a00e4e1c0";

function makeMockApi(overrides?: Partial<Cip30WalletApi>): Cip30WalletApi {
  return {
    getNetworkId: vi.fn().mockResolvedValue(0),
    getBalance: vi.fn().mockResolvedValue(CBOR_15_ADA),
    getUtxos: vi.fn().mockResolvedValue([CBOR_UTXO_15_ADA]),
    getUsedAddresses: vi.fn().mockResolvedValue(["00aabbccdd"]),
    getUnusedAddresses: vi.fn().mockResolvedValue(["00eeff1122"]),
    getChangeAddress: vi.fn().mockResolvedValue("00aabbccdd"),
    signTx: vi.fn(),
    submitTx: vi.fn(),
    ...overrides,
  };
}

describe("CIP-30 Wallet Integration (MOCKED test doubles)", () => {
  it("detects injected wallets and decodes BigInt balance and UTxOs without calling signTx/submitTx", async () => {
    const api = makeMockApi();
    const fakeWin = {
      cardano: {
        lace: {
          name: "Lace",
          apiVersion: "0.1.0",
          enable: vi.fn().mockResolvedValue(api),
        },
      },
    } as unknown as Window & { cardano?: Record<string, unknown> };

    const detected = detectCip30Wallets(fakeWin);
    expect(detected).toHaveLength(1);
    expect(detected[0].id).toBe("lace");

    const { snapshot } = await readCip30WalletSnapshot({
      walletId: "lace",
      win: fakeWin,
      verifyPreprod: async () => ({
        verifiedOnPreprod: true,
        status: "LIVE",
        reason: "Verified on Preprod",
      }),
    });

    expect(snapshot.networkId).toBe(0);
    expect(snapshot.networkStatus).toBe("PREPROD_VERIFIED");
    expect(snapshot.lovelace).toBe("15000000");
    expect(snapshot.utxos).toHaveLength(1);
    expect(snapshot.utxos[0].txHash).toBe("01020304");
    expect(api.signTx).not.toHaveBeenCalled();
    expect(api.submitTx).not.toHaveBeenCalled();
  });

  it("blocks Mainnet (networkId === 1) unconditionally", async () => {
    const api = makeMockApi({ getNetworkId: vi.fn().mockResolvedValue(1) });
    const fakeWin = {
      cardano: {
        eternl: { name: "Eternl", enable: vi.fn().mockResolvedValue(api) },
      },
    } as unknown as Window & { cardano?: Record<string, unknown> };

    const { snapshot } = await readCip30WalletSnapshot({
      walletId: "eternl",
      win: fakeWin,
    });

    expect(snapshot.networkId).toBe(1);
    expect(snapshot.networkStatus).toBe("MAINNET_BLOCKED");
  });

  it("refuses to trust networkId === 0 as Preprod when independent verification fails or is unavailable", async () => {
    const api = makeMockApi({ getNetworkId: vi.fn().mockResolvedValue(0) });
    const fakeWin = {
      cardano: {
        vespr: { name: "VESPR", enable: vi.fn().mockResolvedValue(api) },
      },
    } as unknown as Window & { cardano?: Record<string, unknown> };

    const unverified = await readCip30WalletSnapshot({
      walletId: "vespr",
      win: fakeWin,
      verifyPreprod: async () => ({
        verifiedOnPreprod: false,
        status: "LIVE",
        reason: "UTxO not found on Preprod (likely Preview/Devnet).",
      }),
    });
    expect(unverified.snapshot.networkStatus).toBe("TESTNET_UNVERIFIED");

    const unavailable = await readCip30WalletSnapshot({
      walletId: "vespr",
      win: fakeWin,
      verifyPreprod: async () => ({
        verifiedOnPreprod: false,
        status: "UNAVAILABLE",
        reason: "Provider offline.",
      }),
    });
    expect(unavailable.snapshot.networkStatus).toBe("PROVIDER_UNAVAILABLE");
  });

  it("handles user rejection, account changes, and discards stale async responses on disconnect", async () => {
    let resolveEnable!: (api: Cip30WalletApi) => void;
    const delayedEnable = new Promise<Cip30WalletApi>((res) => {
      resolveEnable = res;
    });

    const changeAddrMock = vi
      .fn<() => Promise<string>>()
      .mockResolvedValueOnce("00aaaa1111")
      .mockResolvedValueOnce("00bbbb2222");

    const liveApi = makeMockApi({ getChangeAddress: changeAddrMock });

    (window as unknown as { cardano?: Record<string, unknown> }).cardano = {
      slowwallet: {
        name: "SlowWallet",
        enable: () => delayedEnable,
      },
      rejectwallet: {
        name: "RejectWallet",
        enable: () => Promise.reject({ code: -3, info: "User declined access" }),
      },
      goodwallet: {
        name: "GoodWallet",
        enable: () => Promise.resolve(liveApi),
      },
    };

    function Harness() {
      const w = useWallet();
      return (
        <div>
          <span data-testid="mode">{w.snapshot.connectionMode}</span>
          <span data-testid="addr">{w.snapshot.changeAddressHex ?? "none"}</span>
          <span data-testid="err">{w.snapshot.error ?? "none"}</span>
          <span data-testid="notice">{w.accountChangedNotice ?? "none"}</span>
          <button onClick={() => void w.connectWallet("slowwallet")}>
            ConnectSlow
          </button>
          <button onClick={() => void w.connectWallet("rejectwallet")}>
            ConnectReject
          </button>
          <button onClick={() => void w.connectWallet("goodwallet")}>
            ConnectGood
          </button>
          <button onClick={() => void w.refreshWallet()}>Refresh</button>
          <button onClick={() => w.disconnectWallet()}>Disconnect</button>
        </div>
      );
    }

    const user = userEvent.setup();
    render(
      <WalletProvider
        verifyPreprod={async () => ({
          verifiedOnPreprod: true,
          status: "LIVE",
          reason: "Preprod OK",
        })}
      >
        <Harness />
      </WalletProvider>
    );

    // 1. User rejection
    await user.click(screen.getByText("ConnectReject"));
    await waitFor(() => {
      expect(screen.getByTestId("err").textContent).toMatch(/rejected/i);
    });

    // 2. Stale async response discarded after disconnect
    await user.click(screen.getByText("ConnectSlow"));
    await user.click(screen.getByText("Disconnect"));
    resolveEnable(makeMockApi());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("mode").textContent).toBe("disconnected");

    // 3. Connect good wallet then detect account change on refresh
    await user.click(screen.getByText("ConnectGood"));
    await waitFor(() => {
      expect(screen.getByTestId("addr").textContent).toBe("00aaaa1111");
    });

    await user.click(screen.getByText("Refresh"));
    await waitFor(() => {
      expect(screen.getByTestId("addr").textContent).toBe("00bbbb2222");
      expect(screen.getByTestId("notice").textContent).toMatch(
        /account changed/i
      );
    });
  });
});
