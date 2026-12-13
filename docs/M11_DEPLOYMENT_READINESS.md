# M11-G · Preparación de autorización para Cardano Preprod

**Decisión: NO-GO.** Este documento prepara una revisión futura. No autoriza firmas, envíos ni cambios de infraestructura. Un dato ausente, contradictorio o caducado bloquea el paso correspondiente y todos sus dependientes. Mainnet, Minswap y ejecución pública siguen bloqueados. El adaptador es **SIMULATED DEX**.

## Qué quedó probado

El operador comunicó el resultado del verificador M11-F en WSL2 nativo con código `c6bc336ea9d46cad0c47e779d83cc9f2b5727b94` y artefactos M11-E de `65f82c4bfb407763dc37c55a624138c3d4c833b1`. Obtuvo 22/22 SHA-256, 5/5 CBOR, una clave única y 106 bytes adicionales por cuerpo, 2 624 630 lovelace en comisiones, excedente cero en cada caso y máximo 15 524 de 16 384 bytes. Registró `M11F_EXIT_CODE=0`, `currentValidityChecked=false`, `signingAllowed=false` y `SYNTHETIC-UNSIGNED-ONLY`. Cierre económico histórico únicamente. Nunca firmar, enviar, retimestampiar ni promover estos archivos. Conservarlos intactos.

Cloud no accedió a esa carpeta ni repitió la auditoría histórica. Las regresiones locales usan fixtures. La evidencia histórica no confirma saldos, disponibilidad de entradas, precios, parámetros ni validez actuales. No hay despliegue confirmado.

## Oráculo · ORACLE_SOURCE_BLOCKED

Solo se conoce una de las dos identidades. El protocolo exige exactamente una pata ADA. En Preprod tADA usa `policy=""`, `name=""`, unidad de saldo `lovelace`, seis decimales. No hay segundo activo, orientación concreta, mercado, precio ni hora de observación aprobados. No reutilizar nombres comerciales, pares DEMO, identificadores de Mainnet o precios de producción. Las referencias de despliegue de M03 no prueban liquidez ni un precio. Demeter facilita acceso al ledger. Dos interfaces del mismo operador no proporcionan dos fuentes económicas independientes.

Para levantar el bloqueo, el publicador y un revisor independiente deben conservar y contrastar:

1. Red de origen, definición del instrumento, emisor y política de emisión verificables en Preprod. Registrar el ID de política exacto de 28 bytes y nombre de activo de 0–32 bytes en hex (incluido nombre vacío), sin colisión con los scripts de MANDATE. Verificar los decimales de 0 a 18 contra metadatos autenticados del emisor ligados a ese ID. El ledger contabiliza enteros y no demuestra por sí solo la escala.
2. Fijar `offer` y `ask` explícitamente antes de derivar los datums. El precio N/D expresa unidades completas de ask por una de offer. N y D positivos, coprimos, hasta 10^18 cada uno. Cotización atómica anterior al redondeo: `offerAtoms × N × 10^askDecimals / (D × 10^offerDecimals)`. Para min_out aplicar el factor de slippage de la política y redondear hacia arriba una sola vez. Rechazar inversiones y escalas no verificadas.
3. Identificar fuente y método reproducible, mercado y par, instante original UTC, intervalo de muestreo, volumen, liquidez y criterios de rechazo de manipulación o divergencia acordados antes de observar. Archivar evidencia primaria firmada o estado verificable con bloque, slot, out-ref, script, activo de autenticación del pool, datum, reservas y hash del material. Sin mercado auténtico documentado, detener. Un feed de prueba tampoco demuestra valor económico fuera de Preprod.
4. El revisor obtiene la evidencia por una vía independiente, comprueba cadena canónica, identidades, profundidad y procedencia, reproduce el cálculo sin flotantes y contrasta otra observación independiente del mismo par. Documentar resultado y discrepancias. Sin corroboración o umbrales aprobados, detener. Ni HMAC del Quant Engine ni una firma del publicador demuestran la exactitud del mercado.
5. Contrastar la clave pública de pago del publicador con la seed, updater y script parametrizado. El Oracle NFT usa la política de ese script y el nombre de bytes UTF-8 `MANDATE_ORACLE_V1`. El mint requiere al updater y secuencia 0. Cada actualización requiere el mismo updater, secuencia anterior + 1, hora estrictamente creciente e idéntico par y escalas. Compromiso o pérdida del updater: suspender consumo y delegación, revisar migración de política y feed. No asumir rotación en el mismo script.
6. La hora auténtica en ms debe coincidir con el inicio de slot y el límite inferior del feed. El formato M11 exige segundos UTC enteros. Si la fuente no lo permite, detener sin truncar ni sustituir. Para consumo exigir `observed_at_ms <= start` y `end - 1 - observed_at_ms <= max_oracle_age_ms` además de intervalo finito dentro de `max_validity_ms`. Verificar NFT único, referencia exacta, script, updater, datum inline y secuencia. El perfil M11 mantiene 60 slots aunque el contrato del feed permita un intervalo mayor.

