# M06-A · Auditoría de seguridad y candidato de release

## Alcance y base

La auditoría se apila sobre el PR #10, `d007babf4fe86f56860ab245943f3987baf7e124`. Se verificó `origin/main` en `901d4b22328d1512377b8f297d491865ab3a215c`, el árbol limpio de partida y la cadena de PR abiertos.

| PR | HEAD | Base |
| --- | --- | --- |
| #6 | `656883052e4188dd0bfd3d1e33092da93f7135fe` | `main` |
| #8 | `3e18df0450f3412e811e708c2f7b72504d9a1475` | `feat/m02b-owner-agent-policy` |
| #9 | `1abf0d16c5823db8e4c63b72c240ba04ef0e8455` | `feat/m02c-oracle-execution-guards` |
| #10 | `d007babf4fe86f56860ab245943f3987baf7e124` | `feat/m02d-escrow-lifecycle` |

Se revisaron las entradas Aiken de gasto y mint del vault, feed, escrow y Gift Card, los módulos de contabilidad, oráculo y ejecución, y los builders MeshJS de creación, depósito, administración, resolución, feed, Gift Card y contraparte simulada. La revisión de Settings se limitó a su integración, su lectura de NFT/datum y la dependencia beta fijada. No se extendió a una auditoría de toda la Contracts Library ni a Minswap. Se siguieron `AGENTS.md`, la especificación M01, los checkpoints [M02-A](M02_CHECKPOINT_A.md), [M02-B](M02_CHECKPOINT_B.md), [M02-C](M02_CHECKPOINT_C.md), [M02-D](M02_CHECKPOINT_D.md) y [M03-A](M03_CHECKPOINT_A.md).

Las dependencias Aiken resueltas se compararon byte a byte. El lock generado tiene SHA-256 `fa3f46ca6ea34786463bfb894bcd8a655741b01db84448f7c8f9be0d5c0d2f0e` y fija stdlib 4.0.0 y Contracts Library Aiken 0.1.0. El árbol npm verificó Mesh 2.0.1 y Contracts Library MeshJS 0.2.0. No se cambiaron dependencias.

## Hallazgos

| ID | Severidad | Evidencia y disposición |
| --- | --- | --- |
| M06-01 | MEDIUM | **Doble satisfacción en el Gift Card de ejemplo.** `redeem.spend` verificaba la quema global y omitía verificar que su propia entrada tenía el token. Varias salidas financiadas bajo los mismos términos podían compartir una quema. El parche exige exactamente un token coincidente en la entrada que se gasta. Mesh aplica la misma comprobación antes de construir la redención. Se añadió una prueba de contexto de validador para la entrada sin token. |
| M06-02 | HIGH | **Confianza económica en un único publicador y en el adaptador aprobado.** El NFT, el script y la ventana autentican procedencia y frescura. El publicador autorizado puede declarar un precio incorrecto. Un adaptador aprobado por el dueño puede determinar si el capital en escrow se liquida o permanece bloqueado. Es una condición de release del sistema, sin bypass confirmado en los scripts revisados. |
| M06-03 | MEDIUM | **Disponibilidad dependiente de claves y capacidad de transacción.** La revocación preserva una orden abierta y exige resolución separada. Si no se logra liquidar, el dueño puede cancelar después del plazo, con fondos externos para fees y colateral. La pérdida de la clave del dueño vuelve inaccesible esa ruta. Las construcciones que incluyen el vault completo tienen margen limitado de tamaño y deben medirse con los parámetros vigentes. |
| M06-04 | LOW | **Custodia y fijación de reservas del simulador.** El pinned out-ref protege la cotización del builder frente a una sustitución posterior. No hay covenant CPMM ni garantía de disponibilidad de reservas. La fórmula, el fee y el redondeo se comprueban en el builder. Es apropiado para pruebas controladas. |

Settings mantiene roles de propuesta y aplicación y la propuesta madura desde el extremo superior de su ventana. El cierre autorizado puede quemar el NFT de Settings. Los Gift Cards históricos que dependen de esa instancia quedarían sin referencia de redención. La instancia de ejemplo requiere conservar el NFT mientras haya tarjetas pendientes.

