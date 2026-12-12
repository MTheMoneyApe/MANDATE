# M11-B · Preflight remoto Preprod unsigned

Base exacta `88ed59348b1b631c8c6cf3241b3293e9efeff3cf`, coincidente con `origin/main` y con el objeto apuntado por el tag anotado `v0.1.0-hackathon`. `git tag -v v0.1.0-hackathon` devolvió `error: no signature found`. Se verificó la referencia remota y su commit, sin atestación GPG. `just build` reconstruyó 13 entradas del blueprint. SHA-256 `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`, igual al de M08. Vault ABI v3 y los validadores se conservan.

## Resultado por gate

| Gate | Decisión | Evidencia |
| --- | --- | --- |
| 0 · Baseline | GO | Base, tag, AGENTS.md, build y 134/134 Aiken verificados. |
| 1 · Red, tip y parámetros | BLOCKED en Cloud | WSL2 HTTP 200 comunicado por el operador. Sin consulta autenticada, tip o parámetros vivos verificados por esta ejecución. |
| 2 · Proveedor remoto | GO local | Lecturas Blockfrost Preprod y evaluación Blockfrost u Ogmios seleccionable. Transporte Ogmios HTTPS/WSS implementado. El endpoint Demeter de una cuenta real queda pendiente. |
| 3 · UTxOs y financiación | BLOCKED en Preprod | Validación local de siete referencias distintas, dirección, ADA puro y colateral. Faltan referencias financiadas y verificación de propiedad on-chain en Preprod. |
| 4 · Cinco cuerpos y presupuesto | BLOCKED en Preprod | Cinco cuerpos y dos evaluaciones de bytecode verificados offline. Fees, min-ADA, ExUnits, tamaños y hashes Preprod pendientes de la corrida viva. |
| 5 · ABI y controles | GO offline | Reusa derivación y datums M07-A, mantiene payout fijo, Thread NFT, feed inicial y escrow **SIMULATED DEX**. Sin cambios on-chain. |
| 6 · Tests | GO offline, BLOCKED en Preprod | 134 Aiken y 22 MeshJS aprobadas, incluidas 5 nuevas. Las 6 pruebas que requieren transacciones Yaci quedaron omitidas para mantener cero firmas y envíos. |
| 7 · Entrega | GO para revisión | Rama `feat/m11b-remote-preprod-preflight`, PR contra `main`. El despliegue y la ejecución Preprod siguen bloqueados. |

Minswap permanece NO-GO. Mainnet permanece bloqueada. Esta misión no ejecutó firmas ni submissions, tampoco en Yaci, y no cambió Vercel o Railway.

## Evidencia literal

Los dos probes de Cloud fueron de solo lectura y sin clave. Ambos fallaron antes de TLS. La confirmación de WSL2 sobre HTTP 200 no incluye en esta ejecución un tip autenticado, una lectura de los siete out-refs ni una evaluación viva.

```text
https://cardano-preprod.blockfrost.io/api/v0/health
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403
https://preprod.koios.rest/api/v1/tip
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403

scripts/m11-preprod-remote.sh: line 9: BLOCKFROST_PREPROD_PROJECT_ID: Provide a Blockfrost Preprod project ID locally
exit=1 result_directory_exists=no
```

| Comando | Resultado |
| --- | --- |
| `just build` | Salida 0. 13 entradas CIP-57. |
| `just test-on-chain` | Salida 0. `Summary 134 checks, 0 errors, 0 warnings`. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `off-chain/node_modules/.bin/tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --typeRoots off-chain/node_modules/@types off-chain/scripts/remote-preprod.ts off-chain/src/remote-preprod.test.ts` | Salida 0. |
| `npm --prefix off-chain test` | Salida 0. `Tests  22 passed \| 6 skipped (28)`. |
| `bash -n scripts/m11-preprod-remote.sh` | Salida 0. |

El test Scalus local ejercitó los dos minting policies reales con datos sintéticos etiquetados. También construyó las tres publicaciones con MeshJS y comprobó que serializan sin testigos de clave. Los casos adversariales incluyen red Mainnet, reutilización de inputs, titular incorrecto, tokens, datum, referencia inesperada, fondos insuficientes, timestamp del oráculo desplazado, presupuestos inválidos, época incoherente y tip Ogmios que no coincide. Los fixtures no alimentan el entry point vivo.

## Preparación desde WSL2 autorizado

Usar Node 24, npm, Aiken 1.1.24, just y los prerrequisitos de build del repo. Preparar las wallets de prueba y sus UTxOs desde el entorno autorizado. Solo se necesita un ID de proyecto Blockfrost Preprod. No pasar mnemónicos ni claves privadas. El proceso comprueba que la credencial pública de pago de la dirección coincide con el rol esperado en el ledger. La posesión de la clave privada no se prueba en un preflight unsigned.

