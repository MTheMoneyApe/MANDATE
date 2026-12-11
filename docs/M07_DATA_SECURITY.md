# M07-C/D · Procedencia de datos y seguridad de dependencias

Base del PR #16: `4e669434b77827030aa6ebae2b5493f409901060`. El blueprint reconstruido tiene SHA-256 `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. El Vault sigue en ABI v3 y la API advisory sigue en `m04-v1`.

## Dependencias off-chain

El baseline carecía de lockfile off-chain. `npm audit --json` devolvió `ENOLOCK`. Tras generar un lock con el manifiesto sin cambios, npm reportó **13 paquetes afectados** (2 críticos, 3 altos y 8 moderados). Cuenta dependientes por propagación además de paquetes con avisos directos. El lock añadido fija el árbol revisado. `just` instala con `npm ci`.

| Paquete afectado en la resolución base | Severidad npm | Alcance |
| --- | --- | --- |
| `vitest@2.1.9`, `tinypool@1.1.1` | Crítica | Runner de pruebas y sus workers. Los avisos de Vitest incluyen la UI y los mocks. El uso habitual del repo ejecuta la CLI sin exponer la UI. |
| `vite@5.4.21` | Alta | Servidor de desarrollo y transformación de pruebas off-chain. Parte de los avisos requiere Windows o middleware de desarrollo. |
| `undici@5.29.0`, `@fastify/busboy@2.1.1` | Alta | Árbol runtime de UTxORPC. Los avisos cubren HTTP/TLS, WebSockets y procesamiento multipart. En Connect Node 1.4.0, Undici suministra el polyfill de Headers para Node anterior a 18. El repo apunta a Node 22 o superior y sus operaciones verificadas usan el adaptador Yaci o el proveedor configurado existente. |
| `@vitest/mocker@2.1.9`, `vite-node@2.1.9`, `esbuild@0.21.5` | Moderada | Mocks, runner y transformador de desarrollo. La instalación ya incluía un segundo esbuild actualizado para tsx. |
| `@connectrpc/connect-node@1.4.0`, `@utxorpc/sdk@0.6.8`, `@meshsdk/provider@1.9.2`, `@meshsdk/core@2.0.1`, `@contracts-library/meshjs@0.2.0` | Moderada | Propagación del árbol runtime. No se hallaron llamadas directas al proveedor UTxORPC en el código off-chain o frontend. |

Se actualizaron Vitest a 5.1.2 y Vite a 8.4.2. Para instalar y correr la suite, usar Node 22.12+ de la rama 22 o Node 24 LTS. Se verificó con Node 24.22.3 y npm 11.19.1. El override de `@connectrpc/connect-node` fija Undici 6.29.2, fuera del rango declarado por Connect Node 1.4, y elimina su dependencia vulnerable de Busboy. Se conservaron Mesh y ContractsLibrary. El override se debe reevaluar cuando el proveedor publique un árbol compatible. La prueba de compatibilidad de Connect Node con los Headers de Undici 6 devolvió HTTP 200 en loopback. Las auditorías npm off-chain y frontend devolvieron salida 0 y cero alertas. No se usó `npm audit fix --force`.

### Avisos directos del informe base

