from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Safe = Annotated[int, Field(ge=0, le=2**53-1)]
Atoms = Annotated[int, Field(ge=0, le=2**64-1)]
Ratio = Annotated[int, Field(gt=0, le=10**18)]
Bps = Annotated[int, Field(ge=0, lt=10_000)]
TxHash = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
KeyHash = Annotated[str, Field(pattern=r"^[a-f0-9]{56}$")]
Thread = Annotated[str, Field(pattern=r"^[a-f0-9]{120}$")]
VaultId = Annotated[str, Field(min_length=1, max_length=128)]


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class Ref(Strict):
    transaction_id: TxHash
    output_index: Annotated[int, Field(ge=0, le=65535)]


class Asset(Strict):
    policy: Annotated[str, Field(pattern=r"^(?:[a-f0-9]{56})?$")]
    name: Annotated[str, Field(pattern=r"^(?:[a-f0-9]{2}){0,32}$")]


class ProposalRequest(Strict):
    vaultId: VaultId
    vaultRef: Ref
    threadNftUnit: Thread
    expectedNonce: Safe
    policyVersion: Safe


class Oracle(Strict):
    ref: Ref
    sequence: Safe
    observed_at_ms: Safe
    numerator: Ratio
    denominator: Ratio
    policy: KeyHash
    script: KeyHash
    name: Literal["4d414e444154455f4f5241434c455f5631"]
    updater: KeyHash
    offer: Asset
    ask: Asset
    offer_decimals: Annotated[int, Field(ge=0, le=18)]
    ask_decimals: Annotated[int, Field(ge=0, le=18)]


class Sample(Strict):
    timestamp_ms: Safe
    token_ada_numerator: Ratio
    token_ada_denominator: Ratio


class Limits(Strict):
    max_trade_lovelace: Atoms
    max_daily_lovelace: Atoms
    max_trade_bps: Annotated[int, Field(ge=1, le=10_000)]
    max_slippage_bps: Bps
    max_trades_per_day: Safe
    min_vault_lovelace: Atoms
    max_oracle_age_ms: Safe
    cooldown_ms: Safe
    max_order_lifetime_ms: Safe
    max_validity_ms: Safe


class Snapshot(Strict):
    abi_version: Literal[3]
    network: Literal["preprod", "preview", "yaci"]
    observed_at_ms: Safe
    vault: ProposalRequest
    state: Literal["Idle", "PendingRebalance"]
    agent_valid_until_ms: Safe | None
    budget_day: Safe
    trades_used: Safe
    lovelace_used: Atoms
    last_execution_end_ms: Safe | None
    offer_balance: Atoms
    ask_balance: Atoms
    limits: Limits
    oracle: Oracle
    interval_ms: Annotated[int, Field(ge=1000, le=86_400_000)]
    history: Annotated[list[Sample], Field(max_length=1024)]
    fixed_fee_lovelace: Atoms
    variable_fee_bps: Bps


class BacktestRequest(Strict):
    pair: Annotated[str, Field(min_length=1, max_length=48)]
    lookbackDays: Annotated[int, Field(ge=1, le=365)]
    driftThresholdBps: Bps
