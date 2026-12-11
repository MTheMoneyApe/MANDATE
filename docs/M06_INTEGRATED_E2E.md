# M06 · Release candidate integrado y E2E

## Historial y artefactos

La rama `integration/mandate-release-candidate` conserva como padres de integración el frontend `4ad2f423499a161df1627ac6315f9f351e593835` y los contratos `4c89c3cef3821219258d66b452f14c2c05fb300b` (PR #13). El PR #12 sigue como ancestro del segundo padre. Se incorporaron ambos historiales sin conflictos. El PR de integración apunta a `main`.

`just build` generó las 13 entradas CIP-57. El SHA-256 del blueprint es `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`, idéntico al de M06-B. Los validadores y el ABI v3 conservan su identidad. [Informe M06-B](M06_PREPROD_READINESS.md)

## Preparación y aislamiento

La ruta `/api/transactions/prepare` llama al paquete `mandate-off-chain/yaci-prepare`. El paquete deriva el vault a partir de la seed y el CIP-57. Resuelve los out-refs de Vault, Oracle, escrow y reserva CPMM contra el indexador. Los datos del cliente indican qué acción preparar y qué UTxOs buscar. El cliente no aporta el valor de los UTxOs ni autoriza la transacción con un booleano. Una referencia de Vault debe transportar el script derivado. Mesh balancea y evalúa las transacciones y la ruta muestra el CBOR unsigned, fee, ExUnits, inputs y outputs reales.

La preparación ejecutable requiere `MANDATE_ENABLE_YACI_PREPARE=1`, el indexador en loopback y genesis magic 42. Las vistas de revisión siguen disponibles como resúmenes sin CBOR. Preprod y Mainnet no devuelven un cuerpo signable. La UI local admite parámetros públicos JSON y descarga del cuerpo unsigned. La prueba E2E firma mediante wallets Mesh efímeras en el runner, separadas del proceso de Next.js. El servidor de preparación carece de claves privadas y no envía transacciones.

Las peticiones usan `{uiAction, environment:"yaci-devnet", parameters}`. Los parámetros comunes incluyen `payerAddress`, `seed` y, para gastar, `vaultRef`. Los out-refs llevan `txHash` y `outputIndex`. `vaultReference` y `oracle` llevan `address` y `ref`. Las cantidades atómicas, timestamps de contrato y campos enteros de política se envían como cadenas decimales. Los slots de la ventana son números. El [runner](../off-chain/src/vault/builders.integration.test.ts) contiene los payloads completos de cada acción probada.

El CPMM conserva la etiqueta **SIMULATED DEX**. Su custodia de reservas es la del simulador M03 y la liquidación actualiza una orden real en el escrow de prueba. Minswap, Preprod y Mainnet quedan bloqueados.

## Ejecución reproducible

Con Aiken, just, Node, npm y Yaci disponibles, desde la raíz y en terminales separadas:

```bash
MANDATE_ENABLE_YACI_PREPARE=1 just frontend
```

```bash
# En un checkout de prueba sin una configuración Vitest propia.
printf 'export default { test: { fileParallelism: false } };\n' > off-chain/vitest.config.mts
MANDATE_E2E_FRONTEND_URL=http://127.0.0.1:3000 CARDANO_INIT_REQUIRE_DEVNET=1 just test
```

El runner levanta Yaci y ejecuta la suite serial para evitar colisiones del faucet. La configuración Vitest local se retira al terminar. `just frontend` construye primero el blueprint y el paquete off-chain y luego inicia Next.js en loopback. Las fuentes Geist se sirven desde el paquete npm fijado, con la misma familia tipográfica y sin descargar fuentes durante el build.

En Cloud, `docker pull bloxbean/yaci-cli:0.12.0` descargó el digest `sha256:da19478266ec2ff2c82bf5211ca8a2f5f18692f871d50ebce1c86d9d48e2e38d`. `docker run` devolvió `no space left on device` en la copia VFS de Docker y no creó el contenedor. Se retiró la imagen descargada por esta tarea. La suite usó Yaci DevKit 0.12.0 nativo con el nodo Cardano local. No se verificó la variante en contenedor.

## Resultados

| Comando | Resultado final |
| --- | --- |
| `just build` | Salida 0. Blueprint CIP-57 real. |
| `just test-on-chain` | Salida 0. 134/134 checks Aiken. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Salida 0. 134 Aiken, smoke test Yaci y 23/23 Vitest MeshJS con el nodo. |
| `npm --prefix apps/web run lint` | Salida 0. |
| `npm --prefix apps/web run test` | Salida 0. 53/53 pruebas frontend. |
| `npm --prefix apps/web run typecheck` | Salida 0. |
| `npm --prefix apps/web run build` | Salida 0. Build Next.js de producción. |

El navegador no gestionó las claves. Se comprobó que `GET /app/vaults/new` respondía HTTP 200 y la suite real usó el endpoint HTTP servido por Next.js. El runner comparó el hash, fee y ExUnits del cuerpo decodificado con el resultado del servidor, firmó exactamente ese CBOR con la wallet que correspondía y esperó confirmación antes de usar la continuación siguiente.

La primera pasada llegó hasta una recuperación confirmada. La aserción comparaba también metadatos de activos que agrega el indexador. Se corrigió para comparar exactamente los mapas de unidades y cantidades. La repetición dirigida pasó y se cerró la primera corrida para repetir la suite estricta completa con la corrección.

### Transacciones preparadas por Next.js y confirmadas en Yaci

| Acción | Hash | Bytes firmados | Comisión (lovelace) | ExUnits memoria | ExUnits pasos |
| --- | --- | ---: | ---: | ---: | ---: |
| CreateVault | `d225c29a1591937c893b900e377c8f5d7c8404938890b342e423d00937689616` | 15504 | 892498 | 647359 | 243937730 |
| UpdatePolicy | `e6c059796f693e42d0865893503a7c760e3565008df634b73c39a3a00a69231c` | 1033 | 487933 | 807821 | 320090442 |
| Deposit | `07cced3a8f1d107a183b538ad9ecc7277bde8169c4dedcc0fa0a8f521b15e612` | 998 | 475628 | 690316 | 264822241 |
| RegisterAgent | `5e908cf2bdb4d46f41d5e02ffc38060f63710276f77e99111bcd2ed06bbbd70c` | 1085 | 495340 | 867097 | 343641209 |
| SubmitRebalance | `2db87b3c7411ede0ed287213c27fa6ef1ed389bbd628dc80466a3ddfb45d563b` | 4368 | 756679 | 2224819 | 878269760 |
| SettleRebalance | `a94db64ed4831761c897eae52c43a1c9e10f29bc25cd8b435b3033e9bc0a3ead` | 3911 | 676933 | 1504384 | 627663204 |
| SubmitRebalance | `d737e50f1f465af68c54f6d2bf333460a0ea530a2d910d3eb1ac74b5084926c9` | 4415 | 763760 | 2285979 | 898858851 |
| RevokeAgent | `38ded6d98822e65724d8dd477fbabdf47b2b1e3102cdf3bfb2abb3afda39a34b` | 1156 | 479471 | 648098 | 255480455 |
| CancelRebalance | `e6e03a0dc40cc0384140f3da425f1c2f39aa494fd407a2f224d967a4a450184a` | 3752 | 650577 | 1282222 | 536938108 |
| EmergencyWithdraw | `f13f2d79ca7c52844cdc149d3fbd57ca07b562aca52c8f2a1bf36fecc84ac699` | 1159 | 490832 | 786099 | 300786499 |
| CloseVault | `60ef1dcd4124f0ba83f5af1d61e5c42c55b2442ded3505082f81028a5cebf285` | 706 | 487051 | 970234 | 377439651 |

El nodo Yaci reportó 16 384 bytes máximos, 16 500 000 de memoria, 10 000 000 000 pasos y colateral del 150 %. La mayor transacción del flujo API tuvo 15 504 bytes, con margen de 880 bytes. En este recorrido la creación fue adjunta. Los gastos podían usar el Reference Script publicado en Yaci. Los límites de Yaci no se extrapolan a Preprod.

**Reconciliación.** Primera orden de 4 000 000 lovelace con mínimo de 3 960 000 átomos. La liquidación acreditó 4 114 682 y las reservas quedaron en 24 000 000 lovelace y 20 635 318 átomos. La segunda orden devolvió sus 4 000 000 lovelace al vault tras revocación y vencimiento, sin tocar las reservas. El contador diario conservó 8 000 000 lovelace y dos operaciones. El dueño recuperó 2 000 000 lovelace al payout y el cierre abonó 44 000 000 lovelace más los 4 114 682 átomos. La suite comprobó continuidad del Thread NFT y su ausencia en el payout de cierre.

**Rechazos.** Next.js devolvió 422 sin CBOR para la revocación solicitada por el agente. La misma solicitud dirigida a Preprod no devolvió CBOR. El ledger Yaci rechazó el depósito con nonce inválido y el cambio de política firmado por el agente. Las regresiones Aiken cubren la sustitución de escrow, desviaciones, límites, vencimiento y mínimos.

**Veredictos.** Integración y flujo Next/API → MeshJS → wallet de prueba → Yaci **GO en devnet nativo**. Contenedor Docker **bloqueado por almacenamiento**. Minswap, Preprod y Mainnet **NO-GO**.

## Consolidación final del PR #16

Se partió de `bea89e39d611c1c3bac87aa487510fce86d0b6ff`. M06-C se incorporó desde `b95bc271697d580bf9f22204929a47866225409b` mediante el commit `eaea393b607dd9f7abd35b51c6caa5b4648a83a9`. El script de gate conserva su contenido y la receta apunta a la rama del candidato. El SHA técnico verificado es `3cbf567c920fb8cc6d20de8817534cb2857a2caa`. El commit posterior actualiza este informe. El blueprint conserva SHA-256 `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef` y ABI v3.

Se comparó `integration/m05d-e2e` en `c72dcad56a4f299f6d40f235d7d69e0310798876` con el frontend original. Las cuatro pruebas de `b36c46599034c99c3f31e9620dda249ec42a1d71` explican 53 → 57. Se adaptaron para comprobar una referencia propuesta, el caso opcional sin referencia, el bloqueo de fees y firma en Preprod, y el SHA del blueprint. Se preservó el builder real. Una vista previa carece de CBOR y de comisión fija. La ruta Yaci rechaza la preparación si el hash del archivo CIP-57 difiere del hash embebido al compilar MeshJS. La revisión de una transacción evaluada muestra las referencias resueltas.

`just frontend` anunció Next.js listo en `127.0.0.1:3000` y `GET /app/vaults/new` devolvió **HTTP 200**. La petición dirigida a Mainnet devolvió `UNAVAILABLE`, `unsignedCborHex: null`, `canSign: false` y `canSubmit: false`. `just frontend-build` construyó el bundle de producción y terminó con salida 0.

**M04.** La hoja de ruta tiene el alcance cuantitativo y el frontend contiene rutas y clientes de integración opcional. La búsqueda en ramas remotas e historial de PR no devolvió implementación M04 con pruebas y revisión. El release conserva el servicio opcional desconectado.

**Configuración y registro.** README raíz y web documentan arranque y build por separado, pruebas seriales, bandera Yaci y archivos de configuración. Se comprobaron `.env` y los dos `.env.example` sin credenciales pobladas. Se verificó el propietario público `MTheMoneyApe`. El repo no acredita una nómina formal del equipo. El generador produce un registry provisional `unverified`, con adaptador y transacciones vacíos hasta obtener evidencia autorizada. No se añadieron direcciones Preprod al repo.

**Escaneo.** Gitleaks 8.30.1 revisó historial alcanzable y snapshot de archivos versionados con redacción. Reportó dos coincidencias `generic-api-key` preexistentes en `apps/web/src/lib/adapters/mock-data.ts`. Ambas corresponden a hashes públicos de pago de 28 bytes en fixtures de agentes. No se detectaron credenciales reales tras revisar las coincidencias.

### Validación final

| Comando | Resultado |
| --- | --- |
| `just build` | Salida 0. 13 entradas CIP-57. |
| `just test-on-chain` | Salida 0. 134/134 Aiken. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `npm --prefix apps/web run lint` y `typecheck` | Salida 0. |
| `npm --prefix apps/web run test` | Salida 0. 57/57. |
| `just frontend-build` | Salida 0. |
| `MANDATE_E2E_FRONTEND_URL=http://127.0.0.1:3000 CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Salida 0. 134/134 Aiken y 23/23 MeshJS, con Yaci nativo y suite serial. |

| Acción | Hash Yaci confirmado | Bytes firmados | Comisión (lovelace) | Memoria | Pasos |
| --- | --- | ---: | ---: | ---: | ---: |
| CreateVault | `9cb9b742c8e368bf9e2cefece450f743c174e9ad3c589bb4fe72ddddac29633d` | 15504 | 892498 | 647359 | 243937730 |
| UpdatePolicy | `e721136d464aefb83f3716ce51effe0329faf0539f9a198d7d4b3088d5d837fc` | 1033 | 487933 | 807821 | 320090442 |
| Deposit | `47518a741c465b2aac6a70a009c10684f57588c78e52c597cbaca057ce06f8ab` | 998 | 475628 | 690316 | 264822241 |
| RegisterAgent | `68a67ec17ccc2961c2c2fa0597f5c88f5cab1b64c7327a5960bc7f2277fdd143` | 1085 | 495340 | 867097 | 343641209 |
| SubmitRebalance | `2ca6d399b088fc197cabbe901bb351c9aba92de6f93e8f47a421fffa8764179b` | 4368 | 756911 | 2226789 | 879912277 |
| SettleRebalance | `fc257b277acf94730455ba676fbe8c9704aada392be20c6dc5a0a9d62d268ac8` | 3911 | 676933 | 1504384 | 627663204 |
| SubmitRebalance | `48020b9a80a19046d25f91b29edba6986f85fd9eb5e9018383f799d1b453bb64` | 4415 | 763760 | 2285979 | 898858851 |
| RevokeAgent | `2ec6c7577c4e8d3fa744dc9e958d9ac6aa662dbc628347a109a062287d44b4fc` | 1156 | 479060 | 644204 | 252902978 |
| CancelRebalance | `7f1bc2479b2b157c342a039f4487e4e39921cc17f0631e7557719a9891a7623f` | 3752 | 650577 | 1282222 | 536938108 |
| EmergencyWithdraw | `1c3896cb87c531e09266228030d8da737d77cc4833c8fac6e469a108701da3ca` | 1159 | 490832 | 786099 | 300786499 |
| CloseVault | `fdf8bdc89b7bd0a95677429e332f5c53b1a5fe3161f643bbc54ea5930d632f76` | 706 | 487051 | 970234 | 377439651 |

Yaci reportó 16384 bytes máximos. La mayor transacción del ciclo fue de 15504 bytes y dejó 880 bytes de margen. La corrida volvió a rechazar revocación no autorizada y preparación en Preprod. Se reconciliaron el pago de 2 tADA por recuperación, el cierre por 44 tADA y 4 114 682 átomos, y la quema del Thread NFT.

**GO en Yaci nativo con SIMULATED DEX. Minswap, Preprod y Mainnet siguen NO-GO.** El PR se publica para revisión sin merge ni despliegue.
