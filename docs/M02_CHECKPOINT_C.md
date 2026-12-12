# MANDATE · M02-C · Oráculo autenticado y guardas

## Base

El PR #6 estaba abierto al comenzar. La rama `feat/m02c-oracle-execution-guards` parte exactamente de `656883052e4188dd0bfd3d1e33092da93f7135fe`. El PR de esta misión se apila contra `feat/m02b-owner-agent-policy`. Se verificó `origin/main` en `901d4b22328d1512377b8f297d491865ab3a215c`. Se ejecutaron las dos suites en serie, con la línea base en una copia separada y un solo Yaci activo cada vez.

## Trust model

- El dueño aprueba un feed en `VaultPolicy.oracle` con su policy ID, nombre fijo `MANDATE_ORACLE_V1`, hash de script, clave publicadora, par ordenado y decimales. El consumidor exige que el policy ID sea el mismo hash que el script de pago del feed. El dueño debe verificar que el hash parametrizado proviene del blueprint publicado y de la clave y seed correctos antes de aprobarlo. Aprobar un hash es una decisión de confianza.
- El validador Plutus V3 del feed parametriza seed y clave de publicación. La creación consume el seed bajo esa clave, exige firma y mint exacto de una unidad con secuencia cero. La actualización exige la misma firma, consume el feed, conserva la identidad y el par y exige una única continuación con NFT, datum inline y secuencia incrementada. El tiempo de la observación es la cota inferior normalizada de una ventana finita de hasta 120 s. El timestamp avanza en cada actualización.
- El lector exige exactamente un Reference Input con el token esperado, la cantidad uno, el `OutputReference` de la intención y la dirección Enterprise exacta. Verifica el publicador del datum, el par en dirección oferta → demanda, decimales, versión y secuencia. Exige una fracción positiva, reducida, con ambos componentes de hasta 10^18. Acepta una observación sólo si `observed_at_ms <= L` y `U - 1 - observed_at_ms <= max_oracle_age_ms` para la ventana finita `[L,U)`.
- La clave publicadora autentica el origen y puede publicar un precio económicamente incorrecto. Un agente sin esa clave no puede sustituir el UTxO o reescribir el feed. Revocar o reemplazar un feed operativo requiere una actualización de política del dueño. La fuente de datos, detección de desvíos y tolerancia a compromiso de la clave son requisitos operativos pendientes.

## ABI y límites

`VaultDatum` sube a v3 y añade `last_execution_end_ms: Option<Int>` al final. Los campos anteriores, `VaultPolicy` y los índices de redeemer conservan su orden. Create exige `None`. Deposit, UpdatePolicy, RevokeAgent y EmergencyWithdraw conservan el campo. Una futura ejecución guarda `Some(U)` calculado desde la transacción. Aiken y Mesh comparan el hash Plutus Data del datum nuevo `4143aadd6c5817798374eab770829f3354adf66ef950f5578b88a55f59318e0f`. Los UTxOs v2 siguen bajo su script original. Se usaron vaults nuevos para v3 y la prueba de versión inválida ahora rechaza v2. El feed usa `FeedDatum { updater, observation: OracleDatum }`. El publicador usa `Publish=0` tanto para mint como para spend.

`execution.check` recibe un contexto Plutus. Vincula los inputs, el agente firmante, Idle, el nonce, la versión y los deadlines. Deriva la oferta del delta real del activo ofrecido entre la entrada del vault y su continuación. Rechaza cualquier otro delta. Verifica el NFT, mínimo de ADA y la continuación exacta del datum. La cantidad declarada y el mínimo de la intención se comparan con los límites calculados desde el contexto.

Los cálculos usan enteros y una sola división redondeada al alza. Para 120 tADA, precio 163/250 y 100 bps de tolerancia, el mínimo es **77 457 600** unidades a seis decimales. Rechaza **77 220 000** y un átomo por debajo del umbral. A dos decimales, exige 7 746 unidades. La carga bruta es la oferta en lovelace o su conversión al alza a lovelace antes de slippage. El denominador de `max_trade_bps` es el inventario real del activo ofrecido en el input, valorado en lovelace hacia abajo cuando procede. Los activos del otro lado del par quedan fuera de ese denominador.

El contador y el presupuesto son independientes. La ventana completa debe pertenecer al mismo día UTC y el día nunca retrocede. Sólo un cargo posterior cruza al día nuevo y reinicia ambos contadores antes de incrementarlos. El cooldown exige `L >= last_execution_end_ms + cooldown_ms`. Los límites se vuelven a aplicar a cada UTxO consumido. No se puede incrementar ambos contadores con dos gastos de ese mismo UTxO.

## Verificación

Se usaron Aiken 1.1.24, Just 1.55.1, Mesh 2.0.1 y Yaci 0.12.0. Para ambas suites, `off-chain/vitest.config.mts` temporal fijó `test.fileParallelism: false`, con cachés escribibles y el proxy HTTPS de la instancia. Esta configuración temporal quedó fuera del diff.