No se confirmó un hallazgo CRITICAL. La severidad HIGH de M06-02 corresponde a un riesgo de despliegue. Ningún parche relaja el escrow para integrar un DEX externo.

### Invariantes revisadas

- **Vault y Thread NFT.** La semilla y el nombre de dominio determinan el token. Los handlers de creación y cierre exigen mint o burn exactos. El gasto verifica datum v3, dirección canónica, una sola continuación y ausencia de Thread NFT fuera de ella. Los flujos administrativos excluyen entradas de otros scripts para impedir doble satisfacción. El payout queda inmutable.
- **Oráculo y límites.** La referencia se liga a política, activo, script, secuencia, publicador, par dirigido y unidades. La ventana es finita, la observación no puede ser futura y la edad se mide en el extremo de la ventana. Las conversiones son enteras. Las guardas cotejan el débito real y conservan nonce, versión, cooldown y dos contadores diarios independientes. El rollover usa UTC y excluye ventanas que atraviesen medianoche. Las políticas y las claves de agente solo cambian con autorización del dueño.
- **Escrow.** La orden vincula referencia de origen y nonce mediante un marcador único. La liquidación y cancelación consumen el vault pendiente y el escrow autenticado, queman el marcador y preservan el NFT y el estado protegido. La liquidación acredita al menos el mínimo comprometido. La cancelación devuelve el valor íntegro al vault con firma del dueño a partir del plazo. El depósito proviene de fondos externos y es reembolsable, el fee de batcher es cero y la red se paga por separado. La revocación no gasta el escrow ni reinicia presupuesto o cooldown.
- **Pruebas nuevas.** Contexto completo del Gift Card, recuperación parcial del dueño seguida de cancelación de la obligación pendiente, y 512 muestras reproducibles del CPMM con conservación por activo, producto de reservas, redondeo y rechazo de un mínimo inalcanzable. Las pruebas de Aiken y el nodo cubren capas distintas. Los vectores ABI TypeScript y las regresiones M02/M03 se mantienen.

### Impacto de bytecode

Solo cambia el template CIP-57 de `giftcard.redeem`, de `f214370adac93600cf279fb5894a404ef5ee9cd07ffb6166b5bcd103` a `4b3f8b6b4ede2d3ee7c92bf0000849cb3a1337f125b7968856b0688d`. Las direcciones parametrizadas de redención cambian. Fondos históricos seguirían sujetos al script original y requerirían el artefacto original para su redención. No hay migración automática. El mint de Gift Card, los templates Vault, Oracle, Test Escrow y el ABI v3 conservan su identidad y forma.

| Artefacto | Hash |
| --- | --- |
| Blueprint base SHA-256 | `368ab824e8c67139c5f5dae854430e3968ae4327efdd0c1306f76dbff799946f` |
| Blueprint auditado SHA-256 | `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef` |
| Template Vault | `155d2626f6150e19bfe3b90c6fcd2520c8622983f54685d6019a1c4e` |
| Template Oracle | `7c489c92dc4b5f5d7be2ad25a357df34c65e901879ad698ce6737f5e` |
| Template Test Escrow | `08151b7419171db87910a4affd0079e9683159fd13c8e9335bf28842` |

## Checklist Preprod