Fuentes de implementación: [reglas de precio](../on-chain/lib/vault/oracle.ak), [feed](../on-chain/validators/oracle_feed.ak), [creación](../on-chain/validators/vault.ak) y [datums iniciales](../off-chain/scripts/preprod-mint-data.ts). El generador comprueba estructura y límites. No autentica la procedencia. La simple ausencia de la marca sintética no satisface este gate.

## Checklist previa por candidato nuevo

Todas las casillas requieren evidencia independiente. No arrastrar aprobaciones de otro hash.

- [ ] **Identidad.** Checkout limpio, commit aprobado, ABI Vault v3 y SHA-256 del blueprint `a0cc601553490b6afd3d06a63adb1c2fa12c0731385a74b646d3de972f33e5ef`. Exclusivamente génesis Preprod magic 1. Comprobar reloj UTC, slot y bloque reciente, contrastar hash y slot de Ogmios con la cadena indexada. Detener por divergencia, retraso o indisponibilidad. Mantener los límites del preflight y la interfaz.
- [ ] **Parámetros.** Leer época actual, versión, modelos de coste ordenados, precios, coeficientes de fee, min-ADA por byte, límites de tamaño, valor, memoria, CPU y colateral. Revalidar al final y ante cambio de época. No usar la época 331 como configuración.
- [ ] **Reservas.** Inicialmente siete out-refs distintos y no gastados, solo ADA, sin datum ni script. Dos del propietario (seed y colateral Vault), dos del publicador (seed y colateral Oracle) y tres de financiación de referencias. Comprobar hash, índice, valor y dirección completa en dos lecturas. Exclusión de gastos concurrentes. Tras un gasto aplicar la conciliación de la sección siguiente.
- [ ] **Roles.** Propietario y publicador con credenciales distintas y control local separado. Revisar financiador, cambio, custodio de referencias distinto del financiador, payout inmutable y credenciales de stake. Documentar control y recuperación del custodio. El custodio recibe referencias y no es un firmante extra por ese hecho.
- [ ] **Origen y contenido.** Gate del oráculo aprobado. Nuevo directorio y nuevos cuerpos. Recalcular scripts parametrizados, direcciones y políticas desde el blueprint y las seeds. Contrastar nombres y unidades completas de ambos NFT, destinos y cantidades, dato del feed y política del Vault, adaptador, límites y payout. Vault inicial Idle sin agente, versión de política y nonce cero, contadores cero, día UTC del inicio y sin última ejecución. Rechazar salidas o acuñaciones extra.
- [ ] **Economía.** Evaluar cada mint y su CBOR final con Ogmios. Contrastar redeemer, ExUnits, límites y presupuesto codificado. Aplicar [M11-F](M11_WITNESS_FEES.md) a cada candidato nuevo con parámetros vivos, sin usar el CLI histórico. Confirmar un testigo de pago único, hash del cuerpo, tamaño exacto y margen adicional de 128 bytes sobre el unsigned. Conciliar entradas, comisión mínima con un solo redondeo superior, min-ADA de cada salida, cambio íntegro al pagador, colateral suficiente y retorno. No suponer margen de fee. Un cambio de cuerpo o testigos invalida la revisión.
- [ ] **Wallet local.** Verificar en entorno aislado que cada dispositivo y cuenta admiten el formato Conway, scripts V3, datum inline, revisión de salidas, cambio y colateral, sin exportar material secreto. Exigir capacidad de mantener los bytes del cuerpo y el formato de testigos revisado. Una wallet que reconstruya el cuerpo, añada claves o no permita revisar su contenido queda excluida.
- [ ] **Autorización separada.** Registrar responsable y revisor, red, versión, hash exacto de cada cuerpo, rol, inputs, outputs, comisiones, máximo de colateral, evidencia del precio, intervalo y hora límite. Requerir aprobación explícita para la fase y cuerpo concretos antes de cualquier firma y autorización de envío independiente tras verificar el sobre final. Nunca inferir consentimiento de un PASS de CI. Nada de esto se ha autorizado aquí.

