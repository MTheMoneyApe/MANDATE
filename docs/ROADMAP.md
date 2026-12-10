# MANDATE · Roadmap

| Etapa | Alcance | Condición de salida |
|---|---|---|
| M01 · Diseño | Wrapper, ABI candidato, invariantes, amenazas y prototipo puro en Aiken. | Revisión del diseño y evidencia de pruebas separada del scaffold. |
| M02 · Implementación aislada | Validator y política NFT, feed autenticado, adaptador de prueba, pruebas de transacciones y builder en devnet. | Ejecutar casos positivos y adversariales para cada transición, incluida liquidación/cancelación concurrente. Generar blueprint, verificar vectores Aiken/Mesh y medir ExUnits con casos máximos. |
| M02 · Compuerta Preprod | Probar que la integración de destino cumple la composición atómica. | ABI, disponibilidad de pools/batcher y pruebas de retorno/cancelación verificadas, o simulador de alcance etiquetado y revisado. Revisión independiente y cero hallazgos críticos abiertos. Usar activos de prueba. |
| Integración de producto | Exponer actualización, revocación, recuperación y estados con observabilidad frente a expiraciones, reintentos y rollback del indexador. | El dueño puede distinguir estado de orden, operación confirmada y capital recuperable sin depender de un keeper concreto. |
| M04 · Motor cuantitativo | Historial mínimo, retorno esperado, covarianza, recálculo tras clipping, costes y backtests walk-forward. | HOLD verificable, exactitud de cantidades enteras y propuestas ligadas a nonce, UTxO y caducidad. |

**GO condicionado para comenzar M02 en devnet** con el adaptador propio de prueba y la especificación M01. **NO-GO para Preprod** mientras siga pendiente su compuerta. [Decisión de arquitectura](ARCHITECTURE.md) · [Modelo de amenazas](THREAT_MODEL.md)
