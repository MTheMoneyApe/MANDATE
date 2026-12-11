# M06-C · Infraestructura y gate de despliegue Preprod

**Veredicto: NO-GO para el despliegue.** El proxy de Codex Cloud bloqueó las rutas probadas antes de TLS. No se verificaron tip, parámetros, saldo, UTxOs ni capacidad de evaluación en Preprod. No se firmó ni envió ninguna transacción. Mainnet queda fuera de alcance.

## Base y artefactos

El PR #13 estaba abierto, apilado sobre `audit/m06a-security-release-candidate` y fijado en `4c89c3cef3821219258d66b452f14c2c05fb300b`. El remoto y el checkout limpio coincidían. Se revisaron `AGENTS.md`, el [checklist M06-B](M06_PREPROD_READINESS.md), los builders y la serialización ABI v3. M06-C conserva los validadores y el ABI. El baseline M06-B pasó 134 checks Aiken y 23 escenarios Vitest en Yaci serial.

Se verificó el SHA-256 del blueprint `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. Los hashes de ambos envelopes derivados en el fixture offline coinciden con `cardano-cli conway transaction policyid` y con el registry del fixture.

| Envelope del fixture | Hash parametrizado comprobado |
| --- | --- |
| Vault | `d8051f3efe41c3666d6245a7f236b0628b0676417531bbab102387c4` |
| Oracle | `cc06aeffeadb84a6b9ae47ef1bb3599414460352d00e434234304ba6` |

Los hashes y direcciones finales dependen de las seeds reservadas y de la clave del publicador. Los datos del fixture sirven para verificar serialización y derivación offline. El prefijo `addr_test1` existe en varias redes de prueba. Verificar los out-refs con el nodo de magic 1.

Se inspeccionó el cuerpo unsigned de referencia Vault de M06-B con `cardano-cli debug transaction view --tx-body-file` y `cardano-cli conway transaction txid --tx-body-file`. La prueba local usó Yaci magic 42, un único input de pago, un output de referencia, 63 352 690 lovelace en ese output, 809 397 lovelace de fee y cero redeemers. Su CBOR unsigned mide 14 658 bytes y su ID es `6ece227218c69df2deb6fa8e89b5ff2414ba7c4595224894c99abc2331e0430f`. El máximo Yaci era 16 384 bytes y 16 500 000 unidades de memoria y 10 000 000 000 pasos. Esos valores no determinan el coste ni el margen Preprod.

La reconstrucción M06-C con `just build` terminó con salida 0 y produjo un blueprint idéntico byte a byte al de M06-B. El wrapper pasó `bash -n`, rechazó la falta de socket con salida 1 antes de crear evidencia y completó una prueba de integración offline con datos de entrada simulados y análisis de cuerpos reales mediante CLI. Esa prueba comprueba el procedimiento, no la infraestructura Preprod.

## Evidencia literal de red

Ejecutado en Codex Cloud el 11 de diciembre de 2026 a las 10:08 UTC, con el proxy y la CA configurados por el entorno. Los probes no llevaron credenciales.

```text
https://cardano-preprod.blockfrost.io/api/v0/health
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403
curl_exit=56

https://preprod.koios.rest/api/v1/tip
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403
curl_exit=56

https://demeter.run/
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403
curl_exit=56

https://cardano-preprod.blockfrost-m1.demeter.run/api/v0/health
curl: (56) CONNECT tunnel failed, response 403
HTTP=000 CONNECT=403
curl_exit=56
```

Cloud Runtime reportó una política en estado `enforced`, sin dominios personalizados y sin coincidencias de Blockfrost, Koios o Demeter en los hosts efectivos. El 403 es del túnel del proxy. El origin no recibió HTTP ni pudo validar una clave. La URL de Demeter sondeada carece del identificador de proyecto. No se pudo comprobar un endpoint Demeter vinculado a una cuenta. `CARDANO_NODE_SOCKET_PATH`, `BLOCKFROST_PREPROD_PROJECT_ID`, `DEMETER_API_KEY` y `KOIOS_API_TOKEN` estaban ausentes. No se modificaron reglas de proxy, DNS ni rutas.

## Credenciales, red y financiación

| Ruta o rol | Requisito |
| --- | --- |
| Nodo local o administrado | Nodo Cardano Preprod sincronizado, magic **1**, y socket IPC indicado por `CARDANO_NODE_SOCKET_PATH`. Usar el socket del operador autorizado o su mecanismo formal de acceso. El socket por sí solo no requiere una clave de wallet. |
| Blockfrost | Proyecto de **Preprod**, con ID privado en `BLOCKFROST_PREPROD_PROJECT_ID`, enviado como header `project_id` a `https://cardano-preprod.blockfrost.io/api/v0`. La ruta del repo recopila evidencia de solo lectura y no sustituye al socket del builder CLI. |
| Demeter | Proyecto y servicio **Blockfrost-compatible de Cardano Preprod**, habilitados en la cuenta. El código Mesh del repo usa `DEMETER_API_KEY` como prefijo del hostname `<project-key>.cardano-preprod.blockfrost-m1.demeter.run/api/v0`. Usar el endpoint exacto del proyecto aprobado. Evitar imprimir el hostname autenticado, que puede contener la credencial. Para el cliente normal, fijar `CARDANO_NETWORK=preprod` y dejar `INDEXER_URL` vacío antes de seleccionar Demeter. |
| Koios | `https://preprod.koios.rest/api/v1`. El probe público usa `/tip`. Si el plan del operador exige token, enviarlo como `Authorization: Bearer …` desde el entorno autorizado. La receta CLI no depende de Koios. |
| Dueño y payout | Wallet exclusiva de prueba. Registrar hash de pago, dirección de la seed del vault, payout inmutable y UTxOs para capital y recuperación. Guardar la clave privada fuera del repo. |
| Publicador | Wallet de prueba distinta, con hash de pago y seed Oracle propios. Reservar tADA para el output del feed, fees de publicación/actualización y colateral para mint/gasto. |
| Agente, custodia y contraparte | Agente temporal distinto del dueño y publicador. Dirección de custodia separada para las referencias. La contraparte del simulador conserva sus propias reservas. No provisionar al agente para la publicación inicial. |
| Funding y colateral | Usar tADA de faucet autorizado de Preprod. Reservar dos UTxOs ADA puros y diferentes para publicar las referencias, separados de ambas seeds. Cada uno debe cubrir min-ADA, fee y el cambio exigido por el ledger. Reservar por separado tADA para el mint del feed y del vault, capital de demostración y recuperación. Calcular el colateral de transacciones Plutus con `ceil(fee × collateralPercentage / 100)` y aplicar el límite vivo de inputs de colateral. |