Exportar las variables públicas de M06-C y M07-A en `$HOME/.config/mandate/preprod-public.env`. Reservar y revisar exactamente estos inputs.

| Uso | Variables |
| --- | --- |
| Dos seeds | `PREPROD_VAULT_SEED`, `PREPROD_ORACLE_SEED` |
| Tres publicaciones | `PREPROD_VAULT_REF_FUNDING`, `PREPROD_ORACLE_REF_FUNDING`, `PREPROD_ESCROW_REF_FUNDING` |
| Dos colaterales | `PREPROD_VAULT_COLLATERAL`, `PREPROD_ORACLE_COLLATERAL` |
| Identidades y destino | `PREPROD_OWNER_ADDRESS`, `PREPROD_OWNER_KEY_HASH`, `PREPROD_PUBLISHER_ADDRESS`, `PREPROD_ORACLE_KEY_HASH`, `PREPROD_PAYOUT_ADDRESS` |
| Referencias y cambio | `PREPROD_REFERENCE_CUSTODIAN`, `PREPROD_REF_CHANGE_ADDRESS`, con credenciales distintas |

Las tres publicaciones se pagan desde la dirección de cambio de referencias. Seed y colateral del vault deben pertenecer al dueño. Seed y colateral Oracle deben pertenecer al publicador. Cada UTxO debe estar vivo y contener solo ADA, sin datum ni referencia de script. Los pagos deben cubrir capital, min-ADA, comisión y cambio. Usar el perfil de JSON revisado de M07-A. El publicador debe contrastar la fuente, precio y timestamp de la observación. Blockfrost autentica acceso a su API y aporta estado de red, pero el dato de mercado inicial lo proporciona el operador. [Formato y financiación M07-A](M07_PREPROD.md)

```bash
git fetch origin feat/m11b-remote-preprod-preflight
git switch --detach origin/feat/m11b-remote-preprod-preflight
npm --prefix off-chain ci
just build
source "$HOME/.config/mandate/preprod-public.env"
read -rsp 'Blockfrost Preprod project ID: ' BLOCKFROST_PREPROD_PROJECT_ID
printf '\n'
export BLOCKFROST_PREPROD_PROJECT_ID
# Fijar PREPROD_ORACLE_OBSERVED_AT_UTC a la hora UTC de la observación revisada.
# Ejemplo de formato: YYYY-MM-DDTHH:MM:SSZ
evidence="$HOME/mandate-preprod-$(date -u +%Y%m%dT%H%M%SZ)"
scripts/m11-preprod-remote.sh "$evidence" \
  "$HOME/.config/mandate/preprod-reviewed.json" "$PREPROD_ORACLE_OBSERVED_AT_UTC"
(cd "$evidence" && sha256sum -c evidence.sha256)
```

Para seleccionar Demeter, exportar `PREPROD_OGMIOS_URL` con el endpoint Preprod autorizado HTTPS JSON-RPC u Ogmios WSS. `PREPROD_OGMIOS_BEARER_TOKEN` es opcional para HTTPS. Usar el endpoint exacto del proyecto sin imprimirlo si su hostname o ruta contiene una credencial. Blockfrost sigue siendo la fuente de UTxOs y parámetros. Antes de usar Ogmios se coteja su tip con un bloque reciente de Blockfrost Preprod. La selección explícita evita que un error de evaluación se oculte mediante otro proveedor. [Blockfrost API](https://docs.blockfrost.io/) · [Ogmios](https://ogmios.dev/)

## Qué genera el preflight

El preflight exige el hash del blueprint de la release antes de derivar los scripts. Valida el tip reciente y su reloj Preprod, lee parámetros y cost models de esa época y reconsulta el inventario antes de publicar evidencia local. La vigencia del mint es de 60 slots desde la observación. Si expira, repetir con una observación revisada nueva. La vigencia de las publicaciones de referencias es de 300 slots. La construcción reserva un único testigo esperado para estimar tamaño y calcula min-ADA sobre la salida serializada. Los mints adjuntan el script porque las publicaciones de referencias son cuerpos independientes sin confirmar. La evaluación Blockfrost solicita Ogmios v6. Se evalúa cada mint de nuevo sobre el CBOR final y se comparan presupuesto, límite de tamaño y colateral con parámetros vivos.

El directorio final solo aparece cuando pasan todos los pasos. Contiene cinco archivos binarios `*.unsigned.cbor`, métricas, tip inicial y final, UTxOs, parámetros, blueprint y manifiesto SHA-256. El `candidate-registry.json` marca los IDs de transacción como `unsigned-unconfirmed` y mantiene los out-refs desplegados vacíos. Los hashes de cuerpo no demuestran inclusión en el ledger. Revisar la evidencia con los fondos y el publicador autorizados antes de cualquier etapa independiente de despliegue.
