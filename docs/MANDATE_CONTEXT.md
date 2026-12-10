# MANDATE · Contexto del producto

MANDATE es un vault personal no custodial en Cardano para rebalanceo spot mediante swaps. El motor calcula y propone. Un agente sólo puede ejecutar una propuesta vigente dentro de la política firmada por el dueño. Cardano valida el flujo de fondos. El dueño puede revocar al agente y recuperar capital libre por un destino fijado al crear el vault.

| Actor | Responsabilidad |
|---|---|
| Dueño | Crear vault, elegir feed y par, configurar presupuesto y agente, revocar, cancelar u ordenar recuperación. |
| Motor cuantitativo | Evaluar datos y producir intent o HOLD. Carece de acceso a claves. |
| Agente | Construir o firmar Submit restringido por estado, oráculo y política. |
| Keeper | Entregar transacciones de settlement o completar un refund determinista autorizado. |
| Feed | Publicar observaciones bajo autoridad independiente. |
| Adaptador | Demostrar en cadena identidad del escrow, entrega y devolución a la continuación correcta. |

P0 cubre un par spot dirigido por política y una sola orden pendiente por vault. P1 podrá evaluar posiciones LP, más pares y rotación de credenciales. Preprod es un destino condicionado. Devnet usa activos efímeros. [ADR M00B](MANDATE_M00B_CP5_ARCHITECTURE_DECISION.md) · [Roadmap](ROADMAP.md)
