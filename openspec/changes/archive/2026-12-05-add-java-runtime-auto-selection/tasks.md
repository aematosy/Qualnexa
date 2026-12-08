# Tasks

## 1. Discovery de JDKs

- [x] 1.1 Añadir `parseJavaMajorVersion` (`1.8` → 8, `temurin-21.0.1` → 21) y verificar con los fixtures del E2E
- [x] 1.2 Usar rutas `opt` estables de Homebrew, deduplicar por `realpath` y resolver la JDK por defecto real; verificar que en macOS lista 17 (por defecto), 21 y 27 sin `/usr` ni duplicados

## 2. Selección automática

- [x] 2.1 Implementar `selectJavaRuntime` / `resolveJavaRuntime` con el orden fijada → exacta → superior más cercana → por defecto
- [x] 2.2 Añadir el check `java-runtime` y `runtimeSelection.javaHome` al crear el plan, y aplicarlo en `ExecutionService`; verificar con E2E que el proceso corre con la JDK esperada en los 7 casos (21, 17, 1.8, 11, fijada 27, fijada 17, 30)
- [x] 2.3 Verificar que la clasificación de estados de ejecución sigue pasando (E2E de estados, 8 casos)

## 3. Frontend

- [x] 3.1 Cambiar la opción por defecto del selector a "Automatic" mostrando la versión requerida y actualizar los tipos; verificar con `npm --prefix frontend run build`