## Secuencia propuesta y recuperación

Las tres publicaciones son independientes entre sí. Los mints llevan scripts adjuntos y no consumen esas referencias. El Vault depende de la identidad del feed en su política, no de gastar el output del mint Oracle. El orden siguiente es operativo y queda bloqueado hasta revisar el mecanismo por fases.

1. Revisar cada publicación por separado (Vault, Oracle, Escrow), su financiación, custodio y script V3. Cada una tiene 300 slots desde el límite inferior. Tras una confirmación registrar el índice real, nunca asumir índice cero. Verificar el script y la salida aún no gastada.
2. Tras confirmar las referencias, preparar el Oracle con una observación auténtica nueva. Verificar la seed y el updater. El intervalo de mint es [lower, lower + 60), con upper excluido. Debe quedar tiempo suficiente para revisión humana, wallet e inclusión. Si no alcanza, abortar.
3. Confirmar el Oracle y revisar su estado y frescura antes del Vault. Preparar un candidato Vault independiente con ventana de 60 slots y día UTC correctos. Si el feed envejece, detener hasta contar con una actualización auténtica revisada por separado. Nunca recrear el Oracle con una seed gastada ni retocar su hora.
4. Confirmar el Vault y reconciliar todos los outputs y fondos antes de emitir un registro confirmado. Mantener delegación desactivada.

**Limitación operativa actual.** El wrapper genera los cinco cuerpos juntos desde una hora común, requiere las siete reservas intactas y revalida el conjunto completo. No permite reanudar después de consumir una reserva. No esperar confirmaciones y reutilizar el lote caducado. Antes de ejecutar la secuencia se necesita un procedimiento revisado por fases, que preserve los controles y pruebe tanto salidas ya confirmadas como reservas pendientes. No se implementó en M11-G.

**Confirmación.** Definir y aprobar previamente la profundidad de confirmación de Preprod y el criterio de rollback. Sin ese acuerdo no avanzar. Exigir inclusión válida en bloque canónico, altura y profundidad acordadas, hash de bloque, slot, ID de cuerpo, índices y salidas observados por dos vistas concordantes, sin rollback. Una respuesta del proveedor o presencia en mempool no basta. Releer antes del paso siguiente.

**Interrupciones.** Ante resultado incierto, congelar las entradas, investigar el ID y los out-refs originales, esperar resolución de vigencia y comprobar cadena y mempool antes de considerar un reemplazo. Si caduca, descartar el candidato, registrar el motivo y exigir nuevos datos y revisión explícita. Si hay fallo de fase 2, reconciliar colateral consumido y retorno antes de reservar de nuevo. Si hay rollback, retirar el estado confirmado y bloquear descendientes. Conservar publicaciones válidas y evitar duplicarlas. Cambiar seed o updater puede cambiar políticas, direcciones, NFT y referencias. Recalcular dependencias y retirar candidatos incompatibles. No asumir recuperación automática del feed o de activos externos.

**Registro.** Separar borrador, candidato unsigned, pendiente, confirmado y revertido. Por rol registrar red, commit, blueprint, script y hash, policy ID, unidad, dirección, txId, índice, bloque, slot, profundidad, datum, valor y conciliación. Conservar eventos previos sin sobrescribirlos. Distinguir el out-ref de publicación del UTxO de estado actual. No promover `deployment-registry.json` (unverified) ni `candidate-registry.json` (unsigned-unconfirmed). Un ID candidato no acredita inclusión.

