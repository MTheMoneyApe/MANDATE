# M06-B · Preparación Preprod y tamaño de transacciones

## Base

Rama `feat/m06b-preprod-readiness` basada en el PR #12, `dad3ef4c37bb8470d3a7279ad138803e63da756e`. Se verificaron `AGENTS.md`, la auditoría [M06-A](M06_SECURITY_AUDIT.md) y la cadena abierta #12 → #10 → #9 → #8 → #6 → main. El baseline de costes es la corrida estricta publicada por M06-A en ese SHA y se complementa con pares firmados en el mismo nodo Yaci durante M06-B.

## Reference Scripts

Los builders de creación, depósito, cierre y administración aceptan un UTxO de referencia opcional. Mesh incluye una referencia al script cuya identidad coincide con el despliegue. El cierre usa el mismo script para gastar y quemar el Thread NFT. Ambos propósitos comparten la referencia. El modo con bytecode adjunto sigue disponible para clientes que omitan el parámetro. Submit, Settle y Cancel ya referenciaban Vault en M06-A. Su lógica y su autenticación de escrow siguen siendo las mismas.

Publicar una referencia requiere una transacción previa y un output con min-ADA. La custodia de ese output debe quedar fuera de la selección de inputs de financiación y colateral. La seed que parametriza Vault se reserva para el mint. El registry registra el out-ref solo después de comprobar en el nodo que sigue vivo y que contiene el hash de script previsto.

Conservar un segundo out-ref autenticado o poder republicar el mismo bytecode ayuda a recuperar disponibilidad si se gasta la referencia. El script de referencia es reutilizable y su mera presencia no habilita ninguna acción. El ledger y el validador siguen exigiendo las firmas y los redeemers correspondientes. Los builders validan el script transportado antes de ensamblar. Los hashes, bytecode, políticas y ABI v3 permanecen iguales. SHA-256 del blueprint `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`.

## Control del oráculo y del adaptador

| Control | Demo controlada en Preprod | Producción Mainnet |
| --- | --- | --- |
| Separación | Claves distintas para dueño, publicador, agente temporal, custodia de referencias y operación de liquidez. Payout fijo bajo custodia del dueño. Nunca compartir el firmante de oráculo con el agente. | Custodia con controles independientes, doble revisión de cada cambio y modelo de recuperación probado. Revisión externa del esquema de firma y los componentes que autorizan fondos. |
| Frescura y calidad | Verificar par, decimales y monotonía del feed. Publicar solo observaciones verificadas, detener al perder fuentes o detectar divergencia. Definir `max_oracle_age_ms` y `max_validity_ms` junto con la latencia observada y el ritmo de publicación. La ventana completa debe caber dentro de la frescura. | Requerir fuentes independientes, protección contra divergencia y manipulación, y verificación on-chain del esquema de precios aprobado. El publicador único actual puede autenticar una observación errónea y bloquea el release. |
| Límites | Limitar inventario, `max_trade_bps`, `max_trade_lovelace`, presupuesto diario, operaciones diarias, slippage y vida máxima de orden. Registrar el perfil numérico aprobado en el registry antes de registrar un agente. Reservar fondos externos para recuperación. | Validar límites y liquidez con simulación adversarial, límites acumulados y telemetría continua. Verificar los presupuestos en parámetros vivos y con el número real de testigos. |
| Rotación | El publicador forma parte de la identidad del feed. Preparar otra seed y credencial, verificar par y precios, y actualizar la política del vault en Idle con firma del dueño. Conservar evidencia del hash anterior, el nuevo y la transición. Revocar y registrar después un agente nuevo y de vida corta. | Probar la rotación con auditoría y continuidad de datos. El runbook debe cubrir pérdida de claves, incidente de integridad, disponibilidad y revocación. |
| Adaptador | Fijar hash exacto, versión, CIP-57 y política de marcador en el registry. Verificar que conserva receiver, canceller, mínimos y reembolso. Test Escrow y SIMULATED DEX son componentes controlados de prueba. Minswap sigue fuera de alcance. | Exigir revisión independiente del adaptador, mecanismo de pausa y prácticas operativas acordes a activos reales. La incompatibilidad Minswap descrita en M03 sigue vigente. |

