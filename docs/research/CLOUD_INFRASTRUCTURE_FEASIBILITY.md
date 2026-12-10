# Viabilidad de infraestructura en Codex Cloud

**M01 · GO para compilación, pruebas unitarias y prototipado local.** La línea base compiló Aiken y TypeScript. **M02 · NO-GO para Preprod** hasta que el vault tenga sus propias pruebas E2E y se validen sus operaciones de autorización, revocación y recuperación. Preprod es el destino de una misión posterior. El scaffold versionado conserva `preview`.

## Matriz de entorno

| Componente | Evidencia |
|---|---|
| Node.js / npm / pnpm | v24.22.3 / 11.19.1 / 11.25.0. El scaffold usa npm y pide Node >=22. |
| Aiken / Just | v1.1.24+bacbeb3 / 1.55.1. Binarios Linux x86_64 instalados en `/tmp/m00b/bin`, con SHA-256 cotejado contra los metadatos de los releases oficiales. |
| Docker | CLI y daemon 29.9.2. Socket gestionado `unix:///var/run/docker.sock`. `docker --host=unix:///var/run/docker.sock run --rm hello-world` salió 0 y descargó una imagen comprobada por el motor. |
| Yaci DevKit | CLI npm `@bloxbean/yaci-devkit@0.12.0` instalada en un prefijo temporal. Smoke test y E2E estricto del scaffold pasaron con proxy explícito. El E2E ejecutó las 10 pruebas de Vitest con el devnet activo. |
| Java | OpenJDK 21.0.13 presente. El npm de Yaci suministra además un ejecutable nativo para Linux x64. |
| Red | Acceso restringido. Lectura GitHub por HTTPS, API de GitHub, descargas de releases, dependencias Aiken por GitHub, npm y pull de Docker Hub verificados. El acceso a developers.cardano.org devolvió 403 en el proxy. |
| GitHub Actions | Cero workflows en MANDATE. `GET /repos/MTheMoneyApe/MANDATE/actions/permissions` devolvió 403 para la integración. La configuración efectiva y una ejecución hospedada quedan sin verificar. Upstream ofrece ejemplos de CI, sin evidencia de que se hayan ejecutado en este repositorio. |

## Ejecución reproducible

Los comandos se ejecutaron sobre una copia de `git archive HEAD`, en `/tmp/m00b/baseline`. El build genera `on-chain/plutus.json`, publica el blueprint en `blueprint/plutus.json` y el consumidor construye sus declaraciones TypeScript. Las recetas también pueden generar un lockfile o instalar dependencias. Se requiere un checkout escribible o una copia local de trabajo. En Codex Cloud el cache predeterminado de Aiken produjo `Read-only file system (os error 30)`. `XDG_CACHE_HOME=/tmp/m00b/cache` permitió resolver dependencias y compilar. El npm cache también se ubicó en `/tmp/m00b/npm`.

Antes de iniciar Yaci, reservar los puertos exigidos por las recetas (HTTP 8080 y admin 10000) en una máquina aislada. El script E2E espera bloques nuevos, indexación y un faucet operativo. `CARDANO_INIT_REQUIRE_DEVNET=1` convierte omisiones por entorno en fallos. La receta `dev` escribe endpoints en el `.env` y es persistente. Para CI usar la receta estricta y su teardown.

### Runtime de Yaci en Codex Cloud

Configurar `yaci.cli.home` en una ruta escribible. El descargador nativo necesitó `-Dhttps.proxyHost` y `-Dhttps.proxyPort` derivados de la URL HTTP de proxy que provee la instancia y `-Djavax.net.ssl.trustStore=/etc/ssl/certs/java/cacerts`. Se pasaron las opciones al ejecutable desde un wrapper en un directorio temporal que precedía al binario npm en `PATH`. Este wrapper heredó las demás variables de la instancia. Se mantuvo la verificación TLS.

```sh
# Desde la copia temporal del scaffold, con Aiken, Just y el wrapper en PATH.
XDG_CACHE_HOME=/tmp/m00b/cache HOME=/tmp/m00b/yaci-home \
  CARDANO_INIT_REQUIRE_DEVNET=1 just test-integration
```

El bootstrap en frío descarga artefactos voluminosos. En CI, usar un caché asociado a la versión de Yaci y a las sumas de los releases. El test de pausa y canje incluye dos esperas por el TTL de la propuesta (`PROPOSE_TTL_MS = 180_000`), incluso con `applyDelay = 0`. Presupuestar más de seis minutos para ese caso, además del arranque.

## CI recomendado

1. Ejecutar en Linux x86_64 con Node 22 o 24, Aiken v1.1.24 y Just fijados. Usar primero un job sin cadena con `just build`, `just test-on-chain`, `just test-off-chain` y `npm run typecheck` en `off-chain/`. Verificar los recuentos: el script Vitest permite una colección vacía y la integración se omite si falta el indexador.
2. En un job E2E dedicado, fijar Yaci, preparar un directorio escribible para su estado, verificar puertos disponibles y habilitar `CARDANO_INIT_REQUIRE_DEVNET=1`. Conservar logs de arranque y de pruebas como artefactos, saneados. Para una alternativa a GitHub Actions, usar un runner Linux dedicado con esas mismas comprobaciones. Si se usa la distribución Docker de Yaci, validar nodo, indexador y faucet y documentar cómo se integran con la receta. El smoke de Docker sólo verifica el motor, la descarga y la ejecución de un contenedor.
3. Para M02, validar aparte endpoints de Preprod, selección correcta de red y eras, hashes de scripts parametrizados, presupuestos de ejecución y transacciones positivas y negativas. Limitar cualquier ejercicio posterior a fondos de prueba. Guardar credenciales de despliegue fuera del repositorio y usar autoridad separada para operador y administrador.

Fuentes: [Aiken v1.1.24](https://github.com/aiken-lang/aiken/releases/tag/v1.1.24) · [Just 1.55.1](https://github.com/casey/just/releases/tag/1.55.1) · [Yaci DevKit 0.12.0](https://www.npmjs.com/package/@bloxbean/yaci-devkit/v/0.12.0) · [CI upstream v0.2.0](https://github.com/input-output-hk/contracts-library/tree/eb559f2e1267d5a6664d8832f7f3941a3fd016d5/.github/workflows).
