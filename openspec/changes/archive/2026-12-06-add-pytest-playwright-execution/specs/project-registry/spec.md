# Spec Delta

## ADDED Requirements

### Requirement: Catálogo de Pytest

Al inspeccionar un proyecto Pytest, el sistema SHALL identificar cada test por su node id (`ruta::test` o `ruta::Clase::test`) y su línea, descubrir también los tests definidos en clases `Test*`, y registrar como etiquetas `@<marker>` los markers aplicados con `@pytest.mark.<marker>` al test, a su clase o al módulo (`pytestmark`), excluyendo los markers de configuración (`parametrize`, `skip`, `skipif`, `xfail`, `usefixtures`, `filterwarnings`).

#### Scenario: Test en una clase con marker de clase

- **WHEN** `tests/test_cart.py` define `class TestCart` marcada con `@pytest.mark.smoke` y el método `test_add`
- **THEN** el catálogo contiene el test `tests/test_cart.py::TestCart::test_add` con la etiqueta `@smoke` y la línea de su `def`

#### Scenario: Markers de configuración

- **WHEN** un test usa `@pytest.mark.parametrize` y `@pytest.mark.regression`
- **THEN** su única etiqueta es `@regression`
