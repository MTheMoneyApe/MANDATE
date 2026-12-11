# M07-A · Gate de despliegue en Cardano Preprod

Base del PR #16: `4e669434b77827030aa6ebae2b5493f409901060`. Este cambio reutiliza el [gate M06-C](M06_PREPROD_DEPLOYMENT_GATE.md), conserva el ABI v3 y amplía la preparación unsigned a cinco cuerpos independientes.

## Evidencia y decisión

| Capacidad | Veredicto | Evidencia |
| --- | --- | --- |
| Reconstrucción y ABI v3 | GO offline | `just build` salió 0. SHA-256 del blueprint: `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. `just test-on-chain` salió 0 con 134 checks. `npm --prefix off-chain run typecheck` salió 0. |
| Derivación y serialización | GO offline | `cardano-cli` verificó los hashes de Vault, Oracle y Escrow contra el registry de fixture. Leyó los datums CBOR de Oracle y Vault y aceptó ambos cuerpos unsigned de fixture. |
| Infraestructura, tip, parámetros y financiación | NO-GO | Falta una consulta desde un nodo autorizado con IPC Preprod. M06-C registró literalmente `curl: (56) CONNECT tunnel failed, response 403` y `HTTP=000 CONNECT=403`. M07-A reutiliza esa evidencia sin repetir probes. |
| Min-ADA, fees, ExUnits y tamaño real Preprod | NO-GO | Los valores de fixture corresponden a parámetros Yaci. La evaluación, el balance y el margen Preprod requieren UTxOs vigentes y el nodo sincronizado. |
| Publicación de referencias y mints | NO-GO | Falta generar y revisar el registro candidato con evidencia viva. Hace falta autorización independiente para firmar y enviar. |
| Escrow y DEX | NO-GO para demo Preprod | Se prepara la referencia del escrow **SIMULATED DEX**. Su publicación no abre una orden ni ejecuta un swap. Minswap queda NO-GO. |
| Mainnet | BLOQUEADA | El procedimiento fija magic 1 y direcciones testnet. |

No se firmaron ni enviaron transacciones. No se asignaron identificadores de despliegue a partir de fixtures.

## Preflight autorizado

Usar WSL2 con un nodo Cardano Preprod sincronizado y su socket IPC, o un shell Railway autorizado que tenga acceso al IPC del nodo. Un endpoint HTTP de indexación puede aportar lecturas, pero los pasos de balance y evaluación de esta receta requieren el socket. Instalar Bash, Git, Aiken, just, Node/npm, jq y `cardano-cli` 11 con `debug transaction view`. El procedimiento no necesita credenciales de firma.

Preparar el archivo de variables públicas de M06-C fuera del repo. Añadir `PREPROD_ESCROW_REF_FUNDING`, `PREPROD_VAULT_COLLATERAL` y `PREPROD_ORACLE_COLLATERAL`. Los siete out-refs deben ser distintos. Reservar tres UTxOs ADA puros de la wallet que financia las referencias. Reservar seed y colateral ADA puros para cada una de las wallets separadas del dueño y publicador. La seed debe cubrir el importe de salida y la comisión. El colateral debe cubrir al menos el porcentaje vigente sobre la comisión, redondeado hacia arriba. Financiar con tADA del faucet autorizado y mantener el payout y la custodia de referencias acordados.

Crear `$HOME/.config/mandate/preprod-reviewed.json` con los datos públicos revisados. Todos los números van como cadenas decimales enteras.

| Campo | Contenido |
| --- | --- |
| `oracleLovelace`, `vaultLovelace` | Importe de salida del feed y capital inicial del vault, ambos en lovelace. |
| `feed.offer` | Objeto con `policy` y `name` vacíos para ADA. |
| `feed.ask` | Objeto con `policy` y `name` del token de demo en hexadecimal. |
| `feed.offerDecimals`, `feed.askDecimals` | `"6"` para ADA y decimales aprobados del token. |
| `feed.numerator`, `feed.denominator` | Racional positivo con orientación ask por offer en unidades nominales. |
| `policy` | Claves `maxOracleAgeMs`, `maxValidityMs`, `maxOrderLifetimeMs`, `maxSlippageBps`, `maxTradesPerDay`, `maxTradeLovelace`, `maxDailyLovelace`, `maxOrderDepositLovelace`, `minVaultLovelace`, `maxTradeBps` y `cooldownMs`. Usar límites del ensayo revisado. La ventana inicial es de 60 slots y el fee de batcher se fija en cero. |

Exportar `PREPROD_ORACLE_OBSERVED_AT_UTC` con la hora UTC de una observación revisada del precio, en formato `YYYY-MM-DDTHH:MM:SSZ`. Registrar la fuente por separado y contrastarla antes de usarla. El NFT y la clave autorizada prueban la procedencia on-chain del feed. El publicador único sigue siendo una parte de confianza para la exactitud del precio. Ante pérdida o discrepancia, detener el feed y la delegación, revocar al agente y mantener vigilancia de órdenes pendientes hasta recuperación por el dueño.

```bash
git fetch origin feat/m07a-preprod-deployment
git switch --detach origin/feat/m07a-preprod-deployment
source "$HOME/.config/mandate/preprod-public.env"
cardano-cli conway query tip --testnet-magic 1
cardano-cli conway query protocol-parameters --testnet-magic 1
cardano-cli conway query utxo --testnet-magic 1 --address "$PREPROD_OWNER_ADDRESS"
cardano-cli conway query utxo --testnet-magic 1 --address "$PREPROD_PUBLISHER_ADDRESS"
cardano-cli conway query utxo --testnet-magic 1 --address "$PREPROD_REF_CHANGE_ADDRESS"
evidence="$HOME/mandate-preprod-$(date -u +%Y%m%dT%H%M%SZ)"
scripts/m07-preprod-preflight.sh "$evidence" \
  "$HOME/.config/mandate/preprod-reviewed.json" "$PREPROD_ORACLE_OBSERVED_AT_UTC"
(cd "$evidence" && sha256sum -c evidence.sha256)
```

El preflight recopila tip, parámetros y UTxOs vivos. Deriva hashes, direcciones y políticas a partir del blueprint, las seeds y los parámetros aprobados. Genera tres publicaciones de scripts de referencia y dos mints iniciales con datum inline. Usa los scripts adjuntos en los mints para mantenerlos independientes de las publicaciones sin confirmar. Guarda min-ADA, tamaño, fees, ExUnits y las vistas de los cuerpos. El margen de tamaño reserva 128 bytes para un testigo y su framing. La vigencia puede caducar durante la revisión. Para preparar cuerpos utilizables, repetir con una observación fresca y revalidar los UTxOs.

Revisar `candidate-registry.json` y los cinco cuerpos contra el manifiesto. Los IDs candidatos identifican cuerpos unsigned. Registrar los out-refs de referencia como confirmados solo tras verificar su inclusión con el nodo en una fase autorizada. Mantener el vault inicial Idle, sin agente. La demo posterior exige revisar el adaptador y su marcador, fijar receiver y canceller, y ensayar cancelación y reconciliación de fondos.