## Compatibilidad del frontend y wallets

Revisión estática sin fusión de [#23](https://github.com/MTheMoneyApe/MANDATE/pull/23) en `7476d09707f2102690623171f7f73c174f7523a5` y [#24](https://github.com/MTheMoneyApe/MANDATE/pull/24) en `c6bc336ea9d46cad0c47e779d83cc9f2b5727b94`. Base común `3e1c30e7c60b162d28f159b4d753d903fbd27bd5`. El único archivo común de los diffs es `docs/M11_PREPROD_REMOTE.md`. Ambos añaden secciones tras la línea 96 de la base. Resolver la posible colisión preservando las instrucciones web y de diagnóstico. No se comprobó una compilación combinada.

La integración CIP-30 de #23 lee direcciones, balances y UTxOs sin exportar claves. Los métodos opcionales de firma no se invocan. La comprobación de una wallet compara la primera salida declarada con hasta 100 salidas de su dirección, sin probar posesión de clave ni capacidad para los tres roles. El ID de red 0 no distingue testnets. La ruta de preparación admite únicamente Yaci local habilitado explícitamente. No hay un flujo de autorización y firma de despliegue probado para financiador de referencias, publicador y propietario. La compatibilidad con sus dispositivos locales queda pendiente. Mantener `MANDATE_ENABLE_YACI_PREPARE` desactivado en la web pública.

El lector de #23 espera `CARDANO_PROVIDER_TYPE=demeter`, `DEMETER_BLOCKFROST_API_KEY` y `DEMETER_BLOCKFROST_HEADER` (dmtr-api-key o project_id) solo en servidor. La clave de Ogmios pertenece al evaluador del preflight. No exponer claves al navegador. No se modificó ningún entorno. Mantener vacío `MANDATE_PREPROD_DEPLOYMENT_JSON` hasta confirmación independiente. El manifiesto de lectura requiere una proyección plana de un registro confirmado:

| Campo web | Comprobación antes de proyectar |
|---|---|
| network | preprod con génesis magic 1 |
| abiVersion | abi.vault igual a 3 |
| vaultScriptAddress | vault.address y credencial del script comprobada contra el ledger |
| threadNftPolicyId | vault.policyId de 56 caracteres hex |
| threadNftName | sufijo de vault.unit de 64 caracteres hex después de comprobar el prefijo exacto de policy ID y el nombre derivado de la seed |

Exigir cantidad uno y salida única con datum inline. El lector devuelve solo una proyección Idle (referencia, nonce y versión de política) con exactamente un candidato y menos de 100 resultados. Mantiene `deploymentVerified=false`. No cubre PendingRebalance, una cartera completa ni la aprobación del despliegue. Su tip admite como máximo 180 s de antigüedad, frente a 300 s en el preflight. No equiparar LIVE de red con publicación ni con datos de mercado auténticos.

## Regresión de Cloud

En la rama de #24, sin leer la evidencia original ni ejecutar el preflight remoto, todos estos comandos devolvieron 0:

- `just build` y verificación SHA-256 del blueprint.
- `just test-on-chain` con 134 checks, 0 errores y 0 warnings.
- `npm --prefix off-chain run typecheck`.
- `off-chain/node_modules/.bin/tsc --noEmit --strict --skipLibCheck --target es2022 --module nodenext --typeRoots off-chain/node_modules/@types off-chain/scripts/remote-preprod.ts off-chain/scripts/verify-historical.ts off-chain/src/remote*.test.ts`.
- `bash -n scripts/m11-preprod-remote.sh`.
- `INDEXER_URL='' CARDANO_INIT_REQUIRE_DEVNET='' npm --prefix off-chain test` con 41 aprobadas y 6 Yaci omitidas.

GO para la documentación y el cierre histórico. ORACLE_SOURCE_BLOCKED. NO-GO para autorización operativa, firma, envío, despliegue Preprod y Mainnet.
