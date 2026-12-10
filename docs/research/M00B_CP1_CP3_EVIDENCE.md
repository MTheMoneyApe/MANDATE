# M00B · Evidencia CP1 y CP3

Fecha: 2026-12-10 UTC. Ejecución: Codex Cloud.

## Gate 0 · Línea base

| Comprobación | Resultado |
|---|---|
| `git ls-remote --symref origin HEAD refs/heads/main` | `HEAD` apunta a `refs/heads/main`, SHA `613e5c87b9616cc13e5bc8e7fc924eded97800ab`. |
| `git status --short --branch` | `## main...origin/main` sin archivos pendientes en el checkout publish de la misión 00A. Ese checkout se usó para trabajar. |
| `git log -1 --format='%H %T'` | `613e5c87b9616cc13e5bc8e7fc924eded97800ab 9ddb0995d299f7aecbaa1a88489c5d6bd48d1289` |
| `git rev-list --max-parents=0 HEAD` | `613e5c87b9616cc13e5bc8e7fc924eded97800ab`. HEAD coincide con el commit raíz. |
| `git switch -c docs/m00b-contracts-cloud-feasibility` | `Switched to a new branch 'docs/m00b-contracts-cloud-feasibility'`. |

El remoto público se confirmó como `https://github.com/MTheMoneyApe/MANDATE.git`. El otro checkout de arranque, `/workspace/MANDATE`, seguía en la rama sin commits `work` y quedó intacto.

## Gates 1–3 · Dependencias y autorización

Se revisaron los nueve archivos solicitados, incluidos AGENTS.md y Justfile. Se comprobaron los tags con `git rev-parse v0.1.0^{commit} v0.2.0^{commit}` y los metadatos de npm con `npm view @contracts-library/meshjs@0.2.0 version gitHead peerDependencies dist.integrity --json`. El paquete instalado se importó con Node y expuso `smartWalletScript`, `walletMintParts`, `walletSpendParts`, `walletUpdatePermissionsParts` y los demás builders descritos en el informe. El scaffold usa Gift Card y Settings. La presencia de exportaciones Smart Wallet en la biblioteca npm no vincula ni despliega un vault.

## Gates 4–5 · Verificación

Primero se inspeccionaron los cuatro Justfiles y se ejecutó `just -f "$f" --list` para cada uno. Se usó un directorio temporal para los artefactos, con Aiken y Just verificados e instalados allí. Las rutas de trabajo de las órdenes se indican en la tabla.

