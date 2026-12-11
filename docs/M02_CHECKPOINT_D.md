# MANDATE · M02-D · Ciclo de escrow

## Base y alcance

Rama `feat/m02d-escrow-lifecycle` sobre `3e18df0450f3412e811e708c2f7b72504d9a1475`. El PR se apila contra `feat/m02c-oracle-execution-guards`. Los PR #6 y #8 estaban abiertos al verificar la base. El adaptador `test_escrow` es un contrato de prueba para un intercambio con contrapartidario voluntario. Minswap sigue sin integración verificada. La suite base y la final se ejecutan en serie con un solo Yaci activo cada vez.

## ABI y transiciones

`VaultDatum` sigue en v3. Conserva los índices de Submit=1, Settle=2 y Cancel=3. La forma de `PendingOrder` sigue intacta. El nuevo `EscrowDatum` añade el ref de origen, política y nombre del Thread NFT, versión de política al abrir, dirección receptora, credencial de cancelación, par dirigido y estado de orden. Sus índices y campos están definidos en el modelo Aiken y serializados por Mesh. El marcador es `blake2b_256(serialise_data(Constr(0, [bytes("MANDATE_ORDER_V1"), source, nonce])))`; Aiken y Mesh verifican el mismo vector. La política del marcador y el hash de pago del escrow son iguales bajo este adaptador. El dueño debe aprobar exactamente el hash del script publicado.

| Transición | Regla |
|---|---|
| Submit | Consume Idle con agente activo, NFT, oráculo y guardas M02-C. Debita exactamente la oferta, acuña un marcador y autentica una única salida escrow con datum inline. Preserva el Thread NFT en el vault, pasa a Pending, carga presupuesto/contador y guarda el final de la ventana como base de cooldown. La orden fija su fuente, nonce, política, par, importe, mínimo, plazo y autoridades. |
| Settle | Consume el vault pendiente y la única orden vinculada. Quema el marcador. Un contrapartidario aporta al vault al menos el mínimo del activo demandado, más la devolución del depósito. Recibe el capital ofertado mediante el balance de su propia transacción. La validez termina a más tardar en el plazo exclusivo de la orden. El vault vuelve a Idle con nonce +1. |
| Cancel | Desde el plazo, la firma del dueño autoriza consumir las dos entradas y quemar el marcador. El vault recibe íntegramente la oferta y el depósito. Vuelve a Idle con nonce +1. Revocar al agente conserva la obligación y el escrow vivo. |
| Contabilidad | Cancel y Settle conservan el día, contador, presupuesto consumido y cooldown. UpdatePolicy sigue limitado a Idle. Revoke y Emergency preservan la orden durante Pending. |

El escrow lleva la oferta exacta y, si el dueño lo admite en política, un depósito de ADA financiado externamente y reembolsable al vault. La tarifa de batcher es cero. Los fees de red y collateral son externos. Las salidas ajenas al vault y al escrow deben ser cambio a una dirección de pago por clave presente en los inputs. El NFT de identidad nunca sale durante operaciones de orden. Su quema en Close Idle conserva la semántica de M02-A.

## Amenazas y límites

- Una orden falsa carece del marcador auténtico. Su nombre enlaza criptográficamente el UTxO consumido en Submit con el nonce. Crear el marcador exige gastar ese input con el redeemer Submit. El vault comprueba el escrow real y los parámetros exactos. El script de escrow sólo permite el gasto como parte de una liquidación o cancelación del vault que identifica su datum.
- La entrada única del vault y la entrada única del escrow hacen que dos resoluciones compitan por los mismos UTxOs. El ledger puede aceptar una sola. El marcador se destruye, y una segunda liquidación contra el nuevo estado Idle falla. Las ventanas de liquidación y cancelación son disjuntas.
- La cantidad recibida se deriva de la diferencia de valor real en la continuación. Un pago parcial, un NFT desviado, un beneficiario incorrecto, una segunda orden o un reset de presupuesto hacen fallar la transacción. El vector 120 tADA × 163/250 × 0,99 conserva el umbral exacto de 77 457 600 átomos.
- El dueño debe verificar la identidad del feed y el código del adaptador que aprueba. Un publicador autorizado puede mentir sobre el precio. La liquidez del contrapartidario de prueba no aporta evidencia de disponibilidad, cancelación o batchers de un DEX real. Quedan pendientes auditoría externa, límites de producción y configuración operativa.

## Verificación

