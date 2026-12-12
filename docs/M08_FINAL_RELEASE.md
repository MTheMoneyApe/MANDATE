# M08 · Final release candidate

Candidato para la entrega del hackathon del 13 de diciembre de 2026 a las 18:00 UTC. El destino del PR es `integration/mandate-release-candidate`.

## Historial y artefactos

| Fuente | SHA verificado |
| --- | --- |
| RC base, PR #16 | `4e669434b77827030aa6ebae2b5493f409901060` |
| Preflight Preprod, PR #18 | `d003daf9e232e85fe012bb86778f25a19faeb382` |
| Wallet y tour, PR #19 | `5f70db4cb9bb305f1bd57dee2d6fc2187520a7be` |
| Datos y dependencias, PR #20 | `c57ee41c2c3d3ad79a55b62a028980e6b83a25c6` |
| Integración M08 | `0484e14cf064e7e4fd09ade6e3e545ad4ada0ef1` |

Los cuatro SHA son padres del commit de integración. El merge no tuvo conflictos. `git diff --exit-code 4e669434 HEAD -- on-chain` salió 0. El blueprint CIP-57 contiene 13 entradas y su SHA-256 es `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. Se conserva Vault ABI v3.

## Regresiones y reproducibilidad

Entorno Codex Cloud. Node 24.22.3, npm 11.19.1, Aiken v1.1.24+bacbeb3, just 1.55.1, Yaci DevKit 0.12.0, Python 3.12.14, Vitest 5.1.2 y Docker 29.9.2.

| Comando | Resultado |
| --- | --- |
| `npm --prefix off-chain ci` y `npm --prefix apps/web ci` | Salida 0 para ambos lockfiles. |
| `just build` y `just test-on-chain` | Salida 0. Aiken 134/134. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `npm --prefix apps/web run build`, `run lint`, `run typecheck`, `test` | Salida 0. 63/63 en 11 archivos. |
| `python -m pip check`, `python -m pytest -q`, `python -m compileall -q services/quant-engine/quant_engine services/quant-engine/tests` | Salida 0. 13/13 pytest desde el directorio del servicio. |
| `npm --prefix off-chain audit --json` y `npm --prefix apps/web audit --json` | Salida 0 y 0 alertas en ambos árboles. |
| `bash -n` por archivo en `scripts/{m07-preprod-preflight,build-preprod-reference,preprod-deployment-gate}.sh` | Salida 0. TypeScript también comprobó los dos scripts de derivación y serialización con `tsc --noEmit`. |
| `gitleaks git --log-opts='--all' --redact=100 --no-banner .` | Salida 1. Dos detecciones históricas ya documentadas de hashes públicos de agente en fixtures. El escaneo del árbol del índice con `gitleaks dir --redact=100 --no-banner` salió 1 por los mismos dos hashes. El diff completo desde la base pasó `gitleaks stdin --redact=100 --no-banner` con salida 0. |

El árbol off-chain instalado contiene Connect Node 1.4.0 con Undici 6.29.2. Una prueba HTTP/1.1 en loopback con `createNodeHttpClient` y `Headers` de Undici verificó transmisión de headers y lectura de la respuesta HTTP 200. [Procedencia de advisories y alcance del override](M07_DATA_SECURITY.md)

**Total del gate: 233 comprobaciones aprobadas.** Aiken 134, MeshJS 23, frontend 63 y Python 13. El smoke E2E y las comprobaciones de build, lint, typecheck, auditoría y Docker quedan fuera del total.

## Evidencia del ciclo Yaci

Comando `CARDANO_INIT_REQUIRE_DEVNET=1 MANDATE_E2E_FRONTEND_URL=http://127.0.0.1:3107 just test-integration`, con `fileParallelism: false` y reporter detallado. Next.js se inició con `MANDATE_ENABLE_YACI_PREPARE=1` en loopback. El launcher nativo de Yaci usó su configuración instalada y el workspace del devnet en `/tmp`. El comando salió 0 con 23/23 pruebas MeshJS en seis archivos y duración de 593.12s. El smoke verificó el bloque `0794b07c04707cf0d2c7978faebd52d6e9c3739e02955cfa5a82948278f5c739`, altura 39.