| Orden | Estado | Salida / conteo |
|---|---|---|
| `just build` (primera ejecución) | BLOCKED | Exit 1. `Read-only file system (os error 30)` al resolver dependencias Aiken. |
| `aiken build` y `aiken check` en `on-chain/` (sin XDG_CACHE_HOME) | BLOCKED | Exit 1 cada una. Mismo error de escritura al resolver. |
| `XDG_CACHE_HOME=/tmp/m00b/cache just build` | PASS | Exit 0. `Summary 0 errors, 0 warnings`, `Bundled 4 validators from blueprint.`, `Build complete`. |
| `aiken build` en `on-chain/`, con caché escribible | PASS | `Generating project's blueprint (./plutus.json)`, `Summary 0 errors, 0 warnings`. El build agregado también ejecutó esta orden y salió 0. |
| `XDG_CACHE_HOME=/tmp/m00b/cache aiken check` en `on-chain/` | PASS | Exit 0. `Summary 7 checks, 0 errors, 0 warnings`. Incluye los casos de rechazo esperados. |
| `just -f on-chain/Justfile test` | PASS | Exit 0. `Summary 7 checks, 0 errors, 0 warnings`. |
| `just test-off-chain` (antes del blueprint) | PASS parcial | Exit 0. `6 passed \| 4 skipped (10)`. Tres casos dependen del blueprint y uno del devnet. |
| `npm test` en `off-chain/` (con blueprint) | PASS unitario | Exit 0. `9 passed \| 1 skipped (10)`. El caso omitido es el E2E con devnet. |
| `npm run typecheck` en `off-chain/` | PASS | Exit 0. Prebuild de 4 validadores y `tsc --noEmit` sin diagnósticos. El chequeo previo con blueprint ausente también salió 0. |
| `aiken check --match-tests smart_wallet` en upstream `onchain/` | NOT RUN (selección vacía) | Exit 0 con 0 pruebas y 1 warning. Se repitió sin filtro. |
| `aiken check` en upstream `onchain/`, tag v0.2.0 | PASS | Exit 0. `204 checks, 0 errors, 0 warnings`, 204 pasadas, 0 fallidas, incluidas 130 de módulos `smart_wallet/` (55 adversariales). |
| `docker --host=unix:///var/run/docker.sock info --format '{{.ServerVersion}}'` | PASS | `29.9.2`. |
| `docker --host=unix:///var/run/docker.sock run --rm hello-world` | PASS | Exit 0. `Hello from Docker!`. Digest `sha256:d773b3043ff195081ca084bcc8fa6864d64eb87ae53025ef26286eb397ef89f9`. |
| `gh api repos/MTheMoneyApe/MANDATE/actions/workflows` | PASS de lectura | `total_count: 0`. Estado de permisos Actions: HTTP 403. Ejecución en Actions: NOT RUN. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration` (Yaci instalado, HOME temporal) | FAIL de arranque / E2E BLOCKED | Exit 1. `java.nio.file.FileSystemException: /home/agent/.yaci-cli: Read-only file system`. No llegó a ejecutar las aserciones. |

El segundo intento con `HOME=/tmp/m00b/yaci-home YACI_CLI_HOME=/tmp/m00b/yaci-runtime CARDANO_INIT_REQUIRE_DEVNET=1 just test` corrigió la ruta de escritura. Exit 1 al final: `timed out waiting for the devnet node and indexer`. El descargador nativo registró `java.net.UnknownHostException: github.com`; Aiken pasó 7 pruebas y Vitest pasó 9, con el E2E omitido durante la fase unitaria. `curl -fsSLI` a los releases de node e indexer devolvió HTTP 200 a través del proxy. El tercer intento instruyó al ejecutable nativo para usar el proxy HTTPS y la truststore Java del sistema, con un wrapper temporal fuera del checkout. Se comprobaron los binarios descargados de node, CLI, submit-api y el indexador N2C frente a los archivos de release verificados por SHA-256.

Tras configurar el proxy, `CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration` salió 0. La salida incluyó `Devnet integration smoke test passed.`, `Test Files  3 passed (3)` y `Tests  10 passed (10)`. El caso en cadena confirmó la inicialización de Settings, creación de Gift Card, rechazo de canje durante pausa y canje después de reactivar. Se usaron exclusivamente activos del faucet efímero.

Con el mismo wrapper y cachés, `CARDANO_INIT_REQUIRE_DEVNET=1 just test` terminó con exit 0 y `✓ All tests passed`. Pasaron las 7 pruebas Aiken. La fase unitaria de Mesh pasó 9 y omitió 1. La fase con Yaci pasó el smoke y las 10 pruebas Mesh, con cero omitidas. Las dos fases reutilizan las mismas nueve pruebas unitarias, por lo que no se suman como casos distintos.

No se realizaron transacciones en Preprod. Los hashes, interfaces y matriz están en [ContractsLibrary](CONTRACTS_LIBRARY_FEASIBILITY.md). La estrategia de runner está en [Infraestructura](CLOUD_INFRASTRUCTURE_FEASIBILITY.md).

Fuentes: [línea base MANDATE](https://github.com/MTheMoneyApe/MANDATE/tree/613e5c87b9616cc13e5bc8e7fc924eded97800ab) · [tag ContractsLibrary v0.2.0](https://github.com/input-output-hk/contracts-library/tree/v0.2.0) · [npm Mesh bindings](https://registry.npmjs.org/@contracts-library%2fmeshjs/0.2.0).
