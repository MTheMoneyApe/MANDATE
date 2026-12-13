# M11-E · Preflight remoto Preprod unsigned con Demeter

Base PR #22 en `1b4618a1f406094a68fa26d5e10987855012842b`, rama limpia antes de la migración. Se conserva Vault ABI v3 y SHA-256 del blueprint `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. La evidencia histórica M11-B está en el commit base.

## Cierre del hackathon · 13 de diciembre de 2026

El operador verificó en WSL2 la autenticación de Demeter Blockfrost y Demeter Ogmios en Preprod. Ambos devolvieron el mismo hash de bloque y el mismo slot. El tip tenía 28 segundos de antigüedad en esa consulta. La wallet del propietario tenía 10 000 tADA en un único UTxO confirmado. Estas observaciones proceden del operador y no se reprodujeron en Cloud.

**Preprod NO-GO.** Quedan pendientes la reserva y comprobación de siete UTxOs distintos y la evaluación del preflight unsigned de cinco cuerpos, incluidas las ExUnits de los dos mints. Un único UTxO no cubre los siete roles. No se firmaron ni enviaron transacciones durante el cierre. Mainnet sigue bloqueada.

La revisión del PR #22 en `31261f18aa695dc7d2f4282117cdacdf665b813c` frente a main `88ed59348b1b631c8c6cf3241b3293e9efeff3cf` confirmó seis archivos nuevos y ningún archivo existente modificado. Se preservan contratos, ABI, controles de seguridad y gates del frontend. La evidencia de regresión de M11-D se conserva abajo.

## Decisión y evidencia histórica de M11-D en Cloud

| Gate | Resultado |
| --- | --- |
| 0 | GO. HEAD local y remoto del PR abierto coinciden en la base. |
| 1–3 | GO de implementación. Hosts HTTPS fijos, credenciales independientes, sin cuenta Blockfrost.io ni socket IPC. |
| 4 | GO offline. BLOCKED en vivo hasta comprobar ambos servicios con acceso autorizado. |
| 5 | GO local. Sin secretos en argumentos, respuestas de error, configuración de cliente ni evidencia. |
| 6 | GO offline. Siete reservas, tres publicaciones y dos mints unsigned. Sin cambios en contratos o builders de cuerpos. |
| 7 | GO para revisión. Sin autorización de ejecución. |

