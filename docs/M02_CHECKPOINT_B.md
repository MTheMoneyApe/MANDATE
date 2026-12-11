# MANDATE · M02-B · Autoridad y políticas financieras

## Línea base y entrega

Rama `feat/m02b-owner-agent-policy` desde `901d4b22328d1512377b8f297d491865ab3a215c` de `MTheMoneyApe/MANDATE:main`. Se verificó el remoto y el checkout limpio antes de cambiar de rama. Gift Card, Settings, dependencias, Justfiles y configuración de red conservan la línea base.

## ABI v2

- `VaultDatum` conserva la estructura y eleva `version` a 2. `VaultPolicy` añade `max_trade_bps: Int` y `cooldown_ms: Int` al final. Los campos y constructores de M01 mantienen su orden. `RevokeAgent=4`, `UpdatePolicy=5` y `EmergencyWithdraw=6` conservan sus índices y campos vacíos. UpdatePolicy toma la propuesta de política y agente del datum de continuación.
- El máximo de transacciones solicitado como `max_daily_txs` usa el nombre de M01 `max_trades_per_day`. `max_daily_lovelace` es un límite acumulado independiente. `max_trade_lovelace` mantiene el techo por orden y `max_trade_bps` añade un límite relativo en `1..10_000`. `max_slippage_bps` se valida en `0..9_999`. `cooldown_ms` es un entero POSIX no negativo. La lista P0 es el par ordenado en `oracle.offer` y `oracle.ask` (exactamente una pierna ADA). El contrato valida los identificadores y decimales. Los importes de ledger son cantidades atómicas, y los límites monetarios se expresan en lovelace.
- El hash de Plutus Data de una política de referencia coincide en Aiken y Mesh, `cd67a9c85db391a8f1616954cc31a341f035b068611df3a3d4e66ead78cfcfe4`. Yaci verifica la decodificación del datum completo, incluida la opción de agente y las acciones emitidas por los builders. Los vaults de devnet se crean desde el blueprint nuevo. El v1 conserva sus propios scripts históricos y su NFT original. El builder v2 exige datum v2.
- Para conservar las 42 comprobaciones existentes, se adaptaron los fixtures a la versión 2 y los campos nuevos. La prueba de versión inválida ahora rechaza v1. La prueba de redeemer no soportado pasa de RevokeAgent, que ahora tiene handler, a SettleRebalance. Deposit, Create y Close conservan sus comprobaciones y su escenario Yaci.

## Transiciones y seguridad

| Acción | Autoridad y efecto |
|---|---|
| Registrar o rotar agente | Dueño, Idle, `UpdatePolicy`. La nueva clave debe ser distinta de la del dueño. La validez normalizada del registro o rotación debe estar acotada por la política vigente y finalizar a más tardar en la expiración exclusiva del agente. |
| Actualizar política | Dueño, Idle. Conserva valor, dueño, payout, estado, día y contadores. El par y el mínimo de ADA propuestos deben ser compatibles con el saldo real. Bajar límites por debajo de lo consumido conserva el débito. Un agente almacenado que ya expiró puede conservarse inactivo. |
| Revocar | Dueño. Elimina agente y preserva valor y obligaciones pendientes. |
| Retirar en emergencia | Dueño. El delta positivo por activo va íntegro a una salida al payout fijo. Otra salida conserva el NFT, el mínimo de ADA y las obligaciones pendientes. Revoca al agente. El escrow externo queda fuera de esta transacción. |

Cada acción administrativa exige el UTxO autenticado y exactamente una continuación, sin mint adicional, y aumenta `policy_version` y `nonce` en 1. Se conserva la exclusividad de M02-A frente a otro input de script, incluso de otra instancia. Deposit aumenta sólo el nonce. Close sigue exigiendo firma del dueño, Idle, quema y payout exacto.

## Contabilidad determinista

`quote_charge` es un predicado puro. Un futuro handler deberá ejecutarlo y persistir su resultado contra el mismo UTxO autenticado. No se habilita SubmitRebalance, SettleRebalance ni CancelRebalance en M02-B.

- Normalizar la ventana finita a `[L,U)` en ms POSIX. Exigir `0 <= L < U`, ancho dentro de `max_validity_ms`, y vigencia del agente hasta el final exclusivo. El día UTC es `L div 86_400_000`. La ventana completa debe pertenecer al mismo día, usando `U-1` para el extremo superior. Rechazar cualquier día anterior a `budget_day`. Sólo un cargo futuro en un día posterior reinicia los contadores. La revocación y recuperación carecen de dependencia temporal, para que sigan disponibles ante expiración.
- Si existe ejecución anterior, se exige `L >= last_end_ms + cooldown_ms`. `last_end_ms` tendrá que persistirse o verificarse con estado autenticado antes de integrar la ejecución delegada. En M02-B las transacciones no lo actualizan.
- El cargo se computa en lovelace. El predicado acepta un monto positivo y capital positivo en la misma denominación, y rechaza contadores negativos. Comprueba por separado `count + 1 <= max_trades_per_day`, `used + charge <= max_daily_lovelace`, `charge <= max_trade_lovelace` y `charge * 10_000 <= capital * max_trade_bps`. El último equivale a usar el techo relativo truncado a lovelace enteros. El predicado no suma activos ni autentica conversiones. La integración con el oráculo debe justificar la valoración antes de llamarlo.
- El ledger consume un solo UTxO con NFT, de modo que dos transacciones sobre el mismo estado no pueden confirmar ambas. Toda continuación exige el nonce siguiente. El futuro handler deberá vincular también el nonce, la referencia y la versión de política del intent al input consumido.

