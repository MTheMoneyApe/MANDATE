"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { useWallet } from "./wallet-provider";
import { formatAda, shortHash } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

function networkBadgeVariant(status: string) {
  if (status === "PREPROD_VERIFIED") return "positive" as const;
  if (status === "MAINNET_BLOCKED") return "critical" as const;
  if (status === "TESTNET_UNVERIFIED" || status === "PROVIDER_UNAVAILABLE") {
    return "warning" as const;
  }
  return "neutral" as const;
}

export function WalletConnectButton() {
  const {
    detectedWallets,
    snapshot,
    isConnecting,
    isRefreshing,
    accountChangedNotice,
    connectWallet,
    refreshWallet,
    disconnectWallet,
    refreshDetectedWallets,
  } = useWallet();
  const [open, setOpen] = useState(false);

  const isConnected = snapshot.connectionMode === "cip30";

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) refreshDetectedWallets();
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant={isConnected ? "outline" : "secondary"}
          size="sm"
          aria-label={
            isConnected
              ? `CIP-30 Wallet ${snapshot.walletName} connected`
              : "Connect CIP-30 Wallet"
          }
          className="font-mono text-[11px]"
        >
          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
          {isConnected ? (
            <span className="flex items-center gap-1.5">
              <span>{snapshot.walletName}</span>
              <span className="hidden sm:inline text-fg-muted">
                · {formatAda(snapshot.lovelace, 2)}
              </span>
            </span>
          ) : (
            <span>Connect Wallet</span>
          )}
        </Button>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>CIP-30 Cardano Wallet (Read-Only · M05-B)</DialogTitle>
          <DialogDescription>
            Connect explicitly to inspect addresses, balances, native assets,
            UTxOs, and network ID. Signing (<code className="font-mono">signTx</code>)
            and submission (<code className="font-mono">submitTx</code>) are
            unconditionally disabled.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4 text-xs">
          {snapshot.error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] p-3 text-[var(--status-critical)]"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{snapshot.error}</span>
            </div>
          )}

          {accountChangedNotice && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-[var(--status-warning)]"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{accountChangedNotice}</span>
            </div>
          )}

          {isConnected ? (
            <div className="space-y-3">
              <div className="rounded-md border border-border-subtle bg-subtle p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-fg-primary">
                    {snapshot.walletName}
                  </span>
                  <Badge variant={networkBadgeVariant(snapshot.networkStatus)}>
                    {snapshot.networkStatus}
                  </Badge>
                </div>

                <dl className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div>
                    <dt className="text-fg-muted">CIP-30 Network ID</dt>
                    <dd className="font-mono text-fg-primary">
                      {snapshot.networkId === 0
                        ? "0 (Testnet)"
                        : snapshot.networkId === 1
                          ? "1 (Mainnet — BLOCKED)"
                          : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">ADA Balance</dt>
                    <dd className="font-mono text-fg-primary">
                      {formatAda(snapshot.lovelace, 2)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">UTxOs / Native Assets</dt>
                    <dd className="font-mono text-fg-primary">
                      {snapshot.utxos.length} UTxOs · {snapshot.assets.length}{" "}
                      assets
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Change Address (hex)</dt>
                    <dd className="font-mono text-fg-primary">
                      {snapshot.changeAddressHex
                        ? shortHash(snapshot.changeAddressHex, 10, 6)
                        : "—"}
                    </dd>
                  </div>
                </dl>

                <p className="border-t border-border-subtle pt-2 text-[11px] text-fg-secondary">
                  {snapshot.networkReason}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isRefreshing}
                  onClick={() => void refreshWallet()}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                  Refresh Account
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    disconnectWallet();
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Disconnect
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-fg-primary">
                  Detected Browser Wallets ({detectedWallets.length})
                </span>
                <button
                  type="button"
                  onClick={refreshDetectedWallets}
                  className="text-[11px] text-fg-muted hover:text-fg-primary cursor-pointer"
                >
                  Rescan
                </button>
              </div>

              {detectedWallets.length === 0 ? (
                <div className="rounded-md border border-border-subtle bg-subtle p-4 text-center space-y-1.5">
                  <p className="font-medium text-fg-primary">
                    No CIP-30 wallet extension detected
                  </p>
                  <p className="text-[11px] text-fg-muted">
                    Install Eternl, Lace, VESPR, or Nami in a desktop browser to
                    connect a real Preprod wallet. Auto-reconnect is disabled.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {detectedWallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      disabled={isConnecting}
                      onClick={() => void connectWallet(w.id)}
                      className="flex w-full items-center justify-between rounded-md border border-border-subtle bg-canvas px-3.5 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-subtle cursor-pointer disabled:opacity-50"
                    >
                      <div>
                        <div className="font-medium text-fg-primary">
                          {w.name}
                        </div>
                        <div className="font-mono text-[11px] text-fg-muted">
                          window.cardano.{w.id} · CIP-30 v{w.apiVersion}
                        </div>
                      </div>
                      <Badge variant="neutral">
                        {isConnecting ? "Connecting..." : "Connect"}
                      </Badge>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-canvas p-2.5 text-[11px] text-fg-muted">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Read-only connection: no signing or submission calls exist in
                  M05-B.
                </span>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
