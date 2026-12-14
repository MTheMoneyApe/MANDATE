# M11-G.1 · Activos y oráculos de Preprod

**ORACLE_SOURCE_BLOCKED** · Revisión documental de Cloud del 2026-12-13 UTC sobre `d8be2b5e997847e779dd65ece7762956cd05b8aa`. Ningún par seleccionado. El proxy devolvió CONNECT 403 para Koios Preprod (/api/v1/tip), preprod.minswap.org y docs.charli3.io/llms.txt. Se consultaron repositorios públicos. Sin credenciales Demeter en Cloud. No se repitió M11-F.

## Identidad de activos

[Registro CIP-26 de varias testnets](https://github.com/input-output-hk/metadata-registry-testnet/tree/ecf7818b25c946c4413450a72ef4d98bf89aa78d/registry). El archivo de cada unidad es policy + nombre hex + `.json`. La URL es una declaración del registro. Falta autenticar emisor, red específica, firmas y vínculo de la política con el emisor.

| Candidato | Policy ID | Nombre hex | Decimales | Evidencia y confianza |
|---|---|---|---|---|
| tADA | vacío | vacío | 6 | Alta para identidad nativa, lovelace |
| tUSDM | `16a55b2a349361ff88c03788f93e1e966e5d689605d044fef722ddde` | `0014df10745553444d` | 6 declarados | moneta.global, baja. Conservar prefijo CIP-67 y contrastar referencia CIP-68 |
| USDM | `ba44861dfd9cd0909073185366db41bc8f91ddd08a700bc2609127f1` | `5553444d` | 6 declarados | moneta.global, baja |
| USDM | `d4fece6b39f7cd78a3f036b2ae6508c13524b863922da80f68dd9ab7` | `5553444d` | 6 declarados | Plastiks, descartar por identidad distinta |
| C3 y SHEN | desconocidos | desconocidos | desconocidos | Sin unidad de Preprod autenticada |

El registro también contiene una entrada descrita como dummy con asunto de longitud incompatible. Ninguna entrada demuestra actividad o respaldo en USD. Para **cada** fila faltan pool, out-ref, bloque, hora de última operación, reservas, liquidez, distribución de LP, volumen y corroboración de precio. Desconocido no implica cero.

## Minswap V2

[Scripts Preprod](https://github.com/minswap/minswap-dex-v2/blob/c3293ad435792ba502f5a2b1691c6736e5f167e6/deployed/preprod/script.json), [referencias](https://github.com/minswap/minswap-dex-v2/blob/c3293ad435792ba502f5a2b1691c6736e5f167e6/deployed/preprod/references.json) y [SDK 0.5.0](https://www.npmjs.com/package/@minswap/sdk/v/0.5.0) concuerdan en el script de pool `d6ba9b7509eac866288ff5072d2a18205ac56f744bc82dcd808cb8fe` y política de autenticación `d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b`. Nombre MSP `4d5350`. Confianza alta en la configuración publicada. La referencia de script `9f30b1c3948a009ceebda32d0b1d25699674b2eaf8b91ef029a43bfc1073ce28#0` no acredita un pool vivo. MSP identifica pools y queda excluido del par.

Exigir credencial de pago de script exacta, un MSP por salida, datum inline y LP derivado del par según SDK. En PoolV2.Datum los índices 1 y 2 contienen activos, 3 liquidez total, 4 y 5 reservas, 6 y 7 comisiones direccionales, 8 reparto y 9 modo dinámico. Conciliar con el valor, depósitos, LP y excedentes. Nunca cotizar desde el saldo bruto.

Con reservas positivas x e y en átomos de oferta y demanda, el spot indicativo en unidades completas es `y·10^dx / (x·10^dy)`. Reducir por MCD. Para entrada q positiva y tarifa comprobada f/b fija, calcular `z=floor(y·q·(b-f)/(x·b+q·(b-f)))` e impacto efectivo `(q·y-z·x)/(q·y)`. Rechazar tarifa desconocida o dinámica sin reconstrucción. Medir participación de reservas por pool sobre el total del mismo par, concentración de LP y volumen por activo de swaps confirmados en las últimas 24 h. Seguir transiciones, excluyendo donaciones y cambios de liquidez. Comparar profundidad, cambios bruscos, antigüedad y precio con otro mercado independiente del mismo instrumento. Sin muestras ni umbrales aprobados, ningún cálculo numérico es defendible.

## Charli3

[Catálogo anterior](https://github.com/Charli3-Official/datum-demo-v3/blob/cf1796c1935463dfaafe36be06a8fb9e708fa846/preprod-c3-networks.yaml) y [revisión posterior](https://github.com/Charli3-Official/datum-demo-v3/blob/1c7d3ec2bffe63791bc253d2b968e791c7d04658/preprod-c3-networks.yaml). ADA-CHARLI3 es la pista para ADA/C3. La segunda lista conserva ADA-CHARLI3, cambia ADA-USD y omite SHEN-USD y USDM-USD. También lista USDM-ADA. No inferir retirada ni actividad.

| Feed | Política | Nombre hex | Dirección oficial publicada | Estado |
|---|---|---|---|---|
| ADA-CHARLI3 legacy | `5e4a2431a465a00dc5d8181aaff63959bb235d97013e7acb50b55bc4` | `4f7261636c6546656564` | `addr_test1wr64gtafm8rpkndue4ck2nx95u4flhwf643l2qmg9emjajg2ww0nj` | UNVERIFIED |
| ADA-USD legacy | `1116903479e7320b8e4592207aaebf627898267fcd80e2d9646cbf07` | `4f7261636c6546656564` | `addr_test1wzn5ee2qaqvly3hx7e0nk3vhm240n5muq3plhjcnvx9ppjgf62u6a` | UNVERIFIED |
| SHEN-USD legacy | `2b556df9f37c04ef31b8f7f581c4e48174adcf5041e8e52497d81556` | `4f7261636c6546656564` | `addr_test1wqlcn3pks3xdptxjw9pqrqtcx6ev694sstsruw3phd57ttg0lh0zq` | UNVERIFIED |
| USDM-USD legacy | `424f268a65632944ddfe17967208178082058cbe9044f53aee28697d` | `4f7261636c6546656564` | `addr_test1wr0q3fr83cr0zv4gfdvzcquqzy242hgmvt7ey2d938rtwugyc76x9` | UNVERIFIED |
| ADA-USD ODV | `886dcb2363e160c944e63cf544ce6f6265b22ef7c4e2478dd975078e` | `43334153` | `addr_test1wq3pacs7jcrlwehpuy3ryj8kwvsqzjp9z6dpmx8txnr0vkq6vqeuu` | UNVERIFIED |
| USDM-ADA ODV | `fcc738fa9ae006bc8de82385ff3457a2817ccc4eaa5ce53a61334674` | `43334153` | `addr_test1wq3pacs7jcrlwehpuy3ryj8kwvsqzjp9z6dpmx8txnr0vkq6vqeuu` | UNVERIFIED |

[Decodificador](https://github.com/Charli3-Official/datum-demo-v3/blob/1c7d3ec2bffe63791bc253d2b968e791c7d04658/network_feed_demo/datums.py) y [lector](https://github.com/Charli3-Official/datum-demo-v3/blob/1c7d3ec2bffe63791bc253d2b968e791c7d04658/network_feed_demo/charli3_network_info_reader.py). Para todas las filas la confianza es documental. Faltan UTxO actual, bloque, instante de observación, expiración, frescura, numerador y precio verificable. Publicador nominal Charli3. Operadores efectivos, quórum, orígenes económicos y configuración vigente sin comprobar. Contrastar dirección y política, OracleFeed y AggState en legacy, estado agregado C3AS y configuración C3CS en ODV. C3AS puede tener múltiples salidas y estados vacíos. Descartar vacíos y resolver la última observación válida sin ambigüedad.

El lector interpreta CBOR Plutus GenericData(0) → PriceData(2) → mapa entero con 0 precio P, 1 creación y 2 caducidad en ms UTC. Escala del ejemplo P/1000000. Verificar orientación y escala del instrumento antes de atribuir unidades. USD es referencia fiat. Ni dividir ADA/USD entre USDM/USD ni invertir USDM/ADA acredita el valor de una unidad concreta en un pool Preprod. Dos proveedores del mismo bloque corroboran cadena únicamente.

## Compatibilidad y decisión

Sin consumo directo por Vault ABI v3. Falta el NFT MANDATE_ORACLE_V1 de la política parametrizada por seed y updater, script propio y datum inline con par exacto, decimales, secuencia y racional positivo reducido (ambos términos ≤ 10^18). La vía mínima futura sería un adaptador externo revisado que verifique procedencia y corroboración, preserve el instante y presente unidades completas de ask por offer al updater autorizado. Esto mantiene la confianza en el updater. Verificación directa de Charli3 requeriría rediseño y revisión on-chain aparte.

Exigir observación original alineada a segundo y al inicio del mint, límite superior exclusivo a 60 slots, sin redondear ni renovar. Rechazar futuro, caducidad y cualquier incumplimiento de `observed_at_ms <= start`, `end - 1 - observed_at_ms <= max_oracle_age_ms` o intervalo máximo. Ver [M11-G](M11_DEPLOYMENT_READINESS.md). NO-GO para feed, Minswap, firma, envío, Preprod y Mainnet. Solo SIMULATED DEX.

## Lectura WSL2

Desde la raíz de la revisión G.1, ejecutar el bloque Python con Python 3 y curl nativo (≥ 7.55). HTTP_NNN indica respuesta HTTP, TRANSPORT indica fallo de curl. Sin redirecciones ni reintentos. Solo GET a Demeter Preprod, clave local oculta. La salida contiene líneas JSON de evidencia pública parcial. Conservarlas fuera del repositorio. El muestreo limita direcciones MSP a diez y salidas a cien por dirección. Un 404, truncamiento, cambio de tip o dato ausente exige nueva revisión. No demuestra ausencia de mercado. Los resultados requieren las comprobaciones anteriores, contraste independiente y reconstrucción histórica de swaps. No alimentar el mint con esta salida.

```python
import getpass, json, pathlib, re, subprocess, time, warnings

doc = pathlib.Path("docs/M11_PREPROD_ASSET_ORACLE_DISCOVERY.md").read_text()
feeds = re.findall(r"\| ([A-Z0-9-]+ (?:legacy|ODV)) \| `([a-f0-9]{56})` \| `([a-f0-9]+)` \| `(addr_test1[a-z0-9]+)`", doc)
tokens = re.findall(r"\| t?USDM \| `([a-f0-9]{56})` \| `([a-f0-9]+)`", doc)
if len(feeds) != 6 or len(tokens) != 3:
    raise SystemExit("CATALOG_BLOCKED")
with warnings.catch_warnings():
    warnings.simplefilter("error", getpass.GetPassWarning)
    try:
        key = getpass.getpass("Demeter Blockfrost key: ")
    except getpass.GetPassWarning:
        raise SystemExit("TTY_REQUIRED") from None
if not re.fullmatch(r"[!-~]+", key):
    raise SystemExit("KEY_FORMAT")

def get(path):
    time.sleep(1.1)
    url = "https://cardano-preprod.blockfrost-m1.dmtr.host/api/v0"+path
    try:
        result = subprocess.run(
            ["curl", "-q", "--silent", "--proto", "=https", "--request", "GET",
             "--max-time", "20", "--max-redirs", "0", "--retry", "0",
             "--header", "@-", "--write-out", r"\n%{http_code}", "--url", url],
            input=("dmtr-api-key: "+key+"\n").encode("ascii"),
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=22, env={"PATH": "/usr/bin:/bin"}, shell=False)
    except (OSError, subprocess.SubprocessError):
        raise SystemExit("TRANSPORT_FAILED") from None
    if result.returncode:
        raise SystemExit(f"TRANSPORT_CURL_{result.returncode}")
    body, sep, status = result.stdout.rpartition(b"\n")
    if not sep or not re.fullmatch(rb"[1-5][0-9]{2}", status):
        raise SystemExit("TRANSPORT_STATUS")
    if status == b"404":
        data = None
    elif status != b"200":
        raise SystemExit("HTTP_"+status.decode("ascii"))
    else:
        try:
            data = json.loads(body)
        except (ValueError, RecursionError):
            raise SystemExit("READ_BLOCKED") from None
    line = json.dumps([path,data])
    if key in line or json.dumps(key)[1:-1] in line:
        raise SystemExit("RESPONSE_BLOCKED")
    print(line, flush=True)
    return data

def tip():
    block = get("/blocks/latest")
    if not block or not 0 <= time.time()-block["time"] <= 300:
        raise SystemExit("TIP_BLOCKED")

def inspect(address,unit):
    if not re.fullmatch("addr_test1[a-z0-9]+",address):
        raise SystemExit("ADDRESS_BLOCKED")
    rows = get(f"/addresses/{address}/utxos/{unit}?count=100&order=desc") or []
    if len(rows)==100:
        print('["TRUNCATED"]')
    for u in rows:
        if not u.get("inline_datum") or not re.fullmatch("[a-f0-9]{64}",u.get("data_hash") or ""):
            continue
        get("/scripts/datum/"+u["data_hash"])
        if re.fullmatch("[a-f0-9]{64}",u.get("block") or ""):
            get("/blocks/"+u["block"])

if (get("/genesis") or {}).get("network_magic") != 1:
    raise SystemExit("NETWORK_BLOCKED")
tip()
for label,p,n,a in feeds:
    inspect(a,p+n)
for p,n in tokens[:2]:
    get("/assets/"+p+n)
msp = "d6aae2059baee188f74917493cf7637e679cd219bdfbbf4dcbeb1d0b4d5350"
for holder in (get("/assets/"+msp+"/addresses?count=10") or []):
    inspect(holder["address"],msp)
tip()
```

Para guardar la muestra desde WSL2 con terminal interactiva y Python 3, usar únicamente tras revisar el bloque anterior.

```bash
set +x
umask 077
out=$(mktemp -d "$HOME/mandate-discovery.XXXXXX") || exit 1
sed -n '/^```python$/,/^```$/p' docs/M11_PREPROD_ASSET_ORACLE_DISCOVERY.md | sed '1d;$d' > "$out/read.py"
python3 "$out/read.py" > "$out/sample.jsonl" && sha256sum "$out/sample.jsonl"
printf '%s\n' "$out"
```