- `@fastify/busboy` · [GHSA-x8mw-p69m-v3mx](https://github.com/advisories/GHSA-x8mw-p69m-v3mx), [GHSA-gxm5-99cw-xjw9](https://github.com/advisories/GHSA-gxm5-99cw-xjw9)

- `@vitest/mocker` · [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9), [GHSA-qxg6-89mg-rqv8](https://github.com/advisories/GHSA-qxg6-89mg-rqv8)

- `esbuild` · [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)

- `tinypool` · [GHSA-5gmw-xhrv-c9v3](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3), [GHSA-85c8-ppgw-ccpr](https://github.com/advisories/GHSA-85c8-ppgw-ccpr)

- `undici` · [GHSA-g9mf-h72j-4rw9](https://github.com/advisories/GHSA-g9mf-h72j-4rw9), [GHSA-2mjp-6q6p-2qxm](https://github.com/advisories/GHSA-2mjp-6q6p-2qxm), [GHSA-vrm6-8vpv-qv8q](https://github.com/advisories/GHSA-vrm6-8vpv-qv8q), [GHSA-v9p9-hfj2-hcw8](https://github.com/advisories/GHSA-v9p9-hfj2-hcw8), [GHSA-4992-7rv2-5pvq](https://github.com/advisories/GHSA-4992-7rv2-5pvq), [GHSA-p88m-4jfj-68fv](https://github.com/advisories/GHSA-p88m-4jfj-68fv), [GHSA-g8m3-5g58-fq7m](https://github.com/advisories/GHSA-g8m3-5g58-fq7m), [GHSA-8xcm-r25x-g524](https://github.com/advisories/GHSA-8xcm-r25x-g524), [GHSA-m8rv-5g2x-5cg5](https://github.com/advisories/GHSA-m8rv-5g2x-5cg5), [GHSA-v3r7-h72x-cjcm](https://github.com/advisories/GHSA-v3r7-h72x-cjcm), [GHSA-35p6-xmwp-9g52](https://github.com/advisories/GHSA-35p6-xmwp-9g52), [GHSA-r53p-7pc4-xj5r](https://github.com/advisories/GHSA-r53p-7pc4-xj5r), [GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx), [GHSA-qrxm-fqhp-jwvm](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm), [GHSA-9fm3-97px-rjf6](https://github.com/advisories/GHSA-9fm3-97px-rjf6), [GHSA-vxpw-j846-p89q](https://github.com/advisories/GHSA-vxpw-j846-p89q)

- `vite` · [GHSA-4w7w-66w2-5vf9](https://github.com/advisories/GHSA-4w7w-66w2-5vf9), [GHSA-v6wh-96g9-6wx3](https://github.com/advisories/GHSA-v6wh-96g9-6wx3), [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv), [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw), [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm), [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw), [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22), [GHSA-fx2h-pf6j-xcff](https://github.com/advisories/GHSA-fx2h-pf6j-xcff)

- `vitest` · [GHSA-5xrq-8626-4rwp](https://github.com/advisories/GHSA-5xrq-8626-4rwp), [GHSA-82fw-gwwq-j7x9](https://github.com/advisories/GHSA-82fw-gwwq-j7x9)

## Adaptador de snapshots atestados

Se endureció el consumidor de archivos locales de M04. El formato sigue siendo MAC hexadecimal en minúsculas, salto de línea y JSON UTF-8. El nuevo mensaje HMAC-SHA256 usa el dominio ASCII `MANDATE_M07_SNAPSHOT_V2` seguido por un byte nulo y los bytes del JSON. El JSON agrega `network`. El formato anterior produce HOLD hasta reatestar con el nuevo dominio. Usar una clave distinta de 32 bytes por entorno, separada de la credencial HTTP. Publicar mediante renombrado atómico de un archivo temporal en el mismo filesystem.

El operador contrasta en un nodo o indexador autorizado los out-refs vigentes, el Thread NFT y su cantidad, el datum ABI v3, los balances, el nonce y la versión de política. También verifica el Oracle NFT, su script y publicador, par, secuencia, observaciones y edad. El HMAC autentica al publicador del archivo. El motor confía en ese publicador para la observación del ledger y del mercado. Esta rama valida el adaptador consumidor existente. La adquisición y verificación viva por el publicador siguen siendo requisitos operativos. Las pruebas usan fixtures etiquetados.

Configurar las variables de `services/quant-engine/.env.example`. Fijar `MANDATE_QUANT_SNAPSHOT_NETWORK` a la red del operador y `MANDATE_QUANT_ORACLE_POLICY` y `MANDATE_QUANT_ORACLE_UPDATER` a las identidades revisadas. `MANDATE_QUANT_SNAPSHOT_STATE_DB` apunta a un archivo SQLite persistente en un directorio escribible exclusivo del servicio. No usar copias independientes de la base entre réplicas. Conservarla durante reinicios y rotaciones de la clave HMAC. Después de una pérdida o restauración de la base, revalidar el estado vivo antes de reactivar el publicador.

El consumidor comprueba el MAC, rechaza claves JSON repetidas, exige el vínculo exacto con la solicitud y coteja frescura, cotización final e historial. Los cursores atómicos rechazan retrocesos de secuencia, fecha, nonce o policy version, y sustituciones de datos de una misma secuencia u out-ref. Una nueva referencia Vault exige un nonce mayor y una observación posterior. Se admite releer un snapshot idéntico durante su vigencia. Se responde HOLD sin intent ante autenticación inválida, datos insuficientes, obsoletos o incoherentes, o si los cursores no se pueden persistir. Los cursores solo conocen observaciones aceptadas y no prueban que un UTxO siga vivo entre la atestación y la decisión. Un rollback requiere esperar a que el estado de cadena vuelva a superar los cursores o recuperar el servicio tras revisión operativa.

El Quant Engine conserva sus propuestas advisory-only. La revisión de datos vivos y la habilitación pública siguen en NO-GO.

## Regresiones

| Comando | Resultado |
| --- | --- |
| `just build-on-chain` y `just test-on-chain` (recetas de `just test`) | Aiken 134/134. Blueprint idéntico al de la base verificada. |
| `npm --prefix off-chain ci`, `run build` y `run typecheck` | Salida 0. |
| `python -m pip check`, `python -m pytest -q` y `python -m compileall -q quant_engine tests` | Salida 0. Python 13/13. Uvicorn local devolvió HTTP 200 y `HOLD / UNAUTHENTICATED_DATA` sin snapshot. |
| `npm --prefix apps/web run lint`, `run typecheck`, `run build` y `test` | Salida 0. Frontend 58/58. |
| `npm audit --json` en off-chain y frontend, y `npm audit --omit=dev --json` en off-chain | Salida 0 y 0 alertas en cada caso. |
| `gitleaks git --log-opts='--all' --redact=100 --no-banner .` y `gitleaks dir --redact=100 --no-banner <árbol-del-índice>` | Salida 1 en ambos por dos detecciones preexistentes en `apps/web/src/lib/adapters/mock-data.ts`. Son hashes públicos usados como `AgentKey.key` de fixtures. Se revisó su contexto sin imprimir los valores. El escaneo del diff con `gitleaks stdin --redact=100 --no-banner` salió 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 MANDATE_E2E_FRONTEND_URL=http://127.0.0.1:3107 just test-integration` | Salida 0. Yaci nativo, 6 archivos y 23/23 pruebas MeshJS en 584,16 s. Next.js sirvió el build local con `MANDATE_ENABLE_YACI_PREPARE=1`; la suite ejercitó su ruta de preparación y confirmó las transacciones en el devnet. |

La prueba nativa usó `fileParallelism: false`, según la receta de [E2E integrado](M06_INTEGRATED_E2E.md). El wrapper npm de Yaci intentó crear un directorio fuera del workspace escribible. La corrida final usó el binario nativo instalado y su configuración existente desde un launcher temporal, con el workspace de Yaci en `/tmp`. La prueba de arranque comprobó el bloque `6a3c3076e720f9d7b4628e26e17dd487294394bf739e2ac6f38c65888ec1bf57` a altura 35. El reporter de Vitest 5 informó conteos y duración, sin imprimir hashes o ExUnits de cada caso exitoso.
