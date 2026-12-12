# M01 · Especificación del vault

> Este documento registra el candidato de M01. M02-B fija el ABI v2 y las reglas administrativas implementadas en el [checkpoint B](M02_CHECKPOINT_B.md). El [checkpoint C](M02_CHECKPOINT_C.md) documenta el datum v3 y el feed autenticado. El [checkpoint D](M02_CHECKPOINT_D.md) fija la semántica del escrow de prueba.

## ABI candidato

Las declaraciones exactas de `VaultDatum`, `VaultPolicy`, `AgentCredential`, `OracleReference`, `OracleDatum`, `PendingOrder`, `VaultStatus`, `RebalanceIntent`, `VaultAction` y `ThreadAction` son tipos Aiken compilables. [Modelo Aiken aislado](../experiments/m01-vault/lib/model.ak)

- Codificación Plutus Data de Aiken v1.1.24. Los registros simples usan el constructor 0, los campos siguen el orden declarado y los enums usan índices desde 0 en orden de fuente. `Option` usa `Some(0)` y `None(1)`. `VaultDatum.version` y `OracleDatum.version` valen 1 para este ABI. Fijar vectores CBOR entre Aiken y Mesh antes de publicar builders. Usar enteros de precisión arbitraria (por ejemplo `bigint` y strings decimales en JSON), hashes y bytes explícitos.
- Un `AssetId` es un par de bytes `(policy, name)`. ADA es `("", "")` en bytes y usa 6 decimales. Otros activos requieren política de 28 bytes y nombre de 0–32 bytes. Clave de ordenamiento lexicográfico por política y luego nombre, sin duplicados al construir colecciones. El par de oracle y trade se ordena por **dirección** `(offer, ask)`, nunca por orden lexicográfico. P0 usa un par con exactamente una pierna ADA, fijado por política. Una orientación inversa exige actualización del par estando Idle y un feed explícitamente autenticado para esa orientación. Decimales enteros 0–18 fijados por el dueño y cotejados con el datum de oráculo. Las cantidades de ledger se expresan en átomos, los límites y tarifas ADA en lovelace, los porcentajes en bps enteros.
- Tiempo POSIX ms. Normalizar el intervalo del ledger a `[L,U)` con límites finitos y `L<U`. Definir `U-1` como último ms permitido. `expires_at_ms` y `valid_until_ms` son exclusivos. `budget_day=floor(L/86_400_000)` desde Unix epoch. Contadores y nonce son enteros no negativos. `agent=None` impide Submit. `status` contiene la única orden o Idle. Payout de testnet validado del lado constructor; script comprueba la dirección completa fijada incluidos los bytes de las credenciales de stake.
- La política se acepta sólo con rangos positivos y coherentes, `max_slippage_bps < 10_000`, límites de tamaño y un solo par. El dueño fija `owner` y `payout` al crear. En P0, Create acepta exclusivamente `VerificationKey` para el dueño y rechaza que éste sea el agente. Su rotación exige cerrar y crear otro vault en P0. UpdatePolicy puede cambiar el agente y los límites sin reiniciar contadores. Con pendiente sólo se permiten cambios de agente por revocación, además del manejo del pedido y Emergency. Mantener el presupuesto por día durante todos los cambios de política, incluso si un nuevo límite queda por debajo de lo consumido.
- El prototipo compila los tipos y verifica aritmética, un round trip de estado y una llamada a autorización upstream. Falta integrar los tipos en validadores y generar el blueprint del vault.

## Identidad, valor y cotas

El mint de Thread NFT consume un seed único y crea exactamente +1 unidad bajo la política parametrizada. Nombre de 32 bytes derivado del hash del seed serializado con dominio de creación. El constructor de mint valida el único output inicial, su dueño, el esquema y el mínimo de ADA. Cada transición viva consume un único vault reconocido y crea exactamente un output con su NFT en la misma dirección completa. Validar inline datum, mismo owner/payout y esquema, y cantidad de NFT total 1 en la entrada y salida de vault. Rechazar cualquier mint/burn de esa política salvo Create/Close. Prohibir otros inputs/outputs de vault en la misma transacción dentro del ámbito del protocolo P0, compartir un solo payout, o usar una misma salida para dos obligaciones. Eliminar ambigüedad mediante localizadores de salida y cardinalidad, y verificar valor **por activo**, mediante igualdad sobre los deltas autorizados. Fondos externos del firmante pagan la red, collateral y top-ups de min-ADA. No imputar fees, certificados, donaciones, retiros de recompensas ni movimientos ocultos al vault. Prohibir operaciones de gobernanza y certificados que puedan consumir fondos en transacciones del vault P0.

