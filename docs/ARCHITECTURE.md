# MANDATE · Arquitectura del Smart Vault

## Decisión M01

Adoptar **B, un wrapper de vault compuesto con ContractsLibrary**. Su validador despacha las acciones del vault y conserva la autoridad del dueño, la continuidad NFT y la contabilidad como invariantes explícitas de cada transición. Reutilizar primitivas compatibles de autorización, Settings e identidad/continuidad previa revisión de sus precondiciones. La decisión se apoya en el código de referencia y en pruebas aisladas de M01. El ABI del DEX y el coste de transacciones completas quedan pendientes.

| Criterio | A · Smart Wallet y extensiones | B · Wrapper propuesto |
|---|---|---|
| Dueño y agente | El quorum de Settings y todos los scripts de retirada protegen `Spend`. Admin se fija como parámetro y tiene una ruta separada. Una extensión puede exigir la clave del agente, pero su acción debe coexistir con el quorum. | Owner `Credential` fijado al crear, distinto del agente. El agente sólo firma Submit. Settle es verificable por datos y puede construirlo cualquier keeper. |
| Cierre administrativo | `Close` autoriza al admin, quema el NFT y desregistra extensiones. Puede enviar fondos a cualquier destino y no ejecuta la política ordinaria de gasto. | Close sólo con dueño, Idle, destino fijado y quema. Emergency conserva el NFT y cualquier obligación pendiente. |
| Cambios de permisos | `UpdatePermissions` permite altas/bajas de scripts por el admin y conserva datos de extensiones retenidas; requiere operar registros de stake. | Transiciones explícitas UpdatePolicy/RevokeAgent, con separación de firmas. Owner y payout se preservan. |
| Thread NFT | Identidad y continuidad nativas. El Spend de referencia exige que el vault no gane valor, lo que dificulta retornos de settlement por esa misma rama. | Una continuación única en toda transición viva. El cierre de un pedido valida sus entradas y devuelve valor al vault en la misma transacción. |
| Presupuesto | Los predicados upstream limitan salida neta ADA por gasto o período. Dos fases y un contador independiente necesitan estado/validadores adicionales. | Cargar capital bruto y un intento irrevocablemente al aceptar Submit. Preservar el débito en cancelación o settle. |
| Oráculo | Retirada dedicada puede leer el oráculo, pero hay que atar su decisión al vault, al pedido y al tipo de acción. | Provenir de NFT y script fijados por el dueño, con referencia exacta, feed autenticado, par, frescura y redondeo en la admisión. |
| DEX asíncrono | Las extensiones deben representar la vida del pedido y respetar las restricciones y ramas del core. Los depósitos son otra rama con otros scripts. | Un pendiente por vault, escrow tipado, liquidación o cancelación atómica y autoridad separada. Requiere un DEX compatible con esta composición. |
| Cancelación y recuperación | La extensión no redefine `Close`; asegurar el retorno y las rutas alternativas exige una coordinación externa o un fork. | Cancelación autentica la salida de escrow. Revocar conserva el pendiente. Expirar no recupera UTxOs. |
| Complejidad y ExUnits | Core más quorum, registro de withdrawals, ejecución de extensiones, DEX y scripts auxiliares. Menor código propio para un pago simple. | Más invariantes propias y riesgo de omisiones. Menos capas de autorización ordinaria. Medir ambas alternativas con transacciones completas antes de fijar límites y optimizar. |

Evidencia principal en `smart_wallet.ak` (Spend/UpdatePermissions/Close), `checks.ak`, `authorization.ak` y la especificación de Smart Wallet. Un script usado como credencial del dueño debe autorizar cada acción pertinente del vault consumido. En P0, habilitar sólo dueños por clave hasta probar conformance del retiro de autorización. [Validador v0.2.0](https://github.com/input-output-hk/contracts-library/blob/eb559f2e1267d5a6664d8832f7f3941a3fd016d5/onchain/validators/smart_wallet/smart_wallet.ak) · [Especificación upstream](https://github.com/input-output-hk/contracts-library/blob/eb559f2e1267d5a6664d8832f7f3941a3fd016d5/docs/smart-wallet/spec.md) · [Predicados Aiken](https://github.com/input-output-hk/contracts-library-aiken/tree/14845802e638f57c1a241a667fcc3fda1ba042fe)

## Límites de confianza

```mermaid
flowchart LR
    Q[Motor cuantitativo sin claves] --> I[Intent ligado al estado]
    I --> A[Agente firma Submit]
    O[Dueño firma control y recuperación] --> V[Vault UTxO con NFT]
    F[Feed con actualización autenticada] --> V
    A --> V
    V --> E[Escrow específico del adaptador]
    K[Keeper compone liquidación] --> E
    E -->|liquidación o cancelación atómica| V
```

El vault valida capital, identidad y destino. Mesh construye y evalúa transacciones, el CIP-57 fija la interfaz con Aiken y el indexador aporta descubrimiento. El motor propone, el agente firma sólo Submit y el keeper no recibe control de activos. Política personal en el datum. Un eventual Settings global limita admisión (pausa de Submit) y se autentica desde parámetros del script, con semántica y gobernanza propias. P0 funciona sin Settings global. La actualización de un feed requiere autoridad configurada por el dueño y no concede derechos sobre el vault.

## Compuerta DEX

El adaptador debe demostrar en una misma transacción consumo del escrow exacto y del vault, prueba de liquidación o cancelación, y retorno a la continuación autenticada. La orden sólo lleva el capital autorizado, un depósito y la tarifa limitada. El marcador del pedido es separado del NFT del vault. Si un batcher sólo permite pagar a una dirección o agrupar órdenes sin consumir el vault, esa interfaz no satisface este diseño. No aceptar un tx hash off-chain o un pago similar como prueba. Probar primero un escrow de devnet con estos mismos límites. Minswap V2, batcher, matching de datum, refunds y ejecución en Preprod siguen sin verificar. Una futura modalidad con recibo autenticado requeriría su propio diseño y revisión. [ADR M00B](MANDATE_M00B_CP5_ARCHITECTURE_DECISION.md)

## Versiones

Aiken v1.1.24, Plutus V3, stdlib v4.0.0, ContractsLibrary Aiken v0.2.0 `14845802e638f57c1a241a667fcc3fda1ba042fe`, Mesh bindings 0.2.0 `eb559f2e1267d5a6664d8832f7f3941a3fd016d5`, Mesh core 2.0.1. El proyecto aislado prueba los tipos y la aritmética. Gift Card conserva su dependencia Aiken v0.1.0. Fijar y verificar hashes parametrizados, esquema del ABI y lockfiles antes de producir builders del vault. No se han medido ExUnits de transacciones del vault. Medir casos máximos, incluido estado, multiasset, oráculo, certificados, ordinales de outputs, scripts/redeemers, tamaño total y margen por era. [Evidencia M00B](research/CONTRACTS_LIBRARY_FEASIBILITY.md)
