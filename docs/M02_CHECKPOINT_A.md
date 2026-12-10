# MANDATE · M02-A · Identidad y continuidad

## Línea base y cambios

- Repositorio `MTheMoneyApe/MANDATE`, rama base `main`, SHA `adef7cc51e04c00391949883c0c652202da129f4`. `git -c protocol.version=0 ls-remote --symref origin HEAD refs/heads/main` confirmó el SHA. Fast-forward del checkout local limpio y creación de `feat/m02a-vault-identity`.
- `on-chain/lib/vault/model.ak` adopta el modelo con el orden de campos y constructores de M01. `on-chain/validators/vault.ak` implementa mint y spend. `on-chain/validators/vault.test.ak` invoca los handlers con `Transaction` de Plutus V3.
- `off-chain/src/vault/builders.ts` construye Create, Deposit y Close desde el blueprint CIP-57. `off-chain/src/index.ts` exporta la interfaz y `off-chain/src/vault/builders.integration.test.ts` verifica la red local con wallets efímeras.
- El Gift Card, Settings, la red `preview`, los Justfiles y sus declaraciones de dependencias permanecen como en la base. Artefactos generados, logs, dependencias instaladas y wallets se excluyen del diff.

## ABI y límites

- Una instancia del validador Plutus V3 se parametriza por `seed: OutputReference`. Su hash parametrizado es tanto la política de mint como la credencial de pago del vault, sin credencial de stake. NFT = ese policy ID más `blake2b_256(serialise_data(Constr(0, [bytes("MANDATE_THREAD_V1"), seed])))`. El seed consumible y la comprobación de mint exacto permiten una sola emisión por instancia. El vector común de seed `55…55#0` produce el nombre `5e4694bf041dae12c1ebf738490e7b7eeb1de44a17ac58ab6c4dc1c6af6e044d` en Aiken y Mesh.
- `ThreadAction` conserva Create=0 y Burn=1. `VaultAction` conserva Deposit=0 y Close=7. Las otras acciones decodificables rechazan por defecto. Los campos de oráculo, agente y adaptador se validan estructuralmente al crear y quedan inertes en este checkpoint. Mesh crea con `agent=None`.
- Create admite el owner por clave con firma requerida, payout con clave de pago, versión 1, nonce y contadores a cero, día derivado de la cota inferior finita y política con rangos válidos. El único output lleva datum inline, NFT y ADA mínimo. Sólo se admite ADA y el otro activo del par, además del NFT.
- Deposit es financiable por cualquier firmante de los inputs de financiación. Requiere Idle, un UTxO autenticado y exactamente una continuación, sin salida del NFT a otro destino. El datum sólo cambia en `nonce + 1`. Por cada activo se compara el delta y se exige algún aumento positivo; conservar el total en ADA no compensa una pérdida de tokens.
- Close exige firma del owner e Idle. El mint handler exige el mismo vault y las mismas condiciones que el spend handler. Se quema exactamente el NFT y debe existir un output al payout exacto con todo el valor del vault menos el NFT. Otros inputs de scripts quedan excluidos en este checkpoint, también cuando su dirección difiere, para que dos cierres no compartan un solo payout. Los inputs externos pagan fees. No hay continuación, mint adicional, retirada de recompensas, certificados ni acciones de gobernanza.
- Toolchain fijado por el proyecto: Aiken v1.1.24, Plutus V3, stdlib v4.0.0 y Mesh core 2.0.1. Se inspeccionaron los handlers y predicados de Smart Wallet v0.2.0 en los SHAs fijados en M01. El vault usa stdlib y comprobaciones propias, conservando el ContractsLibrary v0.1.0 que usa Settings en el scaffold. Los hashes de plantilla del Gift Card coinciden con M00B.

## Verificación

Las pruebas de Aiken usan contextos con inputs, outputs, mint, firmas y datum. Los casos de rechazo de Aiken comprueban los handlers fuera del ledger. La prueba Yaci aporta evidencia separada con transacciones firmadas y confirmadas en una cadena local.