El marcador de orden tiene política propia aprobada. Su nombre se deriva de `blake2b_256(serialise_data(Shape(domain, vault_ref, nonce)))` con dominio fijo en bytes UTF-8 `MANDATE_ORDER_V1` y shape de constructor 0 de tres campos en ese orden. Su mint exige consumir el vault exacto y Submit. En esa misma transacción, el marcador se coloca en el único escrow aprobado y Pending registra el nombre. Localizar el escrow futuro por marcador + script + datum. Evitar la dependencia circular de guardar el ID de la transacción que aún se construye. La política de marcador debe exigir su quema en Settle/Cancel y prohibir nuevos marcadores durante ambas acciones. El Thread NFT vive siempre en el vault. El escrow autentica y vincula el NFT, el nonce de Submit, dirección de retorno completa, dueño canceller, restricciones y reserva registradas. El vault autentica la misma orden, y ambos validadores atan su acción y sus índices de salida a la misma transición.

## Oráculo y admisión

La política fija el asset ID del NFT de feed, script de bloqueo y credencial de updater. Submit requiere un único reference input que coincida con el `oracle_ref` de la intención, con NFT exacto y datum inline versión 1. Verificar identidad y dirección de la referencia. La política de mint y el script del feed deben garantizar emisión de un solo NFT y continuidad, y cada actualización debe exigir la credencial de updater fijada (clave o script independiente), incrementar secuencia y ligar el timestamp a su propia ventana válida. El UTxO histórico identifica la última versión viva por el NFT único. Leer un datum no prueba quién firmó su creación: antes de habilitar un feed, verificar su script parametrizado, política, inicialización y rutas de actualización. El consumidor comprueba el identificador de updater por su asociación al script aprobado. Agente y keeper no controlan el updater. P0 usa un feed de confianza explícita y no afirma que el precio sea económicamente correcto. Definir circuito de suspensión por desviación y fuentes independientes antes de despliegue. Ningún input controlado sólo por el agente configura la procedencia.

Cotejar secuencia, par y decimales exactos contra la intención y la política. Numerador/denominador positivos, canónicos como fracción reducida y acotados antes de operar (límite candidato 10^18 por componente). Precio en unidades humanas de ask por una unidad humana de offer. `observed_at_ms <= L` y `(U-1)-observed_at_ms <= max_oracle_age_ms` validan frescura para todo el intervalo. Verificar ancho máximo `U-L` y `U <= min(intent.expires_at_ms, agent.valid_until_ms, order_expires_at_ms)`. Deadline de escrow se acota desde L por `max_order_lifetime_ms` y queda en Pending. Settle sólo antes de su deadline. Oráculo nuevo no reescribe precio ni condiciones de una orden ya admitida.

```text
n = offered_atoms × num × 10^ask_decimals × (10_000 − slippage_bps)
d = den × 10^offer_decimals × 10_000
mandatory_min_out_atoms = ceil(n / d) = (n + d − 1) div d
signed_order_min_out_atoms ≥ mandatory_min_out_atoms
```

Redondear hacia arriba una sola vez tras escalar, jamás truncar el umbral intermedio. 120 tADA × (163/250) × 0.99 = 77.4576 quote. A 6 decimales, umbral **77 457 600**, 77.22 = **77 220 000** y se rechaza. A 2 decimales, ceil da 7 746 átomos (77.46). Una cotización disponible que no alcanza el umbral implica HOLD. El mínimo cubre monto **neto recibido**, sin permitir que una tarifa lo reduzca.

El intent valida el UTxO actual del vault, su nonce, versión de política, reference input del oráculo, secuencia, dirección del par, cantidad, mínimo y deadlines. La firma de transacción del agente cubre esos datos; M01 no propone firma off-chain separada ni autoridad de replay reutilizable. El motor debe devolver `HOLD / INSUFFICIENT_HISTORY` con menos de 30 observaciones de precio válidas del par. M04 define retorno esperado, covarianza y recalcula beneficio tras recortar el tamaño por política. La regla de historial vive off-chain y no sustituye los checks on-chain.

## Presupuesto

En Submit exigir que L y U−1 pertenezcan al mismo día UTC y que el día no retroceda. Reiniciar sólo al primer Submit de un día posterior. Cargar bruto una vez: 1 intento y capital nocional ADA. Si offer es ADA, cargar `offered_atoms`. Si ask es ADA, cargar el techo de la conversión racional oracle en lovelace **antes** de aplicar slippage. Comparar por separado con máximo por orden, `trades_used + 1 <= max_trades_per_day` y `lovelace_used + charge <= max_daily_lovelace`. Batcher fee y depósito tienen límites independientes por pedido. Ni Cancel ni Settle acreditan capacidad al contador. Emergency y cambio de política preservan día y contadores.

## Máquina de estados

