# M11-G.1B · Paginated tUSDM, Minswap V2 Pool, and Preprod Oracle Discovery

Read-only, fail-closed Preprod discovery implemented in [m11_preprod_discovery.py](../scripts/m11_preprod_discovery.py) with offline regression tests in [test_m11_g1b_discovery.py](../scripts/test_m11_g1b_discovery.py).

## Scope & Security Controls

- **Native curl transport & credential protections**: Reuses the reviewed M11-G.1 pattern (`getpass.getpass` with `GetPassWarning` -> `TTY_REQUIRED`, `[!-~]+` -> `KEY_FORMAT`, `1.1s` rate limit, `curl -q --silent --proto =https --max-time 20 --max-redirs 0 --retry 0 --header @-`, `shell=False`, `stderr=DEVNULL`, `env={"PATH": "/usr/bin:/bin"}`, response secret-echo rejection -> `RESPONSE_BLOCKED`, `/genesis` `network_magic == 1`, `/blocks/latest` freshness `<= 300s`).
- **Paginated tUSDM discovery**: Queries `/assets/16a55b2a349361ff88c03788f93e1e966e5d689605d044fef722ddde0014df10745553444d/addresses` across all pages (`count=100`, `page=1..max_holder_pages`) without stopping at 100 sampled candidates. Explicit truncation sets `BLOCKED` (`TUSDM_HOLDERS_TRUNCATED`).
- **Minswap V2 pool + MSP matching**: Decodes each holder address's Bech32 payment credential locally and selects script addresses matching `d6ba9b7509eac866288ff5072d2a18205ac56f744bc82dcd808cb8fe`. Paginates UTxOs and requires BOTH `tUSDM > 0` and official `MSP` (`d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b4d5350`) `== 1`.
- **Pool validation**: Validates inline `PoolV2.Datum` (`asset_a`, `asset_b`, `total_liquidity > 0`, `reserve_a > 0`, `reserve_b > 0`, UTxO reserve reconciliation, directional fee numerators `< 10000`, dynamic fee flag, and block timestamp `<= tip_time`).
- **Alternative Preprod oracle sources**:
  - **Charli3 Push Oracle (legacy)** (`OracleFeed` `4f7261636c6546656564`): `ADA-CHARLI3`, `ADA-USD`, `SHEN-USD`, `USDM-USD`.
  - **Charli3 ODV Pull Oracle** (`C3AS` `43334153`): `ADA-USD ODV`, `USDM-ADA ODV`.
  - **Orcfax**: `BLOCKED` (`ORCFAC_PREPROD_UNDEPLOYED`) — official Orcfax deployment table (`docs.orcfax.io/consume`) lists `preprod: n/a` (deployed only on `preview` and `mainnet`).
- **Verdicts**: Emits explicit `PASS` or `BLOCKED` per pool, per oracle, and overall without inventing prices, liquidity, or fake feeds.

## WSL2 Execution Block (Read-Only)

Run from the repository root in an interactive WSL2 terminal with Python 3 and `curl` (>= 7.55):

```bash
set +x
umask 077
out=$(mktemp -d "$HOME/mandate-m11g1b.XXXXXX") || exit 1
python3 scripts/m11_preprod_discovery.py --out "$out/m11g1b-report.json" > "$out/m11g1b-evidence.jsonl" && \
  sha256sum "$out/m11g1b-report.json" "$out/m11g1b-evidence.jsonl" && \
  python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(json.dumps(d["verdict"], indent=2))' "$out/m11g1b-report.json"
printf '%s\n' "$out"
```
