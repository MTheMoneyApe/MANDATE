# MANDATE · M03-A · Viabilidad de DEX y liquidación

## Base

`origin/main` estaba en `901d4b22328d1512377b8f297d491865ab3a215c`. Los PR #6, #8 y #9 estaban abiertos. La base limpia de M03 es el HEAD remoto del PR #9, `1abf0d16c5823db8e4c63b72c240ba04ef0e8455` (`feat/m02d-escrow-lifecycle`). Aplican la especificación M01 y las evidencias [M02-A](M02_CHECKPOINT_A.md), [M02-B](M02_CHECKPOINT_B.md), [M02-C](M02_CHECKPOINT_C.md) y [M02-D](M02_CHECKPOINT_D.md). Se mantiene el ABI v3 y el mismo código de los validadores.

## Viabilidad de Minswap V2

| Área | Evidencia |
| --- | --- |
| SDK | `npm view @minswap/sdk version repository dist.tarball` devolvió `0.5.0`. Se inspeccionó el paquete publicado, incluidos sus mapas de fuente. Se revisó `minswap-dex-v2` en `c3293ad435792ba502f5a2b1691c6736e5f167e6`. |
| Orden | `DexV2.createBulkOrdersTx` crea una salida de orden Minswap con datum inline. La orden exact-in fija el LP asset, la dirección del intercambio y el mínimo de salida. El datum incluye `maxBatcherFee`, las opciones de expiración y los receptores de éxito y reembolso con su modalidad de datum. La tabla del SDK asigna 2 000 000 lovelace de batcher al exact-in V2, además del depósito de la orden. |
| Batcher | `batcher-sample.ts` consume un pool de script y una o varias órdenes, usa la credencial de batching en un withdrawal, paga cada receptor y recrea el pool. El validador de órdenes verifica la credencial de batching en la aplicación. |
| Cancelación | Por defecto el SDK usa la credencial de pago del remitente como canceller con firma. La ruta de expiración verifica tiempo y permite descontar una propina. El reembolso tiene un receptor configurable en el datum. |
| Pools Preprod | El repositorio de contratos publica referencias de despliegue. Incluye la orden `8c98f0530cba144d264fbd2731488af25257d7ce6a0cd1586fc7209363724f03#0` y el pool `9f30b1c3948a009ceebda32d0b1d25699674b2eaf8b91ef029a43bfc1073ce28#0`. El SDK busca UTxOs del script de pool con el activo de autenticación y datum inline y normaliza el par antes de buscarlo. `curl` contra Blockfrost Preprod, Koios Preprod, Cardanoscan Preprod y los dominios de API Minswap probados devolvió código de salida 56, HTTP local `000` y `CONNECT tunnel failed, response 403`. El estado vivo de las referencias, los pools por par, la liquidez y la actividad del batcher quedaron sin verificar. |