Desde Cloud, las dos páginas [Blockfrost](https://demeter.run/docs/blockfrost) y [Ogmios](https://demeter.run/docs/ogmios) y ambos endpoints de salud sin claves devolvieron `curl: (56) CONNECT tunnel failed, response 403` y HTTP `000`. No hubo respuesta del proveedor. Los endpoints y headers se implementaron según la especificación de la misión. No se verificaron cuotas del plan, compatibilidad real, tip, parámetros, UTxOs financiados, fees, ExUnits ni identificadores de transacciones vivos.

| Comando | Resultado |
| --- | --- |
| `just build` | 0 · `Bundled 13 validators from blueprint.` |
| `just test-on-chain` | 0 · `Summary 134 checks, 0 errors, 0 warnings` |
| `npm --prefix off-chain run typecheck` | 0 |
| `off-chain/node_modules/.bin/tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --typeRoots off-chain/node_modules/@types off-chain/scripts/remote-preprod.ts off-chain/src/remote-preprod.test.ts` | 0 |
| `INDEXER_URL='' CARDANO_INIT_REQUIRE_DEVNET='' npm --prefix off-chain test` | 0 · 24 passed, 6 skipped (Yaci con transacciones) |
| `bash -n scripts/m11-preprod-remote.sh` | 0 |
| Sin clave Demeter | 1 · `DEMETER_BLOCKFROST_API_KEY: Provide the Demeter Blockfrost key locally` |

Las pruebas usan respuestas sintéticas y Scalus offline con los dos scripts reales. Cubren ambos headers, separación de claves, error 429 sin reintento, JSON inválido, genesis incorrecto, tip discordante y presupuestos ambiguos. Minswap NO-GO, escrow **SIMULATED DEX**, Mainnet bloqueada. Preprod requiere aprobación independiente incluso si el preflight termina correctamente.

## Contrato de transporte

- `https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0` recibe exclusivamente la clave Blockfrost de Demeter. Header por defecto `dmtr-api-key`, alternativa `project_id`. Comprueba salud, `/genesis` con `network_magic=1`, tip de hasta 300 s con tolerancia futura de 10 s, reloj de slots Preprod, época, modelos ordenados y UTxOs antes y después. Evaluación por defecto mediante POST `/utils/txs/evaluate/utxos?version=6`.
- Definir la segunda clave selecciona `https://cardano-preprod-v6.ogmios-m1.dmtr.host` con `dmtr-api-key` para JSON-RPC 2.0. Se cotejan hash y slot de `queryNetwork/tip` con un bloque reciente del primer servicio. `evaluateTransaction` exige un único mint de índice 0 con CPU y memoria positivas. Sin fallback. Ambos servicios dependen de Demeter.
- Ejecutar una sola instancia. Intervalo local de 1,1 s entre solicitudes. No hay reintentos ni redirecciones. Ante 429 respetar la cuota del proyecto, esperar y comenzar con una observación nueva. Nunca ampliar la ventana de validez. Los campos de protocolo guardados se limitan a valores validados, sin defaults del SDK.
- Usar una sesión local sin trazas, sin claves de firma ni variables públicas del frontend. Las claves de API se leen en memoria y solo se exportan al proceso remoto. Mantener el directorio de evidencia fuera del repo.

## Preparación desde WSL2 autorizado

Usar Node 24, npm, Aiken 1.1.24, just y los prerrequisitos de build del repo. Preparar las wallets de prueba y sus UTxOs desde el entorno autorizado. Se requiere una clave Demeter para Blockfrost Preprod y, si se elige Ogmios, otra para ese servicio. No pasar mnemónicos ni claves privadas. El proceso comprueba que la credencial pública de pago de la dirección coincide con el rol esperado en el ledger. La posesión de la clave privada no se prueba en un preflight unsigned.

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
(
set +x
set -eu
set -a
source "$HOME/.config/mandate/preprod-public.env"
set +a
unset PREPROD_OGMIOS_URL PREPROD_OGMIOS_BEARER_TOKEN DEMETER_OGMIOS_API_KEY
export DEMETER_BLOCKFROST_HEADER=dmtr-api-key
read -rsp 'Demeter Blockfrost: ' DEMETER_BLOCKFROST_API_KEY
echo
export DEMETER_BLOCKFROST_API_KEY
read -rsp 'Demeter Ogmios v6 (Enter para evaluar con Blockfrost Demeter): ' key
echo
if [[ -n $key ]]; then export DEMETER_OGMIOS_API_KEY="$key"; fi
unset key
read -rp 'Observación revisada UTC (YYYY-MM-DDTHH:MM:SSZ): ' observed
evidence="$HOME/mandate-preprod-$(date -u +%Y%m%dT%H%M%SZ)"
scripts/m11-preprod-remote.sh "$evidence" "$HOME/.config/mandate/preprod-reviewed.json" "$observed"
unset DEMETER_BLOCKFROST_API_KEY DEMETER_OGMIOS_API_KEY
cd "$evidence"
sha256sum -c evidence.sha256
)
```

Para autenticación alternativa cambiar la línea del header a `export DEMETER_BLOCKFROST_HEADER=project_id`. No introducir claves en el archivo público, JSON, historial o comandos. Para comparar evaluadores repetir el bloque con otra observación válida y un directorio nuevo.

## Qué genera el preflight

El preflight exige el hash del blueprint de la release antes de derivar los scripts. Valida el tip reciente y su reloj Preprod, lee parámetros y cost models de esa época y reconsulta el inventario antes de publicar evidencia local. La vigencia del mint es de 60 slots desde la observación. Si expira, repetir con una observación revisada nueva. La vigencia de las publicaciones de referencias es de 300 slots. La construcción reserva un único testigo esperado para estimar tamaño y calcula min-ADA sobre la salida serializada. Los mints adjuntan el script porque las publicaciones de referencias son cuerpos independientes sin confirmar. La evaluación Blockfrost solicita Ogmios v6. Se evalúa cada mint de nuevo sobre el CBOR final y se comparan presupuesto, límite de tamaño y colateral con parámetros vivos.

El directorio final solo aparece cuando pasan todos los pasos. Contiene cinco archivos binarios `*.unsigned.cbor`, métricas, tip inicial y final, UTxOs, parámetros, blueprint y manifiesto SHA-256. El `candidate-registry.json` marca los IDs de transacción como `unsigned-unconfirmed` y mantiene los out-refs desplegados vacíos. Los hashes de cuerpo no demuestran inclusión en el ledger. Revisar la evidencia con los fondos y el publicador autorizados antes de cualquier etapa independiente de despliegue.

## Frontend Preprod de solo lectura

En WSL2, tras el build del repo y la instalación de dependencias de `apps/web`, ejecutar desde la raíz en una sesión local sin trazas. No usar una variable `NEXT_PUBLIC_*` para las credenciales.

```bash
(
  set +x
  export CARDANO_PROVIDER_TYPE=demeter
  export DEMETER_BLOCKFROST_HEADER=dmtr-api-key
  read -rsp 'Demeter Blockfrost: ' DEMETER_BLOCKFROST_API_KEY
  echo
  export DEMETER_BLOCKFROST_API_KEY
  npm --prefix apps/web run start -- --hostname 127.0.0.1 --port 3000
)
```

Antes de arrancar, ejecutar `npm --prefix apps/web run build`. En otra terminal comprobar `curl -fsS http://127.0.0.1:3000/api/cardano/network` y `curl -fsS http://127.0.0.1:3000/api/cardano/vaults`. Revisar el campo `status` incluso con HTTP 200. Red LIVE solo acredita génesis Preprod y tip reciente en el momento de la consulta. La verificación de la wallet coteja el primer UTxO declarado con hasta 100 salidas de su dirección. No acredita posesión de claves.

Mantener vacío `MANDATE_PREPROD_DEPLOYMENT_JSON` hasta confirmar el despliegue de forma independiente. El manifiesto de lectura requiere `network=preprod`, `abiVersion=3`, `vaultScriptAddress`, `threadNftPolicyId` y `threadNftName` (64 caracteres hexadecimales del nombre del NFT). No copiar el registro unsigned. El panel solo muestra una observación si encuentra un único candidato Idle compatible en una página de menos de 100 resultados. Proyecta referencia, nonce y versión de política. No reconstruye la cartera, no valida todo el datum ni habilita ejecución. Los estados pendientes y las páginas completas quedan sin observación.
