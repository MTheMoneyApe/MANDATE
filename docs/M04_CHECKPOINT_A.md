# M04-A · Motor cuantitativo advisory

## Alcance

Base `integration/mandate-release-candidate` en `d85e61a50ada1d1d630a57282210d7d8fc4264a3`. El servicio FastAPI usa NumPy y SciPy. Expone `GET /health`, `POST /v1/proposals` y `POST /v1/backtest`. Las propuestas conservan el contrato HTTP `m04-v1` del frontend y el `RebalanceIntent` de Vault ABI v3. El servidor entrega datos advisory para revisión. No contiene rutas de firma o envío de transacciones ni modifica validadores.

## Fuente y autenticación

El cliente existente envía `vaultId`, `vaultRef`, `threadNftUnit`, `expectedNonce` y `policyVersion`. Sirven para seleccionar y cotejar el estado. No aportan precios, firma, balances ni autorización. El endpoint rechaza propiedades adicionales. El proxy Next.js mantiene la clave HTTP en el servidor.

El operador configura un archivo local para un vault y una clave HMAC-SHA256 independiente de 32 bytes. El formato es una línea con el MAC hexadecimal en minúsculas, un salto de línea y los bytes UTF-8 del JSON de `Snapshot`. El mensaje autenticado es `b"MANDATE_M04_SNAPSHOT_V1\\0" + payload`, donde `\\0` representa un byte nulo. El publicador debe reemplazar el archivo mediante un renombrado atómico. La clave HMAC se comparte exclusivamente entre ese publicador y el servicio. No usar la clave de acceso HTTP para esa función. [Esquema de snapshot](../services/quant-engine/quant_engine/models.py)

El operador del publicador debe verificar las referencias vivas, Thread NFT, UTxO del vault, datum v3, nonce, política, agente, Oracle NFT, identidad del script y publicador, balances, par y cotizaciones antes de atestar. El motor autentica el archivo, valida su estructura y coteja el vínculo exacto con la solicitud. El repo no incluye un indexador que construya ese snapshot desde Cardano. La autenticación HMAC acredita su procedencia dentro de esta frontera de confianza. Una clave HMAC comprometida o un publicador que ateste información falsa invalida esa garantía. El consumidor debe contrastar de nuevo los out-refs con el ledger antes de cualquier planificación posterior.

El snapshot del vault tiene un máximo de 60 segundos. El oráculo además requiere su propia edad máxima. El historial es regular, ordenado y cierra en el mismo timestamp y precio racional que el oráculo publicado. Sin archivo autenticado, con menos de 30 observaciones, ante timestamps futuros, obsoletos, una inconsistencia o una anomalía, el resultado es HOLD sin intent. El hold incluye el vínculo de la petición y el motivo.

## Modelo y aritmética

