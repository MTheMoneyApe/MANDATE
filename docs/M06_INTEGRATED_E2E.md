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