1. Acordar un commit y los perfiles de política. Preparar un nodo Preprod sincronizado con magic 1 y un indexador/evaluador que pueda leer entradas, referencias, datums y parámetros. Las consultas desde Cloud a Koios y Blockfrost Preprod devolvieron `CONNECT tunnel failed, response 403` (curl 56, HTTP 000). La disponibilidad verificada es Yaci local con magic 42. Las direcciones `addr_test1` comparten prefijo en redes de prueba. Verificar los UTxOs en el nodo Preprod.
2. Reservar semilla del vault, semilla del feed y UTxOs de financiación distintos. Verificar que la semilla del oráculo pertenece a la credencial publicadora. Preparar llaves de dueño, publicador, agente temporal y financiador/colateral, con el payout aprobado por el dueño. Las llaves privadas se mantienen en el sistema de firma. Mantener el publicador separado del agente. Confirmar min-ADA de datums y scripts de referencia, fondos de recuperación y colateral puro ADA contra parámetros vivos.
3. Ejecutar `scripts/prepare-preprod.sh <directorio-nuevo> <vault-ref> <oracle-ref> <hash-publicador> <hash-dueño> <payout>` desde un checkout limpio con los comandos del proyecto en PATH. Exportar `CARDANO_NODE_SOCKET_PATH` para añadir consultas de solo lectura al nodo. El script prepara el CIP-57, el SHA, hashes de templates, versiones y el registro provisional con las identidades parametrizadas de Vault/Oracle. Adjuntar la evidencia de fondos, altura, parámetros, fecha y titular de cada seed al registro. El registro deja el adaptador y los IDs de transacción vacíos.
4. En una sesión de despliegue autorizada, revisar y evaluar por separado la publicación del feed, la publicación de referencias y la creación del vault. Fijar par, decimales, validez, slippage y presupuestos explícitamente. Registrar hashes de scripts parametrizados, políticas, referencias, UTxOs de continuación y transacciones en el deployment registry. Verificar gastos y recuperación con financiación de prueba antes de cualquier agente activo. Una prueba de delegación con un adaptador auditado requiere su propia aprobación. Este checkpoint no incluye envío, firma ni confirmación de transacciones Preprod.
5. Mantener Preprod y Mainnet bloqueados hasta contar con acceso vivo, simulaciones de precedencia de transacciones, revisión de claves y recuperación, y evidencia de tamaño, CPU, memoria y coste con los parámetros del destino. La integración con un DEX real requiere resolver la incompatibilidad documentada en M03 y una revisión independiente del nuevo diseño.

## Verificación y costes

Codex Cloud Linux. Aiken 1.1.24, just 1.55.1, Node 24.22.3, npm 11.19.1, Mesh 2.0.1 y Yaci 0.12.0. Vitest se configuró temporalmente con `fileParallelism: false`. Primero terminó la ejecución base y después arrancó el nodo de la ejecución final.