- **Retornos y volatilidad.** Retornos logarítmicos por período sobre series de precios en ADA. ADA vale 1 ADA y el token se convierte mediante el historial autenticado. La media esperada y la varianza usan pesos EWMA normalizados con decaimiento 0,94. La volatilidad es la raíz de la varianza. La covarianza se contrae 20 % hacia su diagonal y añade un ridge de `1e-10`. Cada estimación comparte numerario y cadencia.
- **Anomalías.** Desviaciones de los retornos del token respecto de la mediana mediante MAD y un umbral de `max(0.05, 8 × 1.4826 × MAD)`. Un outlier observado produce HOLD.
- **Optimización.** SciPy minimiza `2 × varianza − retorno esperado + coste proporcional` sobre una sola dirección aprobada por el oráculo. Se descarta el desplazamiento si empeora la cartera sin operación. El modelo usa coma flotante para estimar y elegir tamaño. Los importes de ledger se calculan con enteros y fracciones, sin truncar el vector de mínimo.
- **Clipping y coste.** El débito respeta inventario de oferta, mínimo ADA, tope absoluto, máximo relativo al inventario ofertado, presupuesto diario, número de operaciones, cooldown y agente vigente. El calendario usa días UTC. La oferta y el crédito conservador se recalculan tras recortar. Se cobran el coste fijo y la comisión proporcional redondeada hacia arriba en lovelace. El beneficio se reevalúa con el débito real, el crédito al mínimo, el diferencial esperado y el cambio en riesgo. Un neto no positivo produce HOLD.
- **Intent v3.** `min_out_atoms` aplica el techo de la tasa racional en unidades atómicas con los decimales y el slippage de la política. El vector 120 tADA × 163/250 × 0,99 da 77 457 600 átomos. El intent fija UTxO del vault, nonce, versión de política, Oracle UTxO, secuencia, dirección, importes y plazos. El envelope también fija el Thread NFT. La expiración está acotada por la vigencia del agente, frescura, día UTC y límites de la política.
- **Walk-forward.** Fixture sintético ADA/USDM etiquetado y sin datos de mercado. En cada observación se entrena sobre las últimas 30 disponibles hasta ese instante, se decide con los datos del momento y se conserva la posición hasta la siguiente valoración. Se aplican costes en lovelace y cantidades atómicas, banda de drift y saldo sin apalancamiento. Se informa rotación, rebalanceos, fees y PnL. La rentabilidad del fixture sirve como prueba determinista.

## Ejecución local y Railway

Desde `services/quant-engine`:

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements-dev.txt
pip check
python -m pytest -q
python -m compileall -q quant_engine tests
uvicorn quant_engine.main:app --host 127.0.0.1 --port 8000
```

Consultar `curl -fsS http://127.0.0.1:8000/health`. Para probar el proxy, configurar `MANDATE_QUANT_API_URL=http://127.0.0.1:8000` en el servidor de Next.js y usar `just frontend` desde la raíz en otra terminal. Si se configura autorización, ambas aplicaciones usan el mismo `MANDATE_QUANT_API_KEY` en sus entornos privados. `/health` es público y apto para la comprobación de Railway. Los endpoints POST requieren `x-api-key` cuando se configura la clave. Los ejemplos de configuración no contienen valores secretos.

El Dockerfile ejecuta como usuario no root. Railway debe usar `services/quant-engine` como directorio raíz, el Dockerfile incluido y un archivo de snapshot provisionado por el operador. `PORT` lo asigna el entorno. En este Cloud fue necesario proporcionar la CA de confianza al build con `--secret id=pip_ca,src=/etc/ssl/certs/ca-certificates.crt`. Así se mantiene la verificación TLS y la CA no se guarda en la imagen. [Configuración del servicio](../services/quant-engine/.env.example)

## Evidencia

| Verificación | Resultado |
| --- | --- |
| Python 3.12.14, `pip check` | Salida 0. No broken requirements found. |
| `python -m pytest -q` | Salida 0. 11 pruebas. Starlette avisó de una deprecación de AnyIO en su cliente de pruebas. |
| `python -m compileall -q quant_engine tests` | Salida 0. |
| HTTP real en Uvicorn y proxy Next.js | Los tres endpoints respondieron 200. Un snapshot firmado de 40 observaciones dio PROPOSE acotado a 4 000 000 lovelace. Atestación manipulada y datos vencidos dieron HOLD. La llamada directa sin la clave HTTP requerida devolvió 401. |
| Cliente existente `HttpQuantEngineClient` | Recibió y validó el intent wire por el proxy con `LIVE PROPOSE` y cero errores. |
| Backtest HTTP ADA/USDM, 90 observaciones | Fixture sintético, 1 rebalanceo, rotación 9 950 bps, fees 498 505 lovelace. |
| Frontend | Lint, typecheck y build con salida 0. 58/58 pruebas. |
| Contenedor | Build con CA autorizada y `/health` probado localmente. |

GO para revisión del servicio advisory y sus fixtures. La operación con snapshots de mercado y vaults reales depende de provisionar y validar el publicador. Preprod y Mainnet conservan los bloqueos del release candidate. No hubo merge ni despliegue.