La suite registró rechazo de revocación no autorizada y de preparación Preprod. Las operaciones siguientes se prepararon por HTTP en Next.js y se enviaron desde el harness a Yaci tras firmar con wallets locales aisladas. Los datos corresponden a **SIMULATED DEX**.

| Acción | Hash Yaci | Bytes firmados | Fee lovelace | Memoria | Pasos |
| --- | --- | ---: | ---: | ---: | ---: |
| CreateVault | `d887a5ff646e6512abfc4b0a159a0b1207772aa585b2fb1a50fe9ce9195d1bcc` | 15504 | 892498 | 647359 | 243937730 |
| UpdatePolicy | `30d4db693d9200d6eb181872934247db1ccae501f0483496d08f29fca35aec8f` | 1033 | 488344 | 811715 | 322667919 |
| Deposit | `874692e3de911410db71be1c5c5f9c20cb04055dc955a1feb9c587d1d9464063` | 998 | 475628 | 690316 | 264822241 |
| RegisterAgent | `f0c20ed6723be0d87be6edb9a94c38cdbc6ed387b140e87b0208bcc4c09e825d` | 1085 | 495340 | 867097 | 343641209 |
| SubmitRebalance | `b3188a853bf900a1c66cad489ea1144d298e3a9517594c4c5a522ab9a63e4d00` | 4368 | 756911 | 2226789 | 879912277 |
| SettleRebalance | `7ccbbefa4e6ab5d6985b8675afec80970b8b0df7f9fae58a1016af5f28d2d858` | 3911 | 677040 | 1504476 | 629078318 |
| SubmitRebalance | `d52bf4561a1054bfd32dd1336602747c10c07509f919dbe781229dfb60cbd622` | 4415 | 763528 | 2284009 | 897216334 |
| RevokeAgent | `88e00ed125b76c90698cb46804a69e7610619b14f398f0c714c26e4d2428e240` | 1156 | 479060 | 644204 | 252902978 |
| CancelRebalance | `9daaa4527b6acac06a402236fd67a95013c4038937f0db633f3ac6c5a64a7f51` | 3752 | 650577 | 1282222 | 536938108 |
| EmergencyWithdraw | `bd71896d5ed026eb00ae599471451e13cabb12e845890266f11c5e253fdf0805` | 1159 | 490832 | 786099 | 300786499 |
| CloseVault | `558949086a500091a766fe9d94198bf11bdf2984efb92aa0fbd531da6881ebaa` | 706 | 487051 | 970234 | 377439651 |

La primera orden debitó 4 000 000 lovelace de un vault con 50 000 000, preservó el Thread NFT y acreditó 4 114 682 unidades atómicas del token de prueba. Los fees y ExUnits son mediciones de Yaci.

## Despliegue verificado localmente

**Railway.** `services/quant-engine/railway.toml` selecciona `Dockerfile.railway` y `/health`. La imagen arranca como usuario `quant` y respeta `PORT`. El comando `docker build -f services/quant-engine/Dockerfile.railway -t mandate-m08-quant:local services/quant-engine` salió 1 a causa de `CERTIFICATE_VERIFY_FAILED` contra PyPI en el proxy Cloud. Se repitió con una copia temporal que pasa la CA del entorno a pip mediante un secreto de BuildKit y mantiene la verificación TLS. La copia solo adapta la confianza TLS del paso de instalación. El build salió 0. Imagen local `sha256:3887c3f6d8b58a8b87cfdf35e8ddccbc9dce72a705bdda678617c0e77b407194`.

Para reproducir el build usando la CA del entorno Cloud, crear un Dockerfile temporal fuera del checkout:

```bash
quant_image=mandate-m08-quant:local
quant_dockerfile=$(mktemp)
{
  printf '# syntax=docker/dockerfile:1\n'
  sed 's@^RUN pip install@RUN --mount=type=secret,id=cloud_ca,required=true PIP_CERT=/run/secrets/cloud_ca pip install@' \
    services/quant-engine/Dockerfile.railway
} > "$quant_dockerfile"
docker build --secret id=cloud_ca,src=/etc/ssl/certs/ca-certificates.crt \
  -f "$quant_dockerfile" -t "$quant_image" services/quant-engine
docker run --rm -e PORT=8000 -p 127.0.0.1:3108:8000 "$quant_image"
# En otra terminal
curl -fsS http://127.0.0.1:3108/health
```

