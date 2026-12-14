# M11-F · Serialización y comisiones

## Alcance

Base de PR #24 `65f82c4bfb407763dc37c55a624138c3d4c833b1`. El operador obtuvo un preflight unsigned satisfactorio con Demeter Blockfrost y Demeter Ogmios v6. El mercado es **SYNTHETIC-UNSIGNED-ONLY**. En Cloud se verificaron fixtures independientes y la aritmética de la transcripción. El operador confirmó en WSL2 nativo la revisión de los originales con el verificador de `c6bc336ea9d46cad0c47e779d83cc9f2b5727b94`. Resultado histórico cerrado: 22/22 SHA-256 y 5/5 CBOR, un testigo de 106 bytes por cuerpo, 2 624 630 lovelace, excedente cero en cada caso, máximo 15 524 de 16 384 bytes. Registró `M11F_EXIT_CODE=0`, `currentValidityChecked=false` y `signingAllowed=false`. Véase [M11-G](M11_DEPLOYMENT_READINESS.md).

## Qué estima MeshJS

El lockfile y la instalación de `off-chain` coinciden en 2.0.1 para @meshsdk/core, transaction, core-cst y common. Referencias a `node_modules/@meshsdk/transaction/dist/index.js` de esa versión:

- Líneas 3160 y 3236–3252. `pricedSigners` obtiene claves únicas. `placeholderWitnesses` crea pares de 32 y 64 bytes por clave de pago presupuestada, además de gestionar Byron por separado.
- Líneas 5072–5090 y 5130–5156. El balanceador serializa el prototipo con esos pares y calcula su tamaño en bytes.
- Líneas 3362–3370. `exUnitsFee` redondea una vez y `feeForSize` añade el término lineal y scripts de referencia consumidos. Publicar un script en una salida no equivale a consumirlo.
- `@meshsdk/core-cst/dist/index.js` 8121 y 9139 contiene además el serializador con firmas simuladas del otro camino de construcción. El verificador independiente no invoca ninguno de los estimadores de comisión de Mesh.

En los cinco sobres Conway observados en fixtures se añade la entrada 0 al mapa de testigos. La clave ocupa 1 byte, la etiqueta 258 (`d90102`) ocupa 3, el array de un elemento ocupa 1 y el array del par ocupa 1. Los dos byte strings ocupan 34 y 66 bytes, contando prefijos. La cabecera del mapa conserva su ancho. El incremento medido suma 106 bytes. La reserva de 128 añade 22 bytes de prudencia para tamaño, equivalentes a 968 lovelace a 44 por byte. No se cobra esa reserva.

## Comprobaciones

`witness-fee.ts` toma los bytes originales del cuerpo, calcula Blake2b-256 y usa el lector y escritor CBOR de core-cst. Reconstruye en memoria un sobre con bytes deterministas sin valor criptográfico. Comprueba el cuerpo byte a byte, su hash y las entradas originales de scripts y redeemers. No devuelve el sobre de medición. La lógica de cálculo es independiente del estimador, pero comparte las primitivas de deserialización de core-cst.

Se admiten exclusivamente las formas M11 con mapas definidos y ordenados, conjuntos etiquetados, una entrada ADA pura y una clave de pago única, deduplicada entre financiación, colateral y firmantes explícitos. Las publicaciones llevan un script V3 de salida. Los mints tienen un script V3 adjunto, un redeemer mint de índice cero y un NFT. Se conservan el datum inline y los datos auxiliares nulos. Se rechazan testigos adicionales, entradas de referencia, scripts en los fondos, Byron, datos auxiliares no nulos, certificados, retiros y otras formas ajenas al perfil. Se comprueban cambio, conservación de lovelace, min-ADA por tamaño de salida, devolución y porcentaje de colateral, límites de ejecución y ambos límites de tamaño.

Para precios decimales m/M y s/S del protocolo, el término de ejecución es `(mem*m*S + steps*s*M + M*S - 1) / (M*S)` mediante división entera BigInt. La comisión mínima es este término más `minFeeA * serializedBytes + minFeeB`. Se leen fee y presupuestos del CBOR. Un déficit aborta sin modificar ni reconstruir la transacción. Las constantes de época solo se fijan en la comprobación histórica y los tests.

## Mediciones offline de fixtures sintéticos

| Cuerpo | Unsigned B | Con testigo de medición B | Incremento B | Mínimo lovelace |
|---|---:|---:|---:|---:|
| Vault reference | 14642 | 14748 | 106 | 804293 |
| Oracle reference | 3176 | 3282 | 106 | 299789 |
| Escrow reference | 2655 | 2761 | 106 | 276865 |
| Oracle mint | 3554 | 3660 | 106 | 340449 |
| Vault mint | 15321 | 15427 | 106 | 887375 |

## Transcripción histórica de WSL2

Época 331, A=44, B=155381, precios 577/10000 y 721/10000000. Los tamaños de la tercera columna se infieren de la medición offline. No se han leído los originales en Cloud.

| Cuerpo | Unsigned B informado | B previstos | Fee informado y mínimo previsto |
|---|---:|---:|---:|
| Vault reference | 14698 | 14804 | 806757 |
| Oracle reference | 3232 | 3338 | 302253 |
| Escrow reference | 2711 | 2817 | 279329 |
| Oracle mint | 3610 | 3716 | 342913 |
| Vault mint | 15418 | 15524 | 893378 |

Total previsto 2624630 lovelace. Margen económico previsto nulo. Un testigo extra o una serialización diferente exige otro análisis.

## Procedimiento de solo lectura

Con la rama actualizada y las dependencias ya instaladas, sin wallet ni API keys:

```bash
cd "$HOME/mandate-preprod-native/off-chain"
TSX_DISABLE_CACHE=1 node --import tsx scripts/verify-historical.ts \
  "$HOME/mandate-SYNTHETIC-UNSIGNED-ONLY.KSi6E0/evidence"
```

El comando comprueba el conjunto exacto de archivos, rutas, duplicados, enlaces, hashes SHA-256, commit, blueprint, etiqueta sintética, parámetros de época, reservas y registros. Compara los cinco hashes de cuerpo con los comunicados por el operador, las métricas históricas y los presupuestos codificados. Para ese ensayo concreto se exige que finalEvaluation coincida exactamente con el presupuesto registrado. No se reevalúan los scripts. El manifiesto local no autentica por sí mismo el origen de los datos. La revisión tampoco demuestra que las reservas sigan disponibles.

Salida 0 y `HISTORICAL_ECONOMICS_ONLY` indican verificación económica histórica. Salida 1 indica fallo de manifiesto, contraste histórico, métricas o déficit. No modificar los archivos para corregir discrepancias. Nunca firmar estos cinco cuerpos. Permanecen pendientes una fuente de precios autenticada, cuerpos nuevos, revisión de testigos reales, reservas y parámetros actuales, y autorización independiente. Firma, envío y Mainnet siguen bloqueados.

## Regresión Cloud

`just build`, `just test-on-chain` (134 checks), `npm --prefix off-chain run typecheck`, TypeScript estricto de scripts y tests remotos, `bash -n scripts/m11-preprod-remote.sh` e `INDEXER_URL='' CARDANO_INIT_REQUIRE_DEVNET='' npm --prefix off-chain test` (41 aprobadas, seis Yaci omitidas) devolvieron 0. SHA-256 del blueprint: `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`.
