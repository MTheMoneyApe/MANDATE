# M11-G.8 · Ciclo asíncrono ABI v4

Base de [#27](https://github.com/MTheMoneyApe/MANDATE/pull/27) en `1c34a91f66853ca3bfc39f7072f488d59747a7eb`. Cloud, 14 de diciembre de 2026 UTC, Node 24.22.3, MeshJS y blueprint del checkout. Sin cambios de contrato.

## Alcance

- Ocho casos deterministas Vitest. Tres construyen con MeshJS las salidas de Submit y las convierten con toMeshUtxo en entradas de la siguiente transacción. Los resultados del batcher son fixtures. Se contrastan las referencias de Settings y Oracle, firma requerida del agente, débito, Thread NFT, orden pendiente, ambos receivers, canceller, identidad de orden, contadores y conservación de valor al volver a Idle.
- Los otros cinco casos comprueban los dos máximos de comisión por separado (un lovelace por encima), el agente como canceller y dos mínimos insuficientes. Con seis decimales en ambos lados, 120 000 000 × 163/250 × 99/100 = 77 457 600. El builder rechaza 77 220 000 y 77 457 599. El recorrido positivo acepta el suelo exacto y verifica también rechazo de liquidación por una unidad menos. Estos rechazos son del builder antes del envío. No prueban rechazo del nodo.
- Un caso Yaci opcional ejecuta tres órdenes consecutivas en el mismo vault. Publica activos de prueba, Settings con registro de oráculos y límite global, referencia del vault y feed MANDATE_ORACLE_V1. Crea el vault v4 y registra al agente. Cada Submit mueve 120 000 000 + 700 000 de comisión + 2 000 000 de depósito. El recorrido de éxito acredita el mínimo y devuelve el depósito. Cada cancelación devuelve principal y depósito. Se comprueba que se consumen el vault pendiente y la salida del adapter, que no queda saldo en el adapter y que el datum confirmado coincide con el construido.
- El dueño cancela antes del plazo con su firma requerida. La tercera orden conserva Pending durante RevokeAgent. El keeper espera a un slot estrictamente posterior al vencimiento y cancela con agent=None sin requerir al dueño. Se usa el camino de devolución vía adapter. La cancelación directa de una orden sin procesar queda fuera de esta suite.

**SIMULATED DEX.** Vault, feed y MinswapV2Adapter se ejecutan en el ledger local. Un script nativo de firma del batcher de prueba custodia la orden intermedia. El batcher la gasta en una transacción separada y deposita el resultado en el adapter. El precio es sintético y el activo cotizado y el token Settings se acuñan con una política local. No se validan gobernanza de Settings, liquidez, precio de mercado ni contratos de Minswap. Preprod, Mainnet y ejecución DEX pública siguen en NO-GO.

## Reproducción

Desde la raíz, con el blueprint incluido y Node ≥22, ejecutar sin variables de integración para la regresión offline.

```bash
(cd off-chain && npm ci && npx tsc --noEmit && npm test)
node --check devnet/integration.test.mjs
node --check devnet/abi-v4.mjs
```

Para el caso real local, iniciar en una terminal dedicada `yaci-devkit up --enable-yaci-store`. Esperar a que el nodo esté sincronizado y los modelos de costes activos. Desde otra terminal, ejecutar `node devnet/abi-v4.mjs`. Requiere Store en loopback 8080 y admin 10000. El runner espera el tip, falla si no llega y selecciona únicamente esta suite en serie. Evitar otras pruebas que usen el faucet durante la ejecución. Solo se generan wallets efímeras locales. Detener DevKit al terminar.

En Cloud se usó DevKit nativo y se inició Store por separado en 18080 porque 8080 estaba ocupado. El comando fue `YACI_STORE_PORT=18080 node devnet/abi-v4.mjs`. La publicación conjunta inicial superó el límite de 16 384 bytes. Se separó la referencia y se utilizaron direcciones de pago sin staking para la referencia y el cambio. Se mantuvo el límite del nodo.

## Verificación

`npx tsc --noEmit` y los dos `node --check` terminaron sin salida de diagnóstico y con código 0. El tsconfig excluye los tests, por lo que también se ejecutó en off-chain con código 0:

```bash
npx tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --types node src/vault/abi-v4-e2e.test.ts
```

Extracto literal de `npm test` (0):

```text
Bundled 12 validators from blueprint.
 Test Files  9 passed | 2 skipped (11)
      Tests  54 passed | 7 skipped (61)
```

Las siete omisiones corresponden a seis escenarios de integración previos y al nuevo escenario activado por el runner. El runner dedicado no ejecuta las integraciones antiguas. Los ocho casos offline también se ejecutan dentro del runner y se cuentan una sola vez.

Runner Yaci final (0):

```text
 Test Files  1 passed (1)
      Tests  9 passed (9)
   Start at  01:17:39
   Duration  90.56s (tests 99%, import 1%)
```

Gitleaks sobre los tres archivos en staging con `gitleaks git --staged --redact --no-banner` (0). Marcador de éxito `NO_SECRETS_FOUND`.

## Evidencia del ledger Yaci efímero

Última ejecución. Consultas locales a /blocks/{altura}/txs, /txs/{hash} y /txs/{hash}/redeemers. Se comprobó que ninguna figura como inválida. Se sumaron unit_mem y unit_steps de los redeemers por transacción. Se excluyen recargas del faucet. Los hashes pertenecen al devnet de esta sesión.

| Paso | Bloque | Hash | Fee lovelace | Mem | Steps |
|---|---:|---|---:|---:|---:|
| Supply | 360 | `559e03ec272c0cd11d0d58537522f73c9435eddbcafcb6e37ec7d64f7b3da9e6` | 184069 | 0 | 0 |
| Reference | 362 | `3a1ca4c9bb9cbbfd28b432803baf87c2f678c0ac21e9988245ee245cf9178377` | 875265 | 0 | 0 |
| Oracle | 365 | `8b3d1b6095f97057b06dbbf8635c8b698146e1323301ba0939534524c1b0c9c2` | 343778 | 294438 | 109013338 |
| Create | 368 | `c6b8e5aa38e2fbed0f680c892c6918001f58320f0f810e05c6ea5c56fed660a1` | 499925 | 657141 | 246948588 |
| Register | 370 | `d2304b9f70c633ed442257a08622844229f787c4c88e15b3a909b7044598cf82` | 520397 | 878079 | 346762230 |
| Submit-1 | 373 | `89881a4521f1c108560c7badd6e0b1b8f5001ea9c867c0a1f998d91bbb265763` | 670277 | 2257261 | 887304668 |
| Fill | 375 | `3a4908784cbc2ef9bd3e3ae285e3c7c2ce13a05f6e26ecf9d097f628ce3cc564` | 172497 | 0 | 0 |
| Settle | 377 | `7200027a3fa5be02fbd1f4a8407eef4e7140551bf8efc9c725eee0cd30475918` | 594774 | 990184 | 412290284 |
| Submit-2 | 389 | `e07074893076e8fa47dff703743d9398f432932f5a1ffe5cc8f59b838cd061d5` | 676726 | 2314413 | 905985735 |
| Refund-2 | 391 | `9bc9411d7575405f3cf31e6701a28390eced89b8855b8d63b02411f944644bd5` | 170605 | 0 | 0 |
| OwnerCancel | 393 | `f940e5ccfe56113901065e6a489c706bedc6f7049072b28bdb2be0a8618274c1` | 596620 | 991763 | 415261563 |
| Submit-3 | 406 | `944d20c65617995d565f65ca41ae4bd1f8af2484d85e268ae97bf9bff97fa0f0` | 676547 | 2312489 | 905050775 |
| Refund-3 | 408 | `ec845aea3ee9cf64da7f32f3bfc3af6baa0fccd5f3be611a0895b8ba15bf5c02` | 170605 | 0 | 0 |
| Revoke | 410 | `723a5c0d0bb79bd835c5c45601378365e71c4e8151932ad111c9d10029f19f5a` | 504924 | 660204 | 258299561 |
| KeeperCancel | 430 | `3cc33991d6b05325029fe51eece8c029fff9ca35759b50ae604635b4f88f3220` | 591785 | 977232 | 408042056 |

Total de comisiones de red en las 15 transacciones: 7248794 lovelace. Las tres comisiones del batcher de prueba se contabilizan aparte.
