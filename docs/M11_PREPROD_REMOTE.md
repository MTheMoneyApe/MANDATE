# M11-E · Preflight remoto Preprod unsigned con Demeter

Base PR #22 en `1b4618a1f406094a68fa26d5e10987855012842b`, rama limpia antes de la migración. Se conserva Vault ABI v3 y SHA-256 del blueprint `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. La evidencia histórica M11-B está en el commit base.

## Actualización posterior al cierre · M11-G

El operador confirmó en WSL2 las siete reservas del ensayo y la evaluación unsigned con Demeter Blockfrost y Ogmios v6. [M11-F](M11_WITNESS_FEES.md) quedó cerrado exclusivamente para los cinco cuerpos históricos sintéticos. No son elegibles para despliegue. [Preparación M11-G](M11_DEPLOYMENT_READINESS.md) mantiene ORACLE_SOURCE_BLOCKED y NO-GO para firma y envío. Las secciones anteriores en el tiempo reflejan el estado de cada hito.

## Cierre del hackathon · 13 de diciembre de 2026

El operador verificó en WSL2 la autenticación de Demeter Blockfrost y Demeter Ogmios en Preprod. Ambos devolvieron el mismo hash de bloque y el mismo slot. El tip tenía 28 segundos de antigüedad en esa consulta. La wallet del propietario tenía 10 000 tADA en un único UTxO confirmado. Estas observaciones proceden del operador y no se reprodujeron en Cloud.

**Preprod NO-GO.** En ese momento quedaban pendientes la reserva y comprobación de siete UTxOs distintos y la evaluación del preflight unsigned de cinco cuerpos, incluidas las ExUnits de los dos mints. Un único UTxO no cubre los siete roles. No se firmaron ni enviaron transacciones durante el cierre. Mainnet sigue bloqueada.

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

## Diagnóstico M11-E del preflight remoto

Ejecutar el bloque de WSL2 anterior desde la rama `fix/m11e-preflight-diagnostics` en lugar de la rama M11-B. Usar un directorio nuevo. Para pruebas con oráculo sintético, identificar el directorio como **SYNTHETIC-UNSIGNED-ONLY** y usar solo la configuración aprobada para ese ensayo. No firmar ni enviar los cuerpos. El timestamp debe corresponder al ensayo actual. Una observación caducada exige un nuevo ensayo, sin extender la ventana de 60 slots.

Si falla, compartir únicamente el código `M11_…` y la salida numérica del wrapper. El mensaje identifica dónde se detuvo el proceso. No identifica por sí mismo la causa raíz. No activar trazas de shell o del SDK.

| Código o prefijo | Verificación |
| --- | --- |
| CONFIG, PATHS, CHECKOUT, BLUEPRINT, BUNDLE, STAGING | Configuración local, directorio nuevo, checkout limpio, artefactos y permisos |
| DERIVE, MINT_DATA, REMOTE_START | Derivación M07, datos del ensayo o arranque del proceso Node |
| RESERVATIONS, IDENTITIES, PAYOUT, REGISTRY | Siete referencias únicas, roles, destino e identidad del registro |
| HEALTH, GENESIS, TIP_START, PARAMETERS_FETCH, PARAMETERS_PARSE, COST_MODELS | Salud, red, tip, consulta y formato de parámetros o modelos ordenados |
| UTXOS o RECHECK con OWNER, PUBLISHER o FUNDING | Primera o segunda lectura del grupo indicado. Revisar propiedad, ADA puro y disponibilidad |
| OGMIOS_CONFIG, OGMIOS_TIP, BUILDER, SLOT_CLOCK | Evaluador opcional, concordancia de cadena, inicio de Mesh y reloj |
| MINT_PLAN, WINDOW_START, DEPLOYMENTS, REGISTRY_HASHES | Plan, ventana inicial y derivación de scripts |
| REF_VAULT, REF_ORACLE, REF_ESCROW, MINT_ORACLE, MINT_VAULT | El sufijo distingue construcción, salida, testigos, min-ADA, colateral, ExUnits, balance o evaluación final. RPC indica fallo durante la evaluación remota |
| TIP_END, SNAPSHOT, WINDOW_END, RECHECK_COMPARE, WINDOW_RECHECK | Tip final, coherencia, expiración antes de la relectura, cambio del inventario o expiración tras la relectura |
| EVIDENCE, MANIFEST, PUBLISH_LOCAL | Escritura y verificación de archivos locales |