| Comando | Resultado |
| --- | --- |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` en la base | Salida 0. 132/132 Aiken, 22/22 Vitest y smoke test Yaci. |
| `just build` | Salida 0. 13 entradas CIP-57. |
| `just test-on-chain` | Salida 0. 134/134 Aiken en la revisión final. |
| `npm --prefix off-chain run typecheck` | Salida 0. |
| `CARDANO_INIT_REQUIRE_DEVNET=1 just test` en M06-A | Salida 0. 134/134 Aiken, 23/23 Vitest y smoke test Yaci. |
| Preparación offline de Preprod | Salida 0 con semillas sintéticas en un checkout de prueba. Verificación SHA-256 correcta. La derivación de una semilla duplicada se rechazó con salida 1. |

Se consultaron los parámetros vivos de ambos nodos locales con `cardano-cli conway query protocol-parameters --socket-path <socket-yaci> --testnet-magic 42`. Ambas respuestas coincidieron. Las cifras siguientes corresponden a los CBOR firmados y los presupuestos totales calculados por Mesh en la corrida final.

| Recurso | Máximo observado | Límite Yaci | Margen |
| --- | ---: | ---: | ---: |
| Bytes | 15 612 | 16 384 | 772 (4.7 %) |
| Memoria | 2 284 009 | 16 500 000 | 14 215 991 (86.2 %) |
| CPU | 897 216 334 | 10 000 000 000 | 9 102 783 666 (91.0 %) |

La mayor comisión fue 913 994 lovelace. Al 150 % equivale a un mínimo teórico de 1 370 991 lovelace de colateral para esa transacción, con un máximo de 3 entradas de colateral en Yaci. El tamaño más ajustado fue `order two revoke`, la memoria máxima fue de `order two submit` y la CPU máxima fue de `order two submit`. Estos márgenes no se extrapolan a transacciones con más testigos, entradas o datos. El margen Preprod vivo y Mainnet queda sin verificar.

### Transacciones observadas en Yaci

| Acción | Hash | Bytes | Comisión (lovelace) | ExUnits memoria | ExUnits CPU |
| --- | --- | ---: | ---: | ---: | ---: |
| create | `269c707ac1feb3e186414d986a83327b9116b8b3f4d9df043ad8f0129368b381` | 15504 | 892498 | 647359 | 243937730 |
| deposit | `1cdf8b17da7dbf37cd7bc41af7d67e27b117935e07711efed73a7c1283e67aa2` | 15429 | 893171 | 690316 | 264658567 |
| close | `9f520fe520a6ea7b9ea37921632015ebe85e7c0065f54c4118ca556dab1f3291` | 15113 | 898530 | 907530 | 357998323 |
| create | `92aa8ac35fb25c92b3db5e82426d8be586a1dcb293cf1a3b837c555bdcb7c7b1` | 15504 | 892498 | 647359 | 243937730 |
| register | `5a1a2361ef9dec5e05f0725b7193202b89682f2d5979afdd8e85d8ee8950da62` | 15516 | 913286 | 870991 | 345973175 |
| update policy | `5a3f5ffce6f8a3c1c0d8682709697b47b690426770dfb29fffc6f04b5f062b24` | 15510 | 908477 | 818453 | 324970598 |
| revoke | `9f5aa2f7bc7baa081d5a96dea62886daf29091f8c0a3697aa0fbb8ee30247ee5` | 15466 | 886257 | 583998 | 231274951 |
| recover | `801cc21f9bfc9fc0e17bf06758d731b0138125549e0a15f3a56bf7c361eeaf66` | 15531 | 901272 | 729881 | 283108486 |
| admin flow close | `2444bc7fb7fc5857648ba80da70025ebfd461e9539f28994ac8e961a7f3e522b` | 15113 | 898530 | 907530 | 357998323 |
| create | `00d3973906e53b3cc643e6f0c408b540319ff3e9e438875a4f3988d5cbe28f34` | 15504 | 892498 | 647359 | 243937730 |
| oracle publish | `00d3a8a642c3c6e7e3429741f0076957b3c744f929f78a88721983853648cba9` | 3714 | 343646 | 294438 | 109013338 |
| oracle refresh | `854dce65e9366dfb64668d7c51fce70fea9e1139897d75ceb61d7d5a0398e9cb` | 3698 | 362767 | 529447 | 195903263 |
| create | `2d04965485171829e7e4ecddc5cea203494d8d3ac6a29d931364e011aaf8afbb` | 15504 | 892498 | 647359 | 243937730 |
| vault reference | `c3173d33b285d7fa2bc3d89d6d5688b82f57f7f8f178be9ed9f71a3e7105f5f2` | 14792 | 806229 | 0 | 0 |
| test token mint | `05c56d4394e9e558959ed71af34def9213fa210a115bbe146809b724a7ac0090` | 425 | 174081 | 0 | 0 |
| trade oracle publish | `be68970b0b69b03a69eb0483022412e4779aebb1980ba439089965e27b207bb7` | 3721 | 342968 | 281820 | 105433000 |
| trade configure | `f16fa405ed9a81b646f98b53c947e3f4b51b32b4432bcbbe759d64cd0f2a505b` | 15489 | 906587 | 807821 | 320090442 |
| trade deposit | `52fb0c9f10c70089dcda3c39b06b59a6950d6b982daeecfe737fa85110dcbb18` | 15454 | 894282 | 690316 | 264822241 |
| trade register | `5ba51bc368df7f24e9a104b234ea43ed481d551c0b43ed866d73ebacd0da04ee` | 15541 | 913994 | 867097 | 343641209 |
| order one submit | `b7683072f3f85b4a072e38a65b82c7b45c546703d8b9d999a73c354df62bd348` | 4368 | 756911 | 2226789 | 879912277 |
| order one settle | `bf8d4c319b2be10c749ddf2c2e9921de8c2db75f5ba46ee512876ad67b5adb39` | 3810 | 659125 | 1357119 | 560157684 |
| order two submit | `56c91dd23dcc6cc4201dbed55cb2461379dcd17c831daa84ae2bfae8df869bd6` | 4415 | 762275 | 2268161 | 892523582 |
| order two revoke | `885ca7ad7a9d00c5efdf7daadd1af8f636866e6b7b09f022f37176920a8b1858` | 15612 | 897088 | 636280 | 250556602 |
| order two cancel | `4f27e14252edcb4286fd79fd749ff0174185dd0306c7b3f3a4d98652243367e2` | 3752 | 650919 | 1283546 | 540618927 |
| create | `d7bbb76ea48d1081fc559e19dbc52dd60622c64f54d225d50462788fdfd2065a` | 15504 | 892498 | 647359 | 243937730 |
| vault reference | `eb1eb8baaf50687029ccc58dd131df2e4d272dbe26ff7049efb7e010ced4401d` | 14792 | 806229 | 0 | 0 |
| test token mint | `4e6ec44f87477a772e5aa78a030b43f1bcd033461df4ccc838c1719a831e0cda` | 425 | 174081 | 0 | 0 |
| trade oracle publish | `61a43dd05f9aad3103829ee14f78ab78b6f854e4f32512e4ce9bf45d98fb5b20` | 3721 | 342968 | 281820 | 105433000 |
| trade configure | `a0c793dcac7e9cb7e5048909b7c3e72fb9c02b4784d0221905572cec5bf4807e` | 15489 | 906998 | 811715 | 322667919 |
| trade deposit | `d0c3a78baf60028cdd58cfecfafbd4afeb113b64ad5100a4d76aa754947529cf` | 15454 | 894282 | 690316 | 264822241 |
| trade register | `1f7dba41d109fb63df87a473c64024d7c307fe7d686a453bd94381ec210be715` | 15541 | 913994 | 867097 | 343641209 |
| order one submit | `3c3452440444a8788523e1e1867796386049facbabb9f59bf2f32b787f4890c1` | 4368 | 756679 | 2224819 | 878269760 |
| SIMULATED DEX settle | `520dd112c9c78c6ddd9f61a8b047611d98cc0a8830009429df2e321fbd58a0c3` | 3911 | 676933 | 1504384 | 627663204 |
| order two submit | `04471dbe90fb52e23bc54ebdf62bb73e14c1c52b2c09858ae12dcb701bfcbcba` | 4415 | 763528 | 2284009 | 897216334 |
| order two revoke | `fa475223d862e6ed65055bc373d38f13adb1ac8eee5317c03fd87ab663be2d5d` | 15612 | 897714 | 644204 | 252902978 |
| order two cancel | `11cef8cbd9d7c6428fa629b435cb65357077e3861cf97d34fa3325096d08dad2` | 3752 | 651545 | 1291470 | 542965303 |
| settings launch | `334ee3e5c69c1eafed1f9511615797f1584888dbb5e7b7eec02fddf1192e1802` | 3285 | 310237 | 122737 | 44845068 |
| gift create | `c7451db6bdadba87fcf72d519a3af3a493454e93d3c981982f14ed223ec8434a` | 1064 | 205075 | 34914 | 11964079 |
| pause propose | `10a4d91c62efff6e980c42af7046755dda06eee78eae064f0c9416a4a787fa38` | 3305 | 312339 | 135537 | 51552537 |
| pause apply | `b959205db4d40cf6706148d71eaf671fe8c2071a3b8bde7e5385eae5d9a3945e` | 3282 | 309878 | 118606 | 45004708 |
| unpause propose | `996568c4e1ad3bf60cbc25dcc2621120d0d7e04f1ba8742ac17328876eaf6d98` | 3305 | 312339 | 135537 | 51552537 |
| unpause apply | `13673dbe5c5b5cd12961c98ebcf4e9e18ec8e1382878b21a06548079103c1c24` | 3282 | 309878 | 118606 | 45004708 |
| gift redeem | `ab48ae008d72f31cc83b40b49724c833598208c2c9803e587e51f15c381fb45b` | 2230 | 265273 | 143301 | 48586284 |

Las pruebas de recuperación conservaron la obligación pendiente y devolvieron el delta autorizado al payout. El simulador reconcilió 4 114 682 átomos en el vault y 20 635 318 en el pool. La segunda orden devolvió 4 000 000 lovelace al vault y conservó la carga acumulada de 8 000 000 lovelace y dos operaciones.

## Veredictos

| Destino | Resultado |
| --- | --- |
| Devnet | **GO** para validación controlada del vault y el escrow simulado, incluida la recuperación del dueño. |
| Preprod | **NO-GO**. Parámetros y fondos vivos sin comprobar. Falta evidenciar el perfil de oráculo y adaptador para el despliegue. |
| Mainnet | **NO-GO**. Falta un diseño de ejecución y oráculo de producción y una auditoría independiente del alcance que se desplegaría. |
