## Why

El usuario pidió probar Qualnexa en Windows y Linux reales y con muchos usuarios a la vez. Las pruebas encontraron rutas con `\`, selecciones que Gradle ignoraba, un ejecutor que no se detenía en Windows y pantallas que leían todos los tests de todas las ejecuciones en cada visita.

## What Changes

- Los identificadores y rutas de los tests usan `/` en todos los sistemas.
- Con Gradle, elegir un test ejecuta solo ese, y repetirlo no se omite.
- Desinstalar el ejecutor lo detiene también en Windows.
- Dashboard y Reports comparten un cálculo mientras no cambie ninguna ejecución. Los listados no leen los tests.
- GitHub Actions prueba cada cambio en Windows y Linux, y la carga con k6, Gatling y Locust en Windows.

## Capabilities

### Modified Capabilities

- `quality-analytics`: cálculo compartido.
- `test-explorer`: rutas iguales en todos los sistemas.

## Impact

Adapters, `core/analytics`, `execution-store` (columna nueva `summary`), `runner/`, `e2e/`, `perf/` y `.github/workflows/`.