## Diagnóstico de la ventana inicial de 60 slots

Los dos fallos históricos `M11_WINDOW_START_CHECK` no permiten distinguir las tres causas. En WSL2, tras preparar el entorno y las claves como arriba, ejecutar desde la raíz de la rama del PR #24:

```bash
target=$(mktemp -d "$HOME/mandate-SYNTHETIC-UNSIGNED-ONLY.XXXXXX")
rc=0
bash scripts/m11-preprod-remote.sh "$target/evidence" \
  "$HOME/.config/mandate/preprod-reviewed.json" --prompt --synthetic || rc=$?
printf 'EXIT_CODE=%d\n' "$rc"
```

Introducir la hora explícita del ensayo sintético aprobado en UTC con segundos enteros. Para reproducir la secuencia original usar `"$observed" --synthetic` en lugar de `--prompt --synthetic`. No reutilizar un timestamp antiguo para inferir la causa del fallo anterior. El modo de espera desplaza la comprobación del checkout, la integridad del blueprint, el bundle y la primera derivación antes de la entrada de la observación. No crea una hora nueva. El argumento UTC original sigue admitido sin marca para observaciones reales.

El wrapper pasa el texto sin alterarlo a `preprod-mint-data.ts`. El valor parseado alimenta el día UTC del vault y el timestamp del oráculo. El plan guarda el texto UTC y la marca sintética si corresponde. El proceso remoto vuelve a parsear ese texto y utiliza el reloj Preprod de Mesh. Las verificaciones de identidad, parámetros, UTxOs, tip y las relecturas finales siguen activas. No se almacenan en caché lecturas de red entre intentos.

- `M11_LOCAL` mide las fases locales con el reloj de pared de WSL2. `preparedMs` incluye bundle y derivación. `localTotalMs` también incluye la espera y generación de datums.
- `M11_REMOTE` mide milisegundos desde el arranque de Node con reloj monotónico, incluidas las lecturas secuenciales y sus pausas. Siete peticiones mínimas antes de la ventana implican seis intervalos de 1100 ms entre inicios. Ogmios suma dos solicitudes. La paginación puede añadir más.
- `M11_TIMING` usa milisegundos Unix y slots enteros. `elapsedMs = currentMs - observedMs` mide edad, no solo latencia. `remainingSlots = upperSlot - currentSlot` conserva el signo. Comparar `observedMs` con `wrapperStartMs` para detectar tiempo transcurrido antes del script.
- `M11_WINDOW_START_ALIGNMENT` indica una conversión inválida o que `alignedMs` difiere de `observedMs`. Se omiten números inválidos. `M11_WINDOW_START_FUTURE` indica que el slot actual precede al inferior. `M11_WINDOW_START_EXPIRED` indica que alcanzó o superó el límite superior exclusivo. La ventana sigue siendo [lower, lower + 60).

En Cloud, dos pruebas offline con datos sintéticos y configuración de proveedor deliberadamente inválida se detuvieron antes de la red. Con argumento UTC se midieron 344 ms de bundle, 1796 ms de derivación y 1790 ms de datums (3954 ms totales). Con entrada diferida se midieron 1917 ms de preparación previa y 1880 ms de datums (3799 ms totales, entrada automatizada). No son mediciones de WSL2 ni evidencia de expiración. Compartir únicamente las líneas numéricas M11_LOCAL, M11_REMOTE, M11_TIMING, el código de fallo y EXIT_CODE.

## M11-F · Verificación económica histórica

Desde `off-chain/` con las dependencias del lockfile instaladas, sin credenciales ni red:

```bash
TSX_DISABLE_CACHE=1 node --import tsx scripts/verify-historical.ts \
  "$HOME/mandate-SYNTHETIC-UNSIGNED-ONLY.KSi6E0/evidence"
```

El comando es específico del ensayo M11-E de la época 331. No ejecutar el preflight remoto para comprobar estos archivos. Se requieren los 22 artefactos originales y su manifiesto, sin archivos adicionales. El resultado histórico no autoriza firmas ni envíos. Véase [M11-F](M11_WITNESS_FEES.md).

El preflight de nuevos cuerpos comprueba también la serialización y el mínimo de comisión antes de publicar evidencia local. Los sufijos SERIALIZATION, MINIMUM_FEE, FEE_DEFICIT y RECONCILE identifican respectivamente fallos de estructura, cálculo, insuficiencia y conciliación. Se conserva el límite adicional de 128 bytes.