| Comando | Resultado |
|---|---|
| `just build-on-chain` y `just build-off-chain` | Exit 0. Blueprint con siete entradas, incluidas las tres del Vault. |
| `just test-on-chain` | Exit 0. **42/42**, con 35 checks del módulo nuevo (34 invocaciones de escenarios de validador y un vector ABI), más 7 de Gift Card/Settings. |
| `npm --prefix off-chain run typecheck` | Exit 0, `tsc --noEmit`. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 INDEXER_URL=http://localhost:8080/api/v1/ YACI_ADMIN_URL=http://localhost:10000 ./node_modules/.bin/vitest run src/vault/builders.integration.test.ts` desde `off-chain/` | Exit 0, **1/1**. Confirmó creación, depósito, rechazo en nodo de un gasto firmado con nonce incorrecto y cierre con quema y payout íntegro. |
| `just build` en la copia final | Exit 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Exit 0, `✓ All tests passed`. Aiken 42/42. Fase previa de Vitest: 9 pasadas, 2 omitidas por falta de devnet. Fase Yaci: smoke PASS y 11/11 Vitest, cero omitidas. Incluye Gift Card/Settings y el ciclo de Vault. |
| `aiken fmt --check` sobre los archivos nuevos y `git diff --cached --check` | Exit 0. Revisión manual de identidad, salidas, valor, firma y doble satisfacción. |
| Preprod | 0 pruebas y 0 despliegues. |

Los reintentos de Yaci usaron estado escribible y el proxy de M00B. El primer agregado concurrente encontró un error explícito de top-up del faucet compartido (HTTP 500). El test limita los reintentos a ese mensaje y el agregado final se ejecutó en una copia de los archivos preparados para commit con `test.fileParallelism: false` en una configuración Vitest temporal. No se modificó el runner del repositorio. La aserción negativa envía el CBOR firmado directamente al proveedor para conservar la causa del rechazo de fase 2.

### Transacciones del Vault en la corrida serial

Medidas de CBOR firmado y unidades por transacción de la prueba de Vault.

| Acción | Hash | Bytes | Memoria | Pasos |
|---|---|---:|---:|---:|
| Crear | `1189862b6cd9188225c34dd85db11e3670e73536ef856df8ea9237b50621ea24` | 7464 | 607737 | 231117910 |
| Depositar | `2b7a25d84c5deb934f40008aca9a3d181025f70e308b5a203f4f0abd878a916c` | 7389 | 655846 | 254699918 |
| Cerrar | `bbdd8a97fea19e87a9bc9d5d9a63445a609b07679ffa8ff8a389d3b3c04e182a` | 7082 | 853478 | 343979659 |

Rechazo de fase 2: `b018bdfd03d2b12619e71cdbdd2dc2aa9df288c874d660b2eab8b5508531c71c` (hash del intento, sin confirmación). Se verificó que el UTxO del depósito seguía vivo y que el cierre posterior pagó 12 tADA al payout fijado. Las cifras dependen de inputs y outputs y no establecen máximos de producción.

## Riesgos y compuerta

M02-A trata una instancia, un depósito y un cierre simple. La mitigación contra doble satisfacción excluye otros inputs script y debe reevaluarse antes de permitir escrow u otros scripts. Un owner comprometido aún puede cerrar hacia el payout fijado. El filtro del par, shape del oráculo y expiración inicial del agente no autentican precios, observaciones ni órdenes. La compatibilidad DEX, los límites operativos de M02-B, los costes con órdenes completas y la revisión independiente siguen abiertos. Preprod continúa **NO-GO**.

**GO para comenzar M02-B en devnet** sobre la identidad y continuidad probadas. Cualquier nueva rama de gasto deberá revalidar el modelo de exclusividad, autenticar feeds y demostrar continuidad y devolución frente a casos adversariales.
