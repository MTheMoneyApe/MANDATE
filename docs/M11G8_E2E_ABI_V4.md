# M11-G.8 · Ciclo asíncrono ABI v4

Base de [#27](https://github.com/MTheMoneyApe/MANDATE/pull/27) en `1c34a91f66853ca3bfc39f7072f488d59747a7eb`. Cloud, 14 de diciembre de 2026 UTC, Node 24.22.3, MeshJS y blueprint del checkout. Sin cambios de contrato.

## Alcance

- Ocho casos deterministas Vitest. Tres construyen con MeshJS las salidas de Submit y las convierten con toMeshUtxo en entradas de la siguiente transacción. Los resultados del batcher son fixtures. Se contrastan las referencias de Settings y Oracle, firma requerida del agente, débito, Thread NFT, orden pendiente, ambos receivers, canceller, identidad de orden, contadores y conservación de valor al volver a Idle.
- Los otros cinco casos comprueban los dos máximos de comisión por separado (un lovelace por encima), el agente como canceller y dos mínimos insuficientes. Con seis decimales en ambos lados, 120 000 000 × 163/250 × 99/100 = 77 457 600. El builder rechaza 77 220 000 y 77 457 599. El recorrido positivo acepta el suelo exacto y verifica también rechazo de liquidación por una unidad menos. Estos rechazos son del builder antes del envío.
- **Pruebas de rechazo adversarial on-chain (M11-G.8b):** dentro del caso Yaci en vivo, inmediatamente después de `Register` (`nonce=1`, estado `Idle`), se construyen tres transacciones `SubmitRebalance` maliciosas en crudo con `new TxBuilder({ provider, network, evaluator: null })` y `minswapOrderDatumData` directo — omitiendo por completo los guardrails off-chain de `buildSubmitRebalanceTx` y `validateOrderCanceller` así como la pre-evaluación local —, firmadas por `agent.wallet` y enviadas directamente al nodo Yaci vía `provider.submitTx(maliciousTx.signedTx!)`:
  - **Vector A (Slippage M01):** `expected_min_out = 77_220_000n` (por debajo del suelo obligatorio `77_457_600n` para `120 tADA` @ `163/250` con `100 bps` usando el feed autenticado `MANDATE_ORACLE_V1`).
  - **Vector B1 (Batcher Fee Overflow):** `batcher_fee_lovelace = 1_000_001n` (`> policy.max_batcher_fee_lovelace` `1_000_000n` y `> settings.global_max_batcher_fee_lovelace` `900_000n`).
  - **Vector B2 (Agent as Canceller):** `canceller = CancellerOwner(agent_pkh)`.
  Cada envío es rechazado on-chain por el evaluador Plutus V3 de `cardano-node` (Conway, Protocol Version 11) ejecutando `vault.ak`, y se re-consulta el UTxO del Vault en Yaci inmediatamente después de cada rechazo para demostrar preservación total (`txHash#outputIndex`, Thread NFT, saldo, `nonce=1`, estado `Idle` y `plutusData` idéntico).
- Un caso Yaci opcional ejecuta a continuación tres órdenes válidas consecutivas en el mismo vault intacto. Publica activos de prueba, Settings con registro de oráculos y límite global, referencia del vault y feed MANDATE_ORACLE_V1. Crea el vault v4 y registra al agente. Cada Submit mueve 120 000 000 + 700 000 de comisión + 2 000 000 de depósito. El recorrido de éxito acredita el mínimo y devuelve el depósito. Cada cancelación devuelve principal y depósito. Se comprueba que se consumen el vault pendiente y la salida del adapter, que no queda saldo en el adapter y que el datum confirmado coincide con el construido.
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

En Cloud se usó DevKit nativo (`yaci-devkit up --enable-yaci-store`) con Store en `http://127.0.0.1:8080/api/v1/` y admin en `10000`. La publicación conjunta inicial superó el límite de 16 384 bytes; se mantuvo la separación de la referencia y direcciones de pago sin staking para referencia y cambio.

## Verificación

`npx tsc --noEmit` y los dos `node --check` terminaron sin salida de diagnóstico y con código 0. El tsconfig excluye los tests, por lo que también se ejecutó en off-chain con código 0:

```bash
npx tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --types node src/vault/abi-v4-e2e.test.ts
```

Extracto literal de `npm test` offline (0):

```text
Bundled 12 validators from blueprint.
 Test Files  9 passed | 2 skipped (11)
      Tests  54 passed | 7 skipped (61)
```

Las siete omisiones corresponden a seis escenarios de integración previos y al escenario Yaci activado por el runner. El runner dedicado no ejecuta las integraciones antiguas. Los ocho casos offline también se ejecutan dentro del runner y se cuentan una sola vez.

Runner Yaci final (`node devnet/abi-v4.mjs`, exit 0):

```text
 Test Files  1 passed (1)
      Tests  9 passed (9)
   Start at  01:53:05
   Duration  93.14s (transform 443ms, setup 0ms, collect 1.60s, tests 91.15s, environment 0ms, prepare 111ms)
```

## Evidencia de rechazo adversarial on-chain (M11-G.8b)

Los tres vectores maliciosos se construyeron con `evaluator: null` (sin guardrails off-chain ni pre-evaluación local), se firmaron con `agent.wallet` y se enviaron directamente a `http://127.0.0.1:8080/api/v1/tx/submit` contra el Vault UTxO activo `99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480#0` (script hash de `vault.ak`: `df89eb4de870733ee3dfa483a086bc897ff399f7d527596ac52f9463`, `nonce=1`, `Idle`, `800000000` lovelace).

| Vector | Parámetro malicioso | TxHash rechazado | HTTP `/api/v1/txs/{hash}` | Estado del Vault tras rechazo |
|---|---|---|---|---|
| **Vector A (Slippage M01)** | `expected_min_out = 77_220_000` (`< 77_457_600` floor) | `4679c8a919d96ccbde375cd4d2df4ecf3800da98b102902a715f9c8238ccf860` | `404` (no ingresó al ledger) | `99bd2373...#0` intacto (`nonce=1`, `Idle`, `800000000` lovelace, Thread NFT=1) |
| **Vector B1 (Batcher Fee)** | `batcher_fee_lovelace = 1_000_001` (`> 1_000_000` policy / `900_000` global) | `28838e043ef2ef9a97d354df1db3c16212e4e51e92edd313f399bc2eaa21e6d9` | `404` (no ingresó al ledger) | `99bd2373...#0` intacto (`nonce=1`, `Idle`, `800000000` lovelace, Thread NFT=1) |
| **Vector B2 (Agent Canceller)** | `canceller = CancellerOwner(agent_pkh)` | `d751d56fd2588b340936ffc54b5d8a9b1639323e2c926c3a7520fc72a0aa1490` | `404` (no ingresó al ledger) | `99bd2373...#0` intacto (`nonce=1`, `Idle`, `800000000` lovelace, Thread NFT=1) |

Error literal devuelto por el nodo Yaci (`cardano-node` Conway / Plutus V3, idéntica estructura en los tres vectores, omitiendo únicamente el volcado base64 de bytes del script):

```text
ADVERSARIAL_REJECTED [vector-a-slippage-m01] txHash=4679c8a919d96ccbde375cd4d2df4ecf3800da98b102902a715f9c8238ccf860
ADVERSARIAL_ERROR [vector-a-slippage-m01] {"data":{"status_code":400,"error":"400 BAD_REQUEST","message":"{\"contents\":{\"contents\":{\"contents\":{\"era\":\"ShelleyBasedEraConway\",\"error\":[\"ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (PlutusFailure \\\"\\\\nThe PlutusV3 script failed:\\\\nBase64-encoded script bytes: <omitted> The script hash is:ScriptHash \\\\\\\"df89eb4de870733ee3dfa483a086bc897ff399f7d527596ac52f9463\\\\\\\"\\\\nThe plutus evaluation error is: CekError An error has occurred:\\\\nThe machine terminated because of an error, either from a built-in function or from an explicit use of 'error'.\\\\nCaused by: error\\\\nThe protocol version is: Version 11\\\\nScriptInfo: SpendingScript (TxOutRef {txOutRefId = 99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480, txOutRefIdx = 0}) ...
VAULT_PRESERVED [vector-a-slippage-m01] utxo=99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480#0 nonce=1 status=Idle lovelace=800000000

ADVERSARIAL_REJECTED [vector-b1-batcher-fee] txHash=28838e043ef2ef9a97d354df1db3c16212e4e51e92edd313f399bc2eaa21e6d9
ADVERSARIAL_ERROR [vector-b1-batcher-fee] {"data":{"status_code":400,"error":"400 BAD_REQUEST","message":"{\"contents\":{\"contents\":{\"contents\":{\"era\":\"ShelleyBasedEraConway\",\"error\":[\"ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (PlutusFailure \\\"\\\\nThe PlutusV3 script failed:\\\\nBase64-encoded script bytes: <omitted> The script hash is:ScriptHash \\\\\\\"df89eb4de870733ee3dfa483a086bc897ff399f7d527596ac52f9463\\\\\\\"\\\\nThe plutus evaluation error is: CekError An error has occurred:\\\\nThe machine terminated because of an error, either from a built-in function or from an explicit use of 'error'.\\\\nCaused by: error\\\\nThe protocol version is: Version 11\\\\nScriptInfo: SpendingScript (TxOutRef {txOutRefId = 99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480, txOutRefIdx = 0}) ...
VAULT_PRESERVED [vector-b1-batcher-fee] utxo=99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480#0 nonce=1 status=Idle lovelace=800000000

ADVERSARIAL_REJECTED [vector-b2-canceller-agent] txHash=d751d56fd2588b340936ffc54b5d8a9b1639323e2c926c3a7520fc72a0aa1490
ADVERSARIAL_ERROR [vector-b2-canceller-agent] {"data":{"status_code":400,"error":"400 BAD_REQUEST","message":"{\"contents\":{\"contents\":{\"contents\":{\"era\":\"ShelleyBasedEraConway\",\"error\":[\"ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (PlutusFailure \\\"\\\\nThe PlutusV3 script failed:\\\\nBase64-encoded script bytes: <omitted> The script hash is:ScriptHash \\\\\\\"df89eb4de870733ee3dfa483a086bc897ff399f7d527596ac52f9463\\\\\\\"\\\\nThe plutus evaluation error is: CekError An error has occurred:\\\\nThe machine terminated because of an error, either from a built-in function or from an explicit use of 'error'.\\\\nCaused by: error\\\\nThe protocol version is: Version 11\\\\nScriptInfo: SpendingScript (TxOutRef {txOutRefId = 99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480, txOutRefIdx = 0}) ...
VAULT_PRESERVED [vector-b2-canceller-agent] utxo=99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480#0 nonce=1 status=Idle lovelace=800000000
```

## Evidencia del ledger Yaci efímero (15 transacciones válidas)

Última ejecución inmediatamente posterior a los tres rechazos adversariales sobre el mismo Vault UTxO intacto. Consultas locales a `/api/v1/txs/{hash}` y `/api/v1/txs/{hash}/redeemers`. Se sumaron `unit_mem` y `unit_steps` de los redeemers por transacción. Se excluyen recargas del faucet. Los hashes pertenecen al devnet de esta sesión.

| Paso | Bloque | Hash | Fee lovelace | Mem | Steps |
|---|---:|---|---:|---:|---:|
| Supply | 300 | `fb127a7cee47a1dea319c353c448ef0041c0a5dbca7287506625ed1d2f1c89fa` | 184069 | 0 | 0 |
| Reference | 302 | `6802e7db2a711babc55d2b897a2e3f3f41a3f7b79d0297e4ed2c28f7f36a7d05` | 875265 | 0 | 0 |
| Oracle | 305 | `c66aa7f007a3b2cfcac087b0c53a261d38ecae4e7080a82add93fd6e90570e98` | 343778 | 294438 | 109013338 |
| Create | 308 | `32eab938b2ee10e35352962f68123abca3bc17c5f36ce11af2cf9ad9d2af525a` | 499925 | 657141 | 246948588 |
| Register | 310 | `99bd2373dddfdec5fe1a52f5b5313e78d23817e735233fffe66aab7dc1e1d480` | 520397 | 878079 | 346762230 |
| Submit-1 | 314 | `0ca53a801b349557320c3121c1165a596b7d92f75bc4bbb07a275cb0fe5e346e` | 672607 | 2284176 | 898077080 |
| Fill | 316 | `dd04658944fa1551976c0982cf014e6bc173d4b5a098c57c071e6bdaf187d3e9` | 172497 | 0 | 0 |
| Settle | 319 | `0170af63139b4b2587841c680ff20bf9e192ae35565e2860c7b0a2fc529caed9` | 594395 | 986754 | 409775526 |
| Submit-2 | 330 | `5c3e28cc947f8b2d90e694b1efc6bbef54725d46667413491e31517d97fe358c` | 679055 | 2341328 | 916758147 |
| Refund-2 | 333 | `9aa4de2860ee05fb9f5387840e3dce662ac3dc87462a98a26c740ef71014d41d` | 170605 | 0 | 0 |
| OwnerCancel | 335 | `84cfef9e0df6708c6a037412922cc8ffad0c2b857d71fcbb2c0b46ae68734254` | 596240 | 988333 | 412746805 |
| Submit-3 | 348 | `cd3d022a9a4b82a6403d948b133af57d64336b8e6a237d10da9d39046f665d76` | 678877 | 2339404 | 915823187 |
| Refund-3 | 350 | `3864748c38eb42d3d2ff63c5a0eb0c61c1b1afb5ea08c110189adc4948e6e574` | 170605 | 0 | 0 |
| Revoke | 352 | `f3b415e1e86dee5a099db6c5850b7f085154f2c60e0110780153772dfa84e3ef` | 505334 | 664098 | 260877038 |
| KeeperCancel | 370 | `4277e2a28e69b2b849d303758b202d573ae1507cf1f675be23796c24702d5a2e` | 592164 | 980662 | 410556814 |

Total de comisiones de red en las 15 transacciones válidas: 7255813 lovelace. Las tres comisiones del batcher de prueba se contabilizan aparte.