Las pruebas de contexto invocan el validador con entradas, salidas, mint, datum y ventanas de Plutus. La comprobación de serialización y el E2E de Yaci se reportan por separado. El script de vault se publicó como reference script en el E2E de órdenes para evitar incluir ambos scripts grandes en cada transacción. Los activos del contrapartidario se emitieron con una política native de prueba. Se mantuvo la red local y se serializó Vitest mediante configuración temporal.

La corrida inicial detectó que el hash Mesh del escrow sin doble envoltura CBOR difería del hash CIP-57. Se normalizó el bytecode antes de representar el hash y se añadió una comprobación cruzada. Tras corregirlo, el E2E dirigido completó las dos órdenes. Se detuvo el agregado obsoleto tras comprobar su fallo de lifecycle. El agregado con la corrección se ejecutó en una nueva cadena local.

En la reconciliación esperada y comprobada por el E2E, el vault pasó de 10 a 50 tADA tras el depósito. La primera orden cambió 4 tADA por 3 960 000 átomos de token de prueba. La segunda bloqueó 4 tADA y los devolvió tras vencer, sin recuperar cuota. El saldo final fue 46 tADA y 3 960 000 átomos, más el Thread NFT. Ambos marcadores se quemaron y el vault quedó Idle, con dos operaciones cargadas y 8 000 000 lovelace consumidos del presupuesto. Esta prueba usó depósito de orden cero.

El exceso de tamaño de una transacción con scripts adjuntos se evita referenciando el script del vault en Submit, Settle y Cancel. La referencia debe mantenerse disponible durante la vida de las órdenes. Las operaciones administrativas con script adjunto tienen menos margen para añadir entradas, tokens o metadatos. Los tamaños observados no representan máximos de producción.

| Comando | Base M02-C | M02-D |
|---|---|---|
| `just build` | Exit 0 | Exit 0, 13 entradas CIP-57 |
| `just test-on-chain` | Exit 0, 110/110 | Exit 0, 131/131 sobre el código final |
| `npm --prefix off-chain run typecheck` | Exit 0 | Exit 0. Typecheck directo de los tests también exit 0 |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Exit 0, 110 checks Aiken y 15/15 Vitest con Yaci | Exit 0, 131 checks Aiken y 18/18 Vitest con Yaci. La fase sin devnet tuvo 13 pasadas y 5 omitidas hasta el arranque. Smoke Yaci pasó. |

### Transacciones del ciclo en Yaci

| Acción | Hash confirmado | Bytes firmados | Memoria | Pasos |
|---|---|---:|---:|---:|
| create | `351108e59b72283cb7b7f368026ed633df7e11cce44cfdd77dbac73dabbbab37` | 15504 | 647359 | 243937730 |
| vault reference | `5020b960b932024a6dc1d1f3bdb9c0e60399b32a40dbb393bbf00a96ea2a87c9` | 14792 | 0 | 0 |
| test token mint | `5228d6197c464549541a440117e69adfc13a8f0f80231807c7b29a02971fe696` | 425 | 0 | 0 |
| trade oracle publish | `b9fd5fed77b627467f1724b12775b855683c02281564be30b1e4b5254940e491` | 3721 | 281820 | 105433000 |
| trade configure | `0d56e844c0ece511ba55dde95f4a70bda918ace5a245fb323f997b8936c92ce5` | 15489 | 807821 | 320090442 |
| trade deposit | `fdf660c68d53b70e6c929691e2bf55f4968195c4ccc69a04ad6f81f5d219975d` | 15454 | 690316 | 264822241 |
| trade register | `845b0bd7fc942dc2785e61594bbcc8ad302d2f3606b0c01c76f18b10e9b250c0` | 15541 | 867097 | 343641209 |
| order one submit | `e3e771e2d60f1e681ece508567852e97679200f1b9b028631dc89e73b9dc7c4b` | 4368 | 2224819 | 878269760 |
| order one settle | `e4fff529e2526b369d0095aac7d5a46972523348b998661ba830a3c2e876c844` | 3810 | 1357119 | 560157684 |
| order two submit | `d4095fc663f2b196cd0c39610bbb0b9dff18c7331d9565942d4883543b253743` | 4415 | 2270131 | 894166099 |
| order two revoke | `f0da94c3ff1d16fe265d2c3c3f4448c3e6b79bc3fadf1f950e1f0dc4c07578d9` | 15612 | 640174 | 253134079 |
| order two cancel | `23109e1e309c16dd0aac2647023059a27bebef64b57d4a50f3290888cdaccc95` | 3752 | 1283546 | 540618927 |

**Verdictos.** Submit, Settle y Cancel: GO con el adaptador de prueba en Yaci. Ejecución delegada: GO en ese entorno, NO-GO con un DEX real. Preprod y Mainnet: NO-GO.