## Verificación

Las pruebas de contexto invocan el handler con datos de transacción Plutus V3. Los tests del predicado puro y el vector ABI son comprobaciones separadas. En Yaci, se usa un nuevo vault por escenario y se presenta una actualización correctamente firmada por el agente como prueba negativa de fase 2.

| Comando | Resultado |
|---|---|
| `just build` | Exit 0. Aiken generó el CIP-57 con siete entradas. TypeScript compiló el código off-chain. |
| `just test-on-chain` | Exit 0. **77/77**. Las 42 comprobaciones previas más 29 escenarios de contexto, 5 de contabilidad pura y 1 vector ABI nuevo. |
| `npm --prefix off-chain run typecheck` | Exit 0. `tsc --noEmit`. Las dos pruebas TypeScript nuevas o ampliadas pasaron además una comprobación explícita de tipos. |
| `aiken fmt --check on-chain/lib/vault/{model,accounting}.ak on-chain/validators/vault{,.test}.ak` y `git diff --cached --check` | Exit 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Exit 0, `✓ All tests passed`. Aiken 77/77. Fase previa Vitest: 10 pasadas y 3 omitidas hasta el arranque. Fase Yaci: smoke PASS y 13/13 Vitest, incluidas las dos integraciones de Vault y la de Gift Card/Settings. |
| Preprod | 0 pruebas y 0 despliegues. |

Se ejecutó en Codex Cloud con Aiken 1.1.24, Just 1.55.1, Mesh 2.0.1 y Yaci 0.12.0. El runner estricto usa el proxy HTTPS y las rutas escribibles de M00B. El archivo temporal `off-chain/vitest.config.mts` configuró `test.fileParallelism: false` para serializar el faucet compartido. El archivo se excluye del commit.

### Transacciones del vault en Yaci

El primer grupo corresponde a la regresión del checkpoint A. El segundo usa un vault nuevo y conserva un payout distinto de la dirección del dueño. La recuperación devuelve 4 tADA y el cierre devuelve los 6 tADA restantes. Se comprueba la continuidad de NFT tras recuperar y su ausencia en las salidas del cierre.

| Operación | Hash confirmado | Bytes firmados | Memoria | Pasos |
|---|---|---:|---:|---:|
| create | `7f8580e4482a81491b8b72e1b4150e4366afc2910fc52c3a30190f84edc9d3c6` | 8814 | 628581 | 237922760 |
| deposit | `56613f7f65188e8f692a5e0cbb1e82dca1981aa5846f41682d8038b1311f9904` | 8739 | 668590 | 258721438 |
| close | `312fafdc7996824eeebfffbd10725cb63c71c05dd850335a8f15e8421b9b061b` | 8426 | 875534 | 349986681 |
| create | `c36b2b1d1e7fb8e7475bad017ff436c845da25905c60ae9b0b11873d8345504b` | 8814 | 628581 | 237922760 |
| register | `b1f255e2c9635f6f06ac897f2941e503c0250a99acca0630f3850a2361161538` | 8826 | 847865 | 339812046 |
| update policy | `2dd3914cc6bea523172b199487bb90197f8999d5d32eb6fef32591bbdac2f21a` | 8820 | 795327 | 318809469 |
| revoke | `c2d0f5cc63dede93690903b523dd90a119fafc6277ee7cc0865da8b841119b5e` | 8776 | 562472 | 225369822 |
| recover | `aca8be2fb5e258d267cf6b41a581fde669ed027968212c046c5417328f3ee536` | 8841 | 707355 | 277043357 |
| admin flow close | `b30e351d7fda4567cbc9fdb1a25af740c862dda8f7236f275f55321011aeacde` | 8426 | 875534 | 349986681 |

Intentos rechazados en fase 2: nonce incorrecto `30d32a260e001f5de0d0e9185209519bfc12067a1db07fc4dc0513600fb0555f` y actualización por el agente `aea0e51a85d07f3e82eecbab60089db4f83610a605e3325e7c876245be12bd12`. Sus hashes identifican los intentos, sin inclusión. El test desactiva únicamente el evaluador local en esos casos y comprueba la causa de rechazo del nodo. Los ExUnits de la tabla son del builder para transacciones válidas. Las cifras dependen de inputs y outputs y no establecen máximos de producción.

## Riesgos pendientes

La autoridad de un dueño comprometido sigue limitada por el payout inmutable, aunque puede revocar, cambiar políticas o retirar capital a ese destino. Falta autenticar el feed y la valoración, ligar intents al estado y diseñar el almacenamiento de la última ejecución. Las órdenes externas, liquidación, cancelación y recuperación del escrow permanecen en M02-D. La revisión de seguridad independiente y las mediciones de transacciones con oráculo y escrow siguen pendientes. Preprod continúa NO-GO.

**GO para comenzar M02-C en devnet** con el oráculo autenticado y pruebas de valoración. La ejecución delegada depende de integrar el estado temporal y completar los controles de M02-D.