Las referencias se publican con gastos de clave, con ExUnits cero y sin colateral Plutus. El mínimo de la salida con datum y NFT del feed o vault se calcula sobre esa salida final. No usar la min-ADA de la referencia Vault de Yaci como importe autorizado. Registrar por operación la altura de consulta, UTxO vivo, min-ADA calculada, fee estimado, tamaño unsigned, tamaño firmado previsto, ExUnits evaluadas y margen frente a parámetros actuales. No hay un monto Preprod aprobado en este checkpoint.

## Ejecución reproducible desde WSL2 o un host autorizado

Usar un checkout limpio de este PR, con Bash, Node, npm, Aiken, just, jq y `cardano-cli` 11 que soporte `debug transaction view`. Configurar el socket de un nodo Preprod sincronizado. Preparar un archivo local **de datos públicos** en `~/.config/mandate/preprod-public.env` con las variables exportadas de la tabla. El archivo puede vivir fuera del checkout. No necesita mnemónicos ni claves de firma.

| Variables exportadas | Valor esperado |
| --- | --- |
| `CARDANO_NODE_SOCKET_PATH` | Socket IPC del nodo Preprod sincronizado. |
| `PREPROD_VAULT_SEED`, `PREPROD_ORACLE_SEED` | Out-refs vivos de las seeds reservadas, con forma `txHash#index`. |
| `PREPROD_OWNER_KEY_HASH`, `PREPROD_ORACLE_KEY_HASH` | Hashes públicos de pago de 28 bytes, derivados de las claves de verificación. |
| `PREPROD_OWNER_ADDRESS`, `PREPROD_PUBLISHER_ADDRESS` | Direcciones de pago que realmente contienen las seeds. |
| `PREPROD_PAYOUT_ADDRESS`, `PREPROD_REFERENCE_CUSTODIAN` | Payout fijo y dirección que retendrá las referencias. |
| `PREPROD_VAULT_REF_FUNDING`, `PREPROD_ORACLE_REF_FUNDING`, `PREPROD_REF_CHANGE_ADDRESS` | Dos out-refs ADA puros distintos, pertenecientes a la dirección común de financiación y cambio. |

```bash
git fetch origin integration/mandate-release-candidate
git switch --detach origin/integration/mandate-release-candidate
source "$HOME/.config/mandate/preprod-public.env"
scripts/preprod-deployment-gate.sh "$HOME/mandate-preprod-$(date -u +%Y%m%dT%H%M%SZ)"
```

El wrapper de solo lectura y construcción unsigned verifica sincronización, seeds vivas y sus credenciales, recopila inventario público y parámetros, y prepara dos cuerpos independientes de referencia mediante `build-preprod-reference.sh`. Registra SHA del blueprint, direcciones y políticas derivadas, envelopes verificados, salida, fee, tamaño unsigned, límite vigente, ExUnits cero para estas publicaciones e IDs de los cuerpos. El tamaño unsigned no equivale al tamaño firmado y se deja esa comprobación pendiente de revisión.

Para añadir Blockfrost al preflight, exportar su ID localmente sin incrustarlo en el comando ni en el archivo público. Si solo se dispone de Blockfrost, ejecutar `scripts/prepare-preprod.sh` con las mismas seeds, hashes y payout para recolectar tip, parámetros, UTxOs y min-ADA de las referencias. El paso de construcción CLI requiere un socket Preprod. Las referencias generadas permanecen sin out-ref confirmado en el registry hasta su publicación por un operador autorizado.

## Confianza y decisión

Una demo aceptable se limita a tADA y wallets desechables, con publicador separado del agente, fuentes contrastadas, vigencia completa dentro de la frescura y límites bajos aprobados antes de operar. El NFT autentica la procedencia del dato, pero un publicador autorizado puede autenticar un precio incorrecto. Ante divergencia o pérdida de credencial, detener publicaciones y agente, revocar al agente y mantener vigilancia de la orden pendiente. Tras vencimiento, recuperar con firma del dueño. Cambiar al feed rotado desde Idle y comprobar su nueva identidad antes de registrar otro agente.

Fijar el hash exacto del adaptador, su política de marcador, receiver, canceller, mínimo y plazo. El adaptador de prueba y el SIMULATED DEX son componentes controlados. La revocación no devuelve por sí sola el capital de una orden publicada. La demo exige un ensayo de cancelación y reconciliación de fondos. Minswap queda fuera de alcance.

Queda pendiente conseguir el acceso autorizado, correr la receta, revisar los cuerpos de referencia, provisionar fondos y aprobar el perfil de demo. Los mints del feed y Vault se preparan después con sus seeds verificadas y, si se elige el camino optimizado, con out-refs de referencia confirmadas. Falta su evaluación de coste y tamaño en red viva. No se solicita autorización de firma o envío mientras esos requisitos sigan abiertos.