| Comando | M02-B | M02-C |
|---|---|---|
| `just build` | Exit 0, siete entradas de blueprint. | Exit 0, diez entradas. |
| `just test-on-chain` | Exit 0, 77/77. | Exit 0, 110/110. |
| `npm --prefix off-chain run typecheck` | Exit 0. | Exit 0. |

| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Exit 0, Aiken 77/77 y Vitest 13/13 con Yaci. | Exit 0, Aiken 110/110 y Vitest 15/15 con Yaci. El smoke pasó. Antes del arranque local, Vitest ejecutó 11 casos y omitió las 4 integraciones. |

El test de contexto que acepta el mínimo exacto consumió 1 762 713 de memoria y 635 598 591 pasos en Aiken. Son unidades de evaluación de un contexto de prueba. Los tamaños y ExUnits de publicación del feed se miden en transacciones Yaci. La prueba adversarial de precio recrea la actualización con otra clave. Los tests del lector y la guarda ejercitan también NFT falso, cantidad doble, referencia distinta, frescura, inversión del par y unidades, intent manipulado, nonce y versión, expiración, cooldown, bps, límites diarios y rollover indebido.

### Transacciones en Yaci

Se verificaron publicación y actualización del NFT con observaciones 163/250 y 161/250. La actualización consumió el UTxO anterior, preservó la identidad e incrementó la secuencia de 0 a 1. La lectura de Reference Input y las guardas de gasto se verificaron en contextos Aiken. Estas transacciones de Yaci ejercitaron el feed y las regresiones de Vault.

| Operación | Hash confirmado | Bytes firmados | Memoria | Pasos |
|---|---|---:|---:|---:|
| create | `16741ec82a7cc137b53184663ea7bcdbb431efc36ff0a02376d08e9038e13dad` | 8923 | 638559 | 242529730 |
| deposit | `1075e697a53af831fbd1b527990b0200cc0e4a4faf50b6c8e8af631aee857feb` | 8848 | 679046 | 262314938 |
| close | `7977ba19e6ac6a20078c04d62fe348cfecd400d048d8bb89d673d1c753c463d1` | 8532 | 886190 | 353503065 |
| create | `58ede176c44ad7797053faec384989201d566fa4041116b814e0b05e2e560e8e` | 8923 | 638559 | 242529730 |
| register | `7c548f6aa0fdfd961b5e414e20fd7a64b1dddc713bb74cba74c99dbc14ec3ec7` | 8935 | 858821 | 343485546 |
| update policy | `cc94d89345358f0f2b41443fc0df653da2b1398f064cf6db7269c213acbe5efe` | 8929 | 806283 | 322482969 |
| revoke | `0b96761d510cae987165606136b43ef092a99ff9e357500ea17fa3e705ed7c85` | 8885 | 573128 | 228995322 |
| recover | `d6882e2e759fcaff9ec9bc5740b209e179592d30cd315dd3a043e1f63ec0e05a` | 8950 | 718011 | 280668857 |
| admin flow close | `29163df95043cc1ba0ac88e37c288824b007a96309ca7ffc23c383991ded4429` | 8532 | 886190 | 353503065 |
| create | `805bde224c0cb4ae0797d954d5d2974d701c50e873044f62ea26f2c9c45c964f` | 8923 | 638559 | 242529730 |
| oracle publish | `c1be57c0d671ceecc4b0023f8891872a3fa0974612e71f7b78dc776ea2fcbee8` | 3714 | 294438 | 109013338 |
| oracle refresh | `dc2b2d132e2c682eaaaa670602854b90a109b1ccbe42e94e6397f8817d584a2d` | 3698 | 533341 | 198480740 |

Intentos rechazados en la regresión del vault: invalid nonce rejected `dba7c0ee7ad131f80476800b2b5d207f52aa1a9e5ec1a62aeeda35438656c689`, agent update rejected `9832a8cff7e6a665b875f9fb920296e85a49991a4b2fdb682d216b0d8bd3076c`.

## Límites de la entrega y M02-D

La guarda es un predicado Aiken probado con contextos de transacción. El Vault todavía rechaza Submit, Settle y Cancel, incluso con un contexto que satisface la guarda. El saldo que sale del vault aún no se vincula a una orden DEX. M02-D debe derivar los parámetros de identidad del propio validador, autenticar el escrow, vincular su valor, mínimo, plazo, destinatario y marcador, y añadir cargos y depósitos explícitos a la contabilidad. Debe probar liquidación y cancelación atómicas, errores de destino, carreras y continuidad. El tamaño y los ExUnits de órdenes completas siguen siendo desconocidos.

**Preprod y Mainnet siguen NO-GO.** No se realizaron despliegues.

**Oráculo y guardas M02-C: GO en devnet. M02-D: GO para implementar y probar escrow. Ejecución delegada: NO-GO hasta verificar sus rutas y sus costes completos.**
