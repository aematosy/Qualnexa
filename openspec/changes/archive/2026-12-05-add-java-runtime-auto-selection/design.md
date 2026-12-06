# Design

## Context

Antes del cambio, `ExecutionService` aplicaba `preferences.jdkPath` (si existía) fijando `JAVA_HOME` y anteponiendo `<jdk>/bin` al `PATH` del proceso hijo. Maven, Gradle y el lanzador `/usr/bin/java` de macOS respetan `JAVA_HOME`, así que ese mecanismo de override se mantiene. El detector de runtimes ya extraía la versión declarada (`RuntimeRequirement.versionConstraint`), pero solo se mostraba.

## Goals / Non-Goals

**Goals:**
- Una única decisión de JDK por ejecución, tomada al crear el plan y visible para el usuario antes de ejecutar.
- Discovery fiable en macOS con Homebrew.

**Non-Goals:**
- Instalar JDKs automáticamente.
- Controlar toolchains de Gradle que eligen su propia JDK.
- Bloquear la ejecución por incompatibilidad de versión (solo se avisa: la versión declarada puede ser imprecisa y compilar para 8 con una JDK 17 suele funcionar).

## Decisions

- **Decidir en el plan, aplicar en la ejecución.** El route de plan llama a `resolveJavaRuntime` y guarda `plan.runtimeSelection.javaHome`; `ExecutionService` solo aplica lo que dice el plan. Alternativa descartada: decidir en `ExecutionService`, que habría separado lo que ve el usuario de lo que se ejecuta.
- **Lógica fuera del núcleo.** La selección vive en `environment/jdk-selection.ts` como función pura (`selectJavaRuntime`) más un resolvedor asíncrono; el núcleo solo conoce `RuntimeSelection`, un campo genérico de runtime y no de framework.
- **Rutas `opt` de Homebrew** (`/opt/homebrew/opt/openjdk@N`, `/usr/local/opt`) en lugar de `Cellar/<versión>`, porque sobreviven a `brew upgrade`. Los symlinks se deduplican por `realpath`, prefiriendo la ruta cuyo `@N` coincide con la versión real y, si no, la más corta.
- **JDK por defecto = `JAVA_HOME` heredado**, porque es lo que usarán las herramientas de build; en macOS sin `JAVA_HOME`, `/usr/libexec/java_home`.
- **Elegir la más cercana superior** cuando no hay coincidencia exacta, porque una JDK más nueva suele poder compilar para una versión anterior; una inferior casi nunca.

## Risks / Trade-offs

- [El discovery ejecuta `java -version` por cada JDK en cada plan, unos cientos de ms] → Aceptable para el MVP; cachear si se nota.
- [Las preferencias se guardan en memoria] → Se pierden al reiniciar; se resolverá con la persistencia de ejecuciones y proyectos.
- [Gradle toolchains pueden ignorar `JAVA_HOME`] → Fuera de alcance; documentado.
