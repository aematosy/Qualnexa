# test-history Specification

## Purpose

Mostrar la trayectoria completa de un test a través de todas sus ejecuciones (lanzadas desde Qualnexa o publicadas desde CI) para saber desde cuándo falla, dónde falla y cuán estable es.

## Requirements

### Requirement: Línea de tiempo de un test

El sistema SHALL devolver, para un test de un proyecto y un periodo (hasta 90 días), sus resultados en cada ejecución terminada en la que aparece, del más reciente al más antiguo, con: ejecución, fecha, estado del test, duración, origen (manual, CI y proveedor), rama, entorno, mensaje y categoría del fallo.

#### Scenario: Ejecuciones locales y de CI

- **WHEN** el test `tests/cart.spec.ts:12` falló en una ejecución manual en `qa` y en una publicada desde GitHub Actions en `main`
- **THEN** su histórico muestra ambas, cada una con su origen, rama, entorno y mensaje de fallo, y enlaza a su ejecución

#### Scenario: Test desconocido

- **WHEN** se pide el histórico de un test que no aparece en ninguna ejecución del periodo
- **THEN** la respuesta indica que no hay resultados (lista vacía), sin error

### Requirement: Identidad de un test en el histórico

Un test SHALL identificarse por su test del catálogo cuando está enlazado y, si no, por suite y nombre, de modo que los resultados locales y de CI enlazados al mismo test del catálogo formen un único histórico. El número de línea que algunos reportes anteponen al nombre MUST NOT formar parte de la identidad; el número de ejemplo de un outline sí.

#### Scenario: Mismo test desde local y CI

- **WHEN** una ejecución local y una publicada desde CI tienen resultados enlazados al test del catálogo `tests/cart.spec.ts:12`, con títulos de suite distintos
- **THEN** ambos resultados aparecen en el mismo histórico

#### Scenario: Test que cambia de línea

- **WHEN** `[1:8] Crear reserva` pasa a ser `[2:15] Crear reserva` en la misma suite
- **THEN** conserva su histórico

#### Scenario: Ejemplos de un outline

- **WHEN** una ejecución trae `[2.1:36] Crear` pasado y `[2.2:36] Crear` fallido
- **THEN** son dos tests, y la interfaz los muestra como ejemplo 1 y ejemplo 2

### Requirement: Estadísticas de estabilidad

El histórico SHALL incluir: número de ejecuciones, pass rate, veces marcado como flaky, tasa de cambios de estado entre ejecuciones consecutivas (flip rate), duración media y percentil 95, primera vez visto, último fallo, último éxito y racha actual (cuántas veces seguidas con el mismo resultado). SHALL incluir además el desglose de ejecuciones y pass rate por entorno y por rama, y los mensajes de fallo agrupados por firma con su número de apariciones.

#### Scenario: Racha y flip rate

- **WHEN** un test tiene, del más antiguo al más reciente, pasa, falla, pasa, falla, falla
- **THEN** su racha actual es "2 fallos", su flip rate es 75 % (3 cambios en 4 transiciones) y su pass rate es 40 %

#### Scenario: Desglose por entorno

- **WHEN** un test pasa siempre en `qa` y falla siempre en `staging`
- **THEN** el desglose muestra `qa` con 100 % y `staging` con 0 %

### Requirement: Panel de histórico en la interfaz

El histórico SHALL poder abrirse desde los tests del detalle de un reporte, desde los paneles de tests que fallan e inestables del Dashboard y desde la comparación de entornos y ramas, mostrando las estadísticas, el desglose, la línea de tiempo y los fallos agrupados, y permitiendo abrir cada ejecución.

#### Scenario: Desde el Dashboard

- **WHEN** en el panel de tests que más fallan se pulsa un test
- **THEN** se abre su histórico de los últimos 30 días y desde él se puede abrir cualquiera de sus ejecuciones