### Incidente

1. Detener el agente fuera de cadena, revocar su credencial con la firma del dueño y registrar slot, nonce, política, UTxO del vault y referencia del feed. Suspender publicaciones si se sospecha de la integridad del precio. No confiar solo en dejar expirar el agente.
2. Si el vault está Pending, vigilar la orden ya comprometida. La revocación no gasta el escrow y una liquidación todavía puede entrar antes del plazo bajo su mínimo fijo. Después del plazo, cancelar con firma del dueño, vigencia acotada y fondos externos para fees y colateral. La retirada de emergencia solo recupera capital libre del vault.
3. Tras volver a Idle, reconciliar balances y NFT, verificar nuevo feed/adaptador, actualizar la política con firma del dueño y confirmar la transición en el nodo. Si la reapertura se aprueba, registrar otro agente con vigencia y límites reducidos. Una ausencia de fondos, referencias o precios mantiene la operación detenida.

## Evidencia Preprod y preparación

Las consultas de solo lectura contra Koios Preprod y Blockfrost Preprod devolvieron `CONNECT tunnel failed, response 403`, HTTP local `000` y curl 56. No se encontró un socket Preprod ni credenciales de proveedor configuradas en este entorno. El proxy también negó el sondeo al dominio Demeter y una conexión Demeter requeriría su endpoint de proyecto. El estado Preprod, parámetros, saldo, UTxOs, min-ADA, fees y límites siguen **sin evidencia viva**.

`scripts/prepare-preprod.sh` conserva la preparación offline con CIP-57, SHA, hashes, direcciones y políticas derivadas. El registro queda provisional y deja vacíos los out-ref de publicación, el adaptador y los hashes de transacciones. Con un socket confiable consulta tip, parámetros y las seeds mediante magic 1. Con las variables vacías de [la plantilla](../off-chain/.env.example) configuradas para Blockfrost Preprod, el recolector verifica las credenciales públicas de dueño/publicador, el tip, los parámetros vigentes y que ambas seeds sigan vivas. Lista UTxOs ADA separados de las seeds como candidatos a financiación y calcula min-ADA de las dos salidas de referencia con el coste por byte observado. Los candidatos necesitan validación de cobertura de fees, min-ADA y colateral sobre el cuerpo final, incluyendo los testigos reales. La comprobación de salida de referencia no estima el mínimo de un datum de vault todavía no construido.

1. Ejecutar el script desde el commit aprobado en un checkout limpio. Exportar las variables desde un archivo local ignorado o desde el entorno. Mantener el ID de proyecto fuera del registry.
2. Comparar hash y network magic del registro con el nodo sincronizado. Confirmar cada seed, funding y colateral con las claves designadas. Reservar min-ADA de referencias, vault y feed y documentar tasas de red, fee de referencia y límites por transacción.
3. Preparar y evaluar cuerpos unsigned por separado para publicación de referencias, publicación del feed y creación de Vault. Comparar tamaño firmado, fee y ExUnits con parámetros vivos. Registrar pagos, hashes, out-ref reales y alturas tras confirmación. El preflight prepara artefactos, envelopes Plutus V3 y lecturas. Con un nodo Preprod listo, `scripts/build-preprod-reference.sh <evidence-dir> <vault|oracle> <funding-ref> <change-address> <new-unsigned-body>` valida el hash del script, exige un UTxO ADA exclusivo y prepara un cuerpo unsigned para una referencia por transacción. Vault y Oracle se publican por separado y usan UTxOs de funding distintos. El envío exige evidencia viva y aprobación explícita en una sesión posterior.

## Resultados