```mermaid
stateDiagram-v2
    [*] --> Idle: CreateVault
    Idle --> PendingRebalance: SubmitRebalance
    PendingRebalance --> Idle: SettleRebalance
    PendingRebalance --> Idle: CancelRebalance
    Idle --> Idle: Deposit / UpdatePolicy / RevokeAgent / EmergencyWithdraw
    PendingRebalance --> PendingRebalance: RevokeAgent / EmergencyWithdraw
    Idle --> [*]: CloseVault
```

Cada transición que gasta el vault e instala continuación incrementa nonce exactamente en 1. CreateVault inicia nonce, versión de política y contadores en 0 y deriva día de L. Las transiciones que no listan oráculo ni Settings no requieren esas referencias. Settle/Cancel ignoran una pausa o revocación posterior para recuperar valor. El escrow mantiene una sola orden completa, sin fills parciales en P0.

| Acción | Autoridad, inputs y referencias | Outputs, conservación y estado | Rechazo esperado |
|---|---|---|---|
| CreateVault | Dueño firma y consume seed más financiación externa. Mint `CreateVault`. | Único vault Idle con NFT, política válida y al menos el mínimo de ADA. Inicializar estado y nonce. | Seed ausente, owner ausente, mint ≠ +1, datum/payout inválido. |
| Deposit | Cualquier donante aporta financiación. Consume vault Idle y fondos del donante. | Continuación con aporte positivo de activos permitidos y preservación de cada balance anterior, contadores y configuración. Nonce +1. | Pendiente, delta negativo, NFT adicional, cambio de política. |
| SubmitRebalance | Agente vigente firma. Consume vault Idle. Refiere oracle identificado y Settings global autenticado si la instancia lo habilita. | Continuación Pending con NFT, presupuesto cargado, nonce +1. Escrow recibe sólo offer exacto, depósito y batcher fee capados y marcador único. Si offer es ADA sumar esos tres conceptos en el mismo activo. Sin otros deltas del vault. | Política/nonce/ref incorrectos, agente revocado, oráculo falso, mínimo bajo, ventana inválida, cap, salida extra o NFT enviado fuera. |
| SettleRebalance | Keeper sin autoridad de gasto general. Consume vault Pending y escrow exacto con redeemer de fill autorizado por el adaptador, antes del deadline. | Quemar marcador. Continuación Idle, nonce +1, con ask ≥ mínimo neto y depósito completo devuelto al vault. El escrow libera sólo el offer negociado y batcher fee acordados. El prebalance del vault permanece íntegro por activo más los créditos esperados. | Escrow alternativo, retiro de prebalance, fill parcial, redirección, retirada de fee superior a lo acordado, deadline vencido o salida compartida. |
| CancelRebalance | Dueño firma; cualquiera puede completar tras deadline sólo si el adaptador autentica refund determinista. Consume vault y escrow exacto. | Quemar marcador. Continuación Idle, nonce +1, retorno exacto de offer, depósito y fee sin usar en P0. Los fondos externos pagan red. Preservar contadores. | Cancel sin autoridad antes de expiry, refund corto, marcador no quemado o consumo por settlement concurrente. |
| RevokeAgent | Dueño firma, consume vault en cualquier estado. | Continuación con balances y pendiente intactos, `agent=None`, nonce +1 y versión de política +1. | Agente/keeper firma en lugar de dueño, cambio a otro agente o alteración del escrow/contadores. |
| UpdatePolicy | Dueño firma, consume vault Idle. | Continuación con política y/o agente actualizados, versión +1, nonce +1, sin mover balances ni resetear presupuesto. | Pending, modificación de owner/payout, límites inválidos, cambio no autorizado. |
| EmergencyWithdraw | Dueño firma, consume vault en cualquier estado; escrow queda fuera. | Enviar sólo capital libre al payout fijo, preservando valor restante y mínimo ADA, NFT, pendiente y contadores. Nonce +1, agente se revoca y versión +1. Toda salida autorizada se contabiliza exactamente. | Dueño ausente, payout cambiado, NFT quemado, consumo del escrow o pérdida del pendiente. |
| CloseVault | Dueño firma. Consume vault Idle, política de NFT autoriza `BurnVault`. | Quemar exactamente 1 NFT. Todo otro balance al payout fijo. Sin continuación. | Pending, dueño ausente, NFT no quemado, salida compartida o payout incorrecto. |

Al expirar un pedido sin salida cancelable el vault sigue Pending. Reintentar desde nuevo UTxO de vault tras una revocación; no asumir que revocar deshace la orden. El agente no inicia otra operación antes de la recuperación. Cierre y reconfiguración quedan bloqueados hasta resolución demostrable. Un adaptador incapaz de cumplir ese invariante queda fuera de P0.
