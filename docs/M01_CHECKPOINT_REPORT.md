# MANDATE · Checkpoint M01

## Línea base y entrega

- Repositorio público `MTheMoneyApe/MANDATE`. `git ls-remote --symref origin HEAD refs/heads/main` confirmó `main` y `9debf0008c5cb6200ca998f493a905000be7afe8`.
- El checkout existente de M00B estaba limpio. Se adelantó su rama local main con `git merge --ff-only origin/main`. `git merge-base --is-ancestor 67d89f00bd18591357849c137ee5663620186894 origin/main` salió 0. Se leyeron los seis documentos requeridos, incluido el ADR CP5.
- Rama `feat/m01-vault-architecture` creada sobre el SHA exacto. Los cambios se limitan a seis documentos y un proyecto Aiken aislado. El scaffold, configuración de red y Gift Card/Settings se usaron como baseline de regresión.

## Resultado de diseño

Se elige el wrapper sobre primitivas de ContractsLibrary. La admisión carga presupuesto y contador al presentar la orden. El NFT del vault permanece en su UTxO durante todo el flujo. La recuperación de un pendiente requiere un escrow que cumpla el protocolo de retorno. El resultado económicamente seguro depende también de la autenticidad y calidad del feed. M04 implementará análisis cuantitativo y la regla de historial mínimo.

## Verificación en Codex Cloud

Checkout de pruebas del scaffold extraído con `git archive HEAD` antes de editar la rama. Se usaron Aiken v1.1.24, Just 1.55.1, Node v24.22.3, npm 11.19.1 y Yaci 0.12.0. Cachés escribibles vía `XDG_CACHE_HOME` y `npm_config_cache`. El wrapper temporal de M00B usó el proxy HTTPS y la truststore del sistema para Yaci. Los tests del proyecto Aiken se ejecutaron desde `experiments/m01-vault` con las dependencias de su lockfile.

| Comando | Resultado | Alcance |
|---|---|---|
| `just build` | PASS, exit 0. Aiken generó el blueprint, el bundle incorporó cuatro entradas y TypeScript compiló el componente off-chain. | Scaffold. |
| `npm --prefix off-chain run typecheck` | PASS, exit 0, `tsc --noEmit`. | Scaffold. |
| `aiken fmt` y `aiken check` en `experiments/m01-vault` | PASS, exit 0. `Summary 11 checks, 0 errors, 0 warnings`. 11/11 pasaron. | Aritmética de slippage, racional/decimales, conteo y capital, rollover, autorización por clave y round trip aislado de estado. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | PASS, exit 0, `✓ All tests passed`. Aiken 7/7. Fase Vitest sin devnet: 9 pasadas, 1 omitida. Yaci smoke PASS y Vitest con devnet: 10/10, cero omitidas. | El caso E2E de Gift Card/Settings tardó 374.277 s. Las nueve pruebas unitarias se repiten en la segunda fase. |
| Pruebas de transacciones de vault propio | PENDIENTES, 0 ejecutadas. | Mint/burn, identidad en ledger, autorización end-to-end, oráculo real, cancelación, settlement, ExUnits. |
| Preprod | NO EJECUTADO. | 0 pruebas, 0 despliegues. |

**GO condicionado para comenzar M02 como implementación aislada en devnet.** Empezar por autenticación y continuidad del vault y un adaptador de prueba compatible. **Preprod permanece NO-GO.** Antes de cruzar la compuerta se requieren feed autenticado, evidencia del ABI y retorno del adaptador, pruebas adversariales del vault como transacciones Plutus, medición de coste y una revisión independiente. La evidencia de Gift Card/Settings sólo cubre regresión del scaffold.

[Arquitectura](ARCHITECTURE.md) · [Especificación](M01_VAULT_SPEC.md) · [Amenazas y casos propuestos](THREAT_MODEL.md) · [Roadmap](ROADMAP.md)