| Comando | Resultado |
| --- | --- |
| `just build` | Salida 0. 13 entradas CIP-57. |
| `just test-on-chain` | Salida 0. 134/134 checks Aiken. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` | Salida 0. 134/134 Aiken, smoke test Yaci y 23/23 Vitest. |

Se ejecutó Yaci en serie con `test.fileParallelism: false`, vía configuración Vitest temporal. Aiken 1.1.24, just 1.55.1, Node 24.22.3, Mesh 2.0.1, Yaci 0.12.0. El preflight offline pasó con seeds sintéticas y los dos hashes del registro coincidieron con `cardano-cli conway transaction policyid` sobre sus envelopes. La prueba sin credenciales del recolector terminó con salida 1. La prueba local del builder de referencia con magic 42 generó un cuerpo unsigned y estimó 809 397 lovelace de comisión. El cuerpo quedó sin firma y sin envío.

### Comparación pareada en Yaci

Bytes firmados y fees en lovelace. Cada par construye y firma ambas variantes sobre el mismo estado de Yaci. La variante con referencia se confirmó en el nodo. Los ExUnits son totales de memoria y pasos.

| Acción | Bytes adjuntos | Bytes con referencia | Diferencia | Fee adjunto | Fee con referencia | Memoria adjunta → ref. | CPU adjunta → ref. | Margen con referencia |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| create | 15 504 | 1 048 | −14 456 | 892 498 | 473 844 | 647 359 → 647 359 | 243 937 730 → 243 937 730 | 15 336 B |
| deposit | 15 429 | 973 | −14 456 | 893 171 | 474 517 | 690 316 → 690 316 | 264 658 567 → 264 658 567 | 15 411 B |
| close | 15 113 | 657 | −14 456 | 898 530 | 479 876 | 907 530 → 907 530 | 357 998 323 → 357 998 323 | 15 727 B |
| revoke | 15 466 | 1 010 | −14 456 | 886 257 | 467 603 | 583 998 → 583 998 | 231 274 951 → 231 274 951 | 15 374 B |

El nodo Yaci reportó un máximo de 16 384 bytes, 16 500 000 de memoria y 10 000 000 000 pasos por transacción, 15 lovelace de fee base por byte de referencia, 4 310 lovelace por byte de UTxO y colateral del 150 %. La reducción es de bytes de script y comisión. No se observó reducción de ExUnits en los pares. M06-A había medido 15 612 bytes en la revocación durante Pending. La misma acción ahora ocupó 1 156 bytes en las dos pruebas de ciclo completo.

Una publicación de referencia Vault ocupó 14 792 bytes y pagó 806 229 lovelace en Yaci. Quedaron 1 592 bytes de margen para esa publicación. La salida de prueba recibió 100 000 000 lovelace y CLI calculó un mínimo de 63 352 690 para una salida de referencia Vault en una medición local. Los precios de red no se trasladan a Preprod. El modo con script adjunto sigue en las regresiones y requiere su propia estimación si se usa.

### Transacciones confirmadas

| Acción | Tx hash Yaci | Bytes | Comisión (lovelace) | Memoria | Pasos |
| --- | --- | ---: | ---: | ---: | ---: |
| publish custody reference | `357fd4f5d649eb00bc554959311890d570b6b25240465307b31c326c683dd17d` | 14792 | 806229 | 0 | 0 |
| create | `ed67098c80a6b0754467bbf0016b8a7e8994ca66e2b5245b852e896ade2bca3f` | 1048 | 473844 | 647359 | 243937730 |
| deposit | `8c9b7267697850c05faa225b415c321c9018dc2c5b534a8c9a247373019e9f2c` | 973 | 474517 | 690316 | 264658567 |
| close | `37634c2cc54fb00ba2c04ade437db31e742ffddc7a7392f4945ff7dde2243137` | 657 | 479876 | 907530 | 357998323 |
| publish custody reference | `316827c0e7d5508c4417df6f67b8043441aa96095f52425d7f3234afcee50025` | 14792 | 806229 | 0 | 0 |
| create | `e569849bb9fdf776248ba97192c0e3fe6b43d14e5008714f6e3135926e777b42` | 1048 | 473844 | 647359 | 243937730 |
| register | `a1ecf13526c1500ea7d525e90a3e1600344d26d7de5b75a288f22160434c3f1a` | 1060 | 494222 | 867097 | 343395698 |
| update policy | `43eccb3bfdb9b8a649f181e08794f57caee91af3d08548427b84b825006743f9` | 1054 | 489823 | 818453 | 324970598 |
| revoke | `f3b84a5fa82b13564b5b13c3ecd6ba3cdbd7b0c2923d7729c991d534463d32d6` | 1010 | 467603 | 583998 | 231274951 |
| recover | `931de5bddf5554996e2cf86f194da08faa0b77e334b66b92b758956b1a18601a` | 1075 | 482618 | 729881 | 283108486 |
| admin flow close | `ec8078904163a3610ef02195bc57e88909293c026d987364cbae1cfb9fcb2844` | 657 | 479876 | 907530 | 357998323 |
| create | `38d4a0005b131c72c0974c05ec9a765bb4d9c98d25226e3bf71d360a15e085d0` | 15504 | 892498 | 647359 | 243937730 |
| create | `58a2aa3f68992f58c98224e313cd93f2829949d59ca2a3ce21f0215d577d4d0d` | 15504 | 892498 | 647359 | 243937730 |
| trade configure | `a4bfd693bf34b47d86f94cb1ee68d35e3e0923885ce48fc53a7ecc76d98ffe5e` | 1033 | 488344 | 811715 | 322667919 |
| trade register | `f2c9fd47670d2a4c0dddd93d355053b04edfb40e31ec108cf1453dc315231023` | 1085 | 495340 | 867097 | 343641209 |
| order two revoke | `140a445f824891e75de2703af401f77ae4c2b342ef368a82fa10d6111f29b616` | 1156 | 478434 | 636280 | 250556602 |
| order two cancel | `7b09486ed883e181672c0525c826fa5eec7fcea6e6a4408aee7d47cb05a55bf1` | 3752 | 649951 | 1274298 | 534591732 |
| create | `53818f07da505fcd364684dbc516080ec560147fd3824f34873b9632df715731` | 15504 | 892498 | 647359 | 243937730 |
| trade configure | `5cb08e1ab290d51bbd69230f7abdce01ee83827564a6cc3325fe1cf7785321ef` | 1033 | 487933 | 807821 | 320090442 |
| trade register | `2365b06114d6f34d33fe185331c8ba499f0a875231121c55b2bc2fce599f3eb4` | 1085 | 495340 | 867097 | 343641209 |
| SIMULATED DEX settle | `024eecd6adc60557d4dde9e7d3ca86625a9d19ba17e092623bb48db6b7f9571a` | 3911 | 677338 | 1509470 | 629206197 |
| order two revoke | `c30baf6989b932402a2b7d4647b8f1aa1414062dab7438e91732c24e8d0fd69a` | 1156 | 478845 | 640174 | 253134079 |
| order two cancel | `d155493a173fbb4a28b64a70c166a2735079a8c974a2d48f52fa452073f1fd98` | 3752 | 650919 | 1283546 | 540618927 |

## Veredictos

| Capacidad | Veredicto | Alcance |
| --- | --- | --- |
| Infraestructura Preprod | **NO-GO** | Conectividad, tip, parámetros y fondos sin verificar en vivo. |
| Seguridad | **GO en Yaci**, **NO-GO para producción** | Las regresiones conservan autorización, recuperación y liquidación. La confianza en publicador único y adaptador requiere controles y revisión de release. |
| Tamaño | **GO en Yaci** | Ahorro medido con referencias y margen positivo para la publicación. Falta medir los cuerpos firmados en Preprod. |
| Despliegue Preprod | **NO-GO** | Quedan por validar el nodo, perfil de políticas, UTxOs de financiación y colateral, y cuerpos evaluados de publicación, feed y vault. |
| Producción Mainnet | **NO-GO** | Sin oráculo ni adaptador de producción auditados. |