Fuentes del SDK y contratos. [Paquete publicado](https://www.npmjs.com/package/@minswap/sdk/v/0.5.0) · [SDK](https://github.com/minswap/sdk) · [Batcher](https://github.com/minswap/minswap-dex-v2/blob/c3293ad435792ba502f5a2b1691c6736e5f167e6/src/batcher-sample.ts) · [Validador](https://github.com/minswap/minswap-dex-v2/blob/c3293ad435792ba502f5a2b1691c6736e5f167e6/validators/order_validator.ak) · [Referencias Preprod](https://github.com/minswap/minswap-dex-v2/blob/c3293ad435792ba502f5a2b1691c6736e5f167e6/deployed/preprod/references.json)

M02-D exige el gasto simultáneo del UTxO autenticado del vault y su escrow, la quema del marcador y una única continuación con Thread NFT y datum calculado. El batcher examinado gasta el pool Minswap y su orden con un datum distinto. Configurar el vault como receiver solo fija el destino del pago. La continuación exige además consumir el vault y su escrow con los datos M02-D, y el vault rechaza el input de script del pool. La cancelación M02-D exige firma del dueño a partir del plazo y reembolso íntegro. La ruta de expiración de Minswap permite un descuento y no reconcilia el vault. Una integración requeriría diseñar y verificar un protocolo de composición o recepción nuevo.

## SIMULATED DEX

El CPMM de prueba opera un par ADA/token nativo. Una wallet de prueba custodia un UTxO con las dos reservas. Mesh consulta sus UTxOs vivos y fija el input de reservas por `txHash#outputIndex`. Los activos, oferta y mínimo provienen del datum del escrow. Las cantidades están en lovelace o átomos del token, según el activo.

Para reservas `x` e `y`, entrada `d` y comisión `f` en bps, la salida es `floor(y * d * (10_000 - f) / (x * 10_000 + d * (10_000 - f)))`. Las reservas pasan a `x + d` e `y - salida`. La comisión se queda en la reserva. El adaptador exige un fill igual o superior a `min_out` y comprueba la salida de reservas construida para detectar ajustes automáticos de ADA. El pago de red se cubre con fondos de la wallet fuera de las reservas. La cancelación usa las garantías M02-D sin gastar reservas.

Una liquidación gasta el UTxO de reservas junto con el vault y el escrow, devuelve la oferta a las reservas y abona la salida al vault en esa transacción. Los validadores siguen autenticando las partes del vault, el plazo, el marcador, el Thread NFT y el mínimo. La wallet custodia las reservas y puede cambiarlas o gastarlas por fuera. La fórmula, la comisión y la identidad de reserva se aplican en el builder. El simulador carece de un covenant CPMM on-chain y de autenticación de pool independiente del custodio. El SDK Minswap se usó solo para el análisis y no se añadió como dependencia.

## Seguridad y regresión

Las pruebas TypeScript ejercitan el redondeo hacia abajo, la conservación de reservas, la comisión, el mínimo exacto, déficit de un átomo, reservas desfavorables, parámetros inválidos, par incorrecto y sustitución del UTxO o del custodio. La prueba Aiken adicional invoca el validador con una entrada de script de pool y comprueba el rechazo. Se conservan las pruebas M02-D de escrow falso, desvío, NFT ausente o duplicado, orden parcial, ventanas, replay, cancelación y presupuesto. Los vectores M02-C de 77 457 600 y 77 220 000 átomos se conservan.

## Verificación

Codex Cloud Linux, Node.js 24.22.3, npm 11.19.1, Aiken 1.1.24 (bacbeb3), just 1.55.1, Mesh 2.0.1, Vitest 2.1.9 y Yaci DevKit 0.12.0. Se ejecutó Vitest con `test.fileParallelism: false` mediante configuración temporal y las dos instancias Yaci se programaron en serie. Los cinco escenarios de integración de base y los seis de M03 requieren los endpoints Yaci de la receta `test-integration`. La fase Vitest sin endpoints los omite y la fase estricta los vuelve a ejecutar con el nodo.

El archivo CIP-57 generado en base y M03 tiene el mismo SHA-256 `368ab824e8c67139c5f5dae854430e3968ae4327efdd0c1306f76dbff799946f`.

| Comando | Base M02-D | M03 |
| --- | --- | --- |
| `just build` | Salida 0. 13 validadores en el blueprint. | Salida 0. 13 validadores en el blueprint. |
| `just test-on-chain` | Salida 0. 131/131 checks Aiken. | Salida 0. 132/132 checks Aiken. |
| `npm --prefix off-chain run typecheck` | Salida 0. | Salida 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Salida 0. 131/131 Aiken, smoke test Yaci y 18/18 Vitest con nodo. | Salida 0. 132/132 Aiken, smoke test Yaci y 22/22 Vitest con nodo, incluidos seis escenarios de integración. |

### Transacciones Yaci del SIMULATED DEX

El indexador local confirmó estas transacciones. Los ExUnits son los totales comunicados por Mesh y el tamaño corresponde al CBOR firmado.

| Acción | Hash | Bytes | Red (lovelace) | ExUnits memoria | ExUnits CPU |
| --- | --- | ---: | ---: | ---: | ---: |
| create | `5784f66848c5ba98cbc6e9a3afe69e2d9aeed4c73698991d47f8c16c486e6a06` | 15504 | 892498 | 647359 | 243937730 |
| vault reference | `b0530031485ca67ee720064d115a4e99f4ecdbc80f5aeb86ec54814d57d98d38` | 14792 | 806229 | 0 | 0 |
| test token mint | `c3827a6600e577d35bf1c95236be8475bcb2200891b3dc79d2d20d65ee9afc26` | 425 | 174081 | 0 | 0 |
| trade oracle publish | `c4b3de2daacf60ce633ef48373914d418d67cb98f058175d8645b1f7ee5e74ba` | 3721 | 342968 | 281820 | 105433000 |
| trade configure | `cba8637f7d216f0c369ed726d0ac2082b2d8de5e8e42f5cb23c80aac20797915` | 15489 | 906587 | 807821 | 320090442 |
| trade deposit | `3f8a5bd1fce5e20e22c4f094f4dae57e2b3c44d424713c57ae902ba0c75d358a` | 15454 | 894282 | 690316 | 264822241 |
| trade register | `30b6913c1ae8b89def18623bd7c4f2324df6cb55ac6c58976b615ec9654b0277` | 15541 | 913994 | 867097 | 343641209 |
| order one submit | `3370af9957e13ef4fbedf46ea95c63f6895ae42765efc63a88a9e7d15bee465f` | 4368 | 756679 | 2224819 | 878269760 |
| SIMULATED DEX settle | `e028f0eef9dd272e697be093837a66f90ca6748ab254406a1f1954913282e9cf` | 3911 | 677338 | 1509470 | 629206197 |
| order two submit | `8c1914d3268b98d6c91d4eeefc7ac89cd82c07b9d3b8cc1b0d9fe17f56fcad55` | 4415 | 762507 | 2270131 | 894166099 |
| order two revoke | `cb4876ed3b9374619d9452784a23c04f9d6d9d5d1d9398d0b7633053d1ac0575` | 15612 | 897499 | 640174 | 253134079 |
| order two cancel | `cc07db804f455d44051940f51e0506bbc36acde87dd1bbeb61cfc4e4896e1849` | 3752 | 650919 | 1283546 | 540618927 |

| Estado confirmado | Vault (lovelace) | Vault (token) | Escrow (lovelace) | Pool (lovelace) | Pool (token) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Idle inicial | 50 000 000 | 0 | 0 | 20 000 000 | 24 750 000 |
| Primera orden | 46 000 000 | 0 | 4 000 000 | 20 000 000 | 24 750 000 |
| Liquidación | 46 000 000 | 4 114 682 | 0 | 24 000 000 | 20 635 318 |
| Segunda orden y revocación | 42 000 000 | 4 114 682 | 4 000 000 | 24 000 000 | 20 635 318 |
| Cancelación | 46 000 000 | 4 114 682 | 0 | 24 000 000 | 20 635 318 |

El vault conservó una unidad del Thread NFT en cada continuación. El escrow albergó el marcador mientras la orden estaba abierta y quedó vacío tras cada resolución. La primera orden fijó `min_out = 3 960 000`. Los 4 114 682 átomos del fill y los 20 635 318 del pool suman los 24 750 000 átomos originales. El pool recibió los 4 000 000 lovelace completos. Los 30 bps del CPMM equivalen a 12 000 lovelace retenidos para el cálculo y la comisión de red se registró aparte. Tras la cancelación, el vault conservó los 8 000 000 lovelace contabilizados y las dos operaciones del día.

## Veredictos

| Capacidad | Veredicto | Alcance |
| --- | --- | --- |
| DEX real Minswap V2 | **NO-GO** | El flujo examinado requiere un input de pool incompatible con el vault M02-D. Falta confirmar disponibilidad viva en Preprod. |
| SIMULATED DEX | **GO** | Devnet local con contraparte de prueba y reservas custodiadas. |
| Liquidación | **GO** | Vault y escrow M02-D con la contraparte simulada en Yaci. |
| Cancelación | **GO** | Reembolso íntegro del escrow M02-D al vault, con la firma del dueño tras el plazo en Yaci. |
| Preprod | **NO-GO** | Quedan pendientes verificación de red, compatibilidad del DEX y una revisión independiente del diseño que se despliegue. |