Se inició la imagen en `127.0.0.1:3108`. `GET /health` devolvió HTTP 200, `vaultAbiVersion: 3` y `advisoryOnly: true`. `POST /v1/proposals` devolvió HTTP 200, `HOLD`, `UNAUTHENTICATED_DATA` e `intent: null` sin snapshot. Para un publicador verificado, montar un volumen persistente con permiso de escritura para el usuario del servicio y apuntar `MANDATE_QUANT_SNAPSHOT_STATE_DB` al archivo SQLite en ese volumen. El snapshot y la clave HMAC se configuran solo en el backend. No se verificó un volumen en una cuenta Railway. `POST /v1/backtest` devolvió `SYNTHETIC FIXTURE · ADA/USDM · NOT MARKET DATA` y `advisoryOnly: true`.

Una segunda prueba HTTP cargó un fixture HMAC V2 mediante un montaje de solo lectura y usó un volumen SQLite escribible por `quant`. La secuencia 9 devolvió `PROPOSE` con `advisoryOnly: true`. Después de recrear el contenedor con el mismo volumen, un snapshot correctamente autenticado con la secuencia 8 devolvió `HOLD` con `UNAUTHENTICATED_DATA`. El fixture y su clave temporal se usaron solo para la prueba local. La observación de mercado sigue sin verificar.

**Vercel.** El repo no contiene `vercel.json` ni un vínculo de proyecto versionado. La verificación local instaló ambos lockfiles, construyó la biblioteca MeshJS y el blueprint, y ejecutó el build de Next.js. Un despliegue futuro debe dar al build acceso a ambos directorios y al blueprint. Conservar `MANDATE_ENABLE_YACI_PREPARE=0` en entornos compartidos y configurar la URL y credencial Quant solo en el servidor. El Preview reseñado en M07-B devolvió `HTTP=000 CONNECT=403` desde Cloud en M08. M07-B documentó una redirección SSO desde su entorno. No se validaron el panel, variables remotas o acceso público. [Evidencia histórica del preview](M07_WALLET_DEMO.md)

`GET /api/quant/health` devolvió `UNAVAILABLE` sin URL de backend. Tras conectar el frontend al contenedor devolvió `status: LIVE`. La misma conexión devolvió `payload.decision: HOLD` e `intent: null` al pedir una propuesta. Los tests del tour y el panel cubren las etiquetas DEMO, YACI, PREPROD y UNAVAILABLE, así como la separación entre disponibilidad del backend y datos autenticados. Las claves de proveedor y HTTP se leen en handlers de servidor. La interfaz CIP-30 conserva los bloqueos de firma y envío.

## Matriz de decisión

| Capacidad | Veredicto | Alcance |
| --- | --- | --- |
| E2E nativo Yaci | GO | 23/23 MeshJS y 11 transacciones de vault desde Next.js en la demo SIMULATED DEX. |
| Demo guiada | GO local | Ocho pasos con fixtures etiquetados. QA con extensión CIP-30 real aún pendiente. |
| Quant Engine | GO local | Advisory-only. Sin fuente autorizada conserva HOLD. |
| Datos vivos | NO-GO | Falta validar el publicador, sus observaciones y persistencia en hosting. |
| Railway y Vercel | GO para artefactos locales | La configuración efectiva y el acceso remoto siguen pendientes de verificación. |
| DEX externo | NO-GO | Minswap sigue pendiente. El adaptador de la demo es SIMULATED DEX. |
| Preprod | NO-GO para despliegue | Preflight unsigned disponible. Hace falta nodo sincronizado autorizado, financiación y aprobación. |
| Mainnet | BLOQUEADA | Firma y envío deshabilitados. |

No hubo merges a main, despliegues ni transacciones Preprod/Mainnet. La entrega aquí es el candidato de código y su evidencia para el formulario. [Protocolo de preflight Preprod](M07_PREPROD.md)
