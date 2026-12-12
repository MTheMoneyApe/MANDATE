# MANDATE Web

Run these commands from the repository root:

```bash
just frontend
just frontend-build
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run test
```

`just frontend` builds the Aiken blueprint and the MeshJS package, then starts
Next.js on `http://127.0.0.1:3000`. `just frontend-build` produces the production
bundle and exits. Start either recipe before running the standalone web checks
on a fresh checkout so the linked MeshJS package has been built.

[Environment placeholders](.env.example) are server-side. Leave network
providers, public deployment manifest and the optional quant service blank
unless you have an authorized configuration.

Enable evaluated unsigned preparation only for local Yaci (magic 42):

```bash
MANDATE_ENABLE_YACI_PREPARE=1 just frontend
```

The [M06 E2E report](../../docs/M06_INTEGRATED_E2E.md) documents how to run
the serial wallet-to-Yaci workflow. Mainnet and Preprod preparation remains
blocked in this release candidate.
