# QUALNEXA — CONTEXTO PERMANENTE DEL PROYECTO

## 1. Qué es Qualnexa

Qualnexa es una plataforma centralizada de Quality Engineering orientada a gestionar proyectos/repositories de automatización, ejecutar pruebas desde una interfaz común, centralizar resultados y generar métricas, reportes y análisis de calidad.

Qualnexa NO es un framework de automatización.

No pretende reemplazar Playwright, Karate, Pytest, Cypress, Serenity, Selenium, JUnit, TestNG ni otros frameworks.

Su función es actuar como una capa superior de:

- centralización de proyectos de automatización;
- configuración de ejecuciones;
- ejecución/orquestación;
- seguimiento en tiempo real;
- almacenamiento de históricos;
- interpretación de resultados;
- consolidación de métricas;
- reportes;
- análisis de calidad;
- futura asistencia mediante IA.

La plataforma debe permanecer desacoplada de frameworks específicos.

---

# 2. Visión funcional principal

El flujo principal de Qualnexa debe ser:

Proyecto registrado
→ Configuración de ejecución
→ Execute
→ Creación de una Execution
→ Ejecución real del proyecto
→ Logs en tiempo real
→ Finalización
→ Interpretación del resultado
→ Persistencia
→ Métricas
→ Reportes
→ Histórico
→ Análisis

El objetivo es que proyectos construidos con tecnologías completamente diferentes puedan administrarse desde una experiencia común.

Ejemplos:

- Payments API → Karate
- Web Checkout → Playwright
- Backend Services → Pytest
- Claims Automation → Serenity + Cucumber
- Customer Portal → Cypress
- Selenium Framework → Java + TestNG
- Otros proyectos → Custom Command

---

# 3. Frameworks que debe soportar

La arquitectura debe estar preparada para soportar, como mínimo:

- Playwright
- Pytest
- Karate
- Cypress
- Selenium
- Serenity BDD
- Cucumber
- JUnit
- TestNG
- Maven
- Gradle
- npm/npx
- ejecución mediante comandos personalizados

Nunca diseñar el sistema suponiendo que solo existe Playwright, Karate o un framework específico.

Debe ser posible incorporar nuevos frameworks posteriormente sin reescribir el Execution Engine.

---

# 4. Principio fundamental del Execution Engine

El núcleo de ejecución debe ser genérico.

Conceptualmente cada proyecto debe resolver una definición similar a:

- command
- args
- workingDirectory
- environment variables
- timeout
- execution parameters
- framework
- result format
- artifact locations

Ejemplo conceptual:

command: npx  
args: playwright test  
cwd: /workspace/project  
timeout: 30 min

Otro proyecto podría utilizar:

command: pytest

Otro:

command: mvn  
args: test

Otro:

command: gradle  
args: test

Qualnexa debe ejecutar todos usando el mismo modelo de ejecución.

---

# 5. Adapters

Las particularidades de cada framework deben implementarse mediante adapters o componentes especializados.

Modelo objetivo:

Qualnexa
→ Generic Execution Engine
→ Framework Adapter
→ Native test framework

Adapters esperados:

- Playwright Adapter
- Pytest Adapter
- Karate Adapter
- Cypress Adapter
- Serenity Adapter
- JUnit/TestNG Adapter
- Custom Command Adapter

Los adapters pueden encargarse de:

- generar comandos;
- interpretar parámetros;
- descubrir configuraciones;
- localizar resultados;
- interpretar reportes;
- localizar artifacts.

El Execution Engine no debe contener lógica específica de frameworks dispersa mediante grandes cadenas de if/else.

---

# 6. Custom Command

Qualnexa debe soportar proyectos desconocidos.

Si un framework todavía no tiene adapter pero puede ejecutarse mediante un comando, debe poder registrarse usando Custom Command.

Ejemplo:

Command:
mvn test

Working Directory:
project/

Timeout:
30 minutos

Environment:
QA

Esto garantiza extensibilidad y evita limitar Qualnexa a una lista cerrada de frameworks.

---

# 7. Modelo de Execution

Una ejecución debe ser una entidad propia.

Como mínimo debe poder representar:

- executionId
- projectId
- framework
- command
- arguments
- workingDirectory
- environment
- trigger
- status
- startedAt
- finishedAt
- duration
- exitCode
- logs
- summary
- artifacts
- normalized result

Una Execution NO debe confundirse con Project.

Un proyecto puede tener muchas ejecuciones.

---

# 8. Estados de ejecución

Estados previstos:

- QUEUED
- RUNNING
- PASSED
- FAILED
- ERROR
- CANCELLED
- TIMEOUT

Diferenciar especialmente:

FAILED:
Las pruebas pudieron ejecutarse pero una o más fallaron.

ERROR:
La ejecución no pudo completarse correctamente por una causa técnica, de configuración, infraestructura o runtime.

No reducir todos los errores a FAILED.

---

# 9. Trigger

Toda ejecución debe conocer su origen.

Preparar el modelo para:

- MANUAL
- SCHEDULED
- API
- CI
- RETRY

El MVP puede comenzar con MANUAL, pero no diseñar el dominio de forma que impida los demás.

---

# 10. Ejecución asíncrona

No diseñar ejecuciones largas como requests HTTP síncronos bloqueantes.

Flujo recomendado:

POST execution
→ crear Execution
→ devolver executionId
→ ejecutar en background dentro del backend/runner
→ consultar o recibir actualizaciones de estado

La UI debe poder continuar funcionando mientras una ejecución permanece RUNNING.

---

# 11. Logs

Durante una ejecución deben capturarse:

- stdout
- stderr
- timestamps
- cambios de estado
- mensajes del runner

Los logs deben poder visualizarse desde el frontend mientras la ejecución está activa.

Para comunicación unidireccional de logs puede utilizarse inicialmente:

- SSE;
- polling si resulta suficiente para el MVP.

No introducir WebSockets sin necesidad técnica real.

Los logs no deben desaparecer al finalizar la ejecución.

---

# 12. Cancelación

Qualnexa debe poder cancelar una ejecución activa de forma controlada.

Debe existir relación entre:

executionId
→ proceso real ejecutándose

Una cancelación debe cambiar el estado a:

CANCELLED

Evitar matar indiscriminadamente procesos del sistema.

---

# 13. Resultados

No asumir que exitCode es suficiente para generar métricas.

Los frameworks producen resultados en distintos formatos.

Ejemplos:

- JUnit XML
- Cucumber JSON
- Playwright JSON
- Pytest JUnit XML
- Serenity Reports
- Cypress results
- HTML reports
- otros formatos

Qualnexa debe procesarlos mediante adapters/parsers y convertirlos a un modelo interno normalizado.

---

# 14. Normalized Result

Independientemente del framework, Qualnexa debería poder representar:

- totalTests
- passed
- failed
- skipped
- flaky
- duration
- status
- suites
- test cases
- failures
- errors

Esto permitirá comparar proyectos de tecnologías diferentes en un dashboard común.

---

# 15. Artifacts

Qualnexa debe poder asociar artifacts a una ejecución.

Ejemplos:

- screenshots
- videos
- traces
- logs
- HTML reports
- XML
- JSON
- evidencias
- archivos generados por el framework

No asumir que todos los frameworks generan los mismos artifacts.

---

# 16. Métricas

A partir del histórico de ejecuciones deberán poder obtenerse métricas como:

- total executions
- pass rate
- failure rate
- error rate
- average duration
- execution frequency
- last execution
- execution trends
- project stability
- failed tests over time
- flaky tests
- most failing tests
- average test duration

Estas métricas deben derivarse de información real almacenada, no de datos simulados en frontend.

---

# 17. Arquitectura

Mantener separación clara entre:

Frontend
→ presentación e interacción.

API / Backend
→ dominio y servicios.

Execution Service
→ coordinación de ejecuciones.

Execution Engine
→ lanzamiento y control de procesos.

Framework Adapters
→ comportamiento específico de cada framework.

Result Parsers
→ interpretación de resultados.

Persistence
→ proyectos, ejecuciones, históricos, configuración.

Analytics
→ métricas y agregaciones.

Evitar lógica de negocio dentro de componentes visuales.

---

# 18. Frontend

El frontend debe consumir APIs reales.

No introducir mocks silenciosamente para hacer que una pantalla “parezca funcionar”.

Si una funcionalidad no está implementada, indicarlo claramente.

Un botón Execute debe ejecutar realmente el flujo correspondiente o mostrar explícitamente que todavía falta implementación.

Nunca falsear ejecuciones, métricas ni estados.

---

# 19. UX objetivo

Qualnexa debe sentirse como una plataforma moderna de ingeniería y observabilidad, no como un formulario administrativo.

Debe soportar:

- Light mode
- Dark mode
- dashboards
- iconografía moderna
- tablas compactas
- gráficos
- tarjetas de métricas bien proporcionadas
- estados visuales
- navegación clara
- información útil sin espacios excesivos

Evitar:

- enormes cajas vacías;
- tarjetas innecesariamente altas;
- interfaces monocromáticas;
- exceso de texto;
- visuales sin jerarquía;
- apariencia genérica o de prototipo.

---

# 20. Código existente

Antes de modificar algo:

1. inspeccionar la implementación actual;
2. entender las responsabilidades existentes;
3. identificar frontend, backend, modelos y flujo relacionado;
4. modificar la menor superficie necesaria;
5. conservar comportamiento que ya funciona;
6. evitar reescrituras completas sin necesidad.

No crear una arquitectura paralela si ya existe una solución equivalente.

---

# 21. Backend actual

El proyecto ha utilizado backend Node.js/TypeScript.

Existe además una carpeta:

backend-java-old/

Debe considerarse código anterior/legacy salvo que una tarea indique expresamente trabajar con ella.

No migrar funcionalidad hacia backend-java-old.

Priorizar el backend activo.

---

# 22. Frontend actual

Existe un frontend basado en React/Vite.

El desarrollo nuevo debe integrarse con la arquitectura existente antes de crear componentes o capas paralelas.

---

# 23. Seguridad

Nunca:

- hardcodear passwords;
- hardcodear tokens;
- commitear credenciales;
- incluir secretos en logs;
- almacenar secrets en frontend.

Utilizar configuración y variables de entorno cuando corresponda.

---

# 24. Calidad de implementación

Toda modificación debe priorizar:

- simplicidad;
- mantenibilidad;
- extensibilidad;
- tipado;
- manejo de errores;
- separación de responsabilidades;
- código reutilizable;
- nombres claros;
- comportamiento determinístico.

Evitar overengineering.

No introducir infraestructura compleja únicamente por anticipar necesidades futuras.

---

# 25. Forma de trabajar

Cuando recibas una tarea:

1. inspecciona primero el código relacionado;
2. identifica el problema real;
3. explica brevemente la causa cuando sea relevante;
4. implementa la solución;
5. valida que compile;
6. ejecuta las pruebas relevantes disponibles;
7. revisa regresiones;
8. informa exactamente qué cambió.

No realizar exploraciones interminables.

No repetir análisis ya resueltos.

No modificar archivos no relacionados.

---

# 26. Prioridad actual

La prioridad funcional más importante es estabilizar el flujo E2E de ejecución:

Project
→ Execute
→ Execution creada
→ Proceso real iniciado
→ RUNNING
→ Logs
→ Finalización
→ PASSED / FAILED / ERROR
→ Resultado almacenado

Este vertical debe quedar sólido antes de dedicar esfuerzo significativo a IA avanzada o analytics complejos.

---

# 27. Regla principal

Ante cualquier decisión técnica recordar:

QUALNEXA ES UNA PLATAFORMA MULTI-FRAMEWORK.

No diseñar soluciones específicas para una sola tecnología si el problema pertenece al núcleo de Qualnexa.

Las particularidades deben quedar encapsuladas en adapters, parsers o configuración específica del framework.

El núcleo debe seguir siendo genérico, extensible y consistente.

---

# 28. Inicio de sesión y continuidad

Al empezar cada sesión, antes de cualquier tarea:

1. leer `CONTEXTO.md` (estado actual, roadmap, entorno local, decisiones y bitácora);
2. revisar `git status` y `git log --oneline -10`;
3. revisar `npx openspec list` (changes en curso) y las specs relevantes en `openspec/specs/`.

Al terminar cada cambio: actualizar `CONTEXTO.md` (estado, roadmap, limitaciones, decisiones y una entrada nueva en la bitácora con versión y fecha).

---

# 29. Flujo de trabajo con OpenSpec

Todo cambio de comportamiento se gestiona con OpenSpec (`openspec/`, schema `spec-driven`):

1. proponer el change (proposal, delta de specs, design, tasks) y esperar aprobación antes de implementar;
2. implementar marcando las tareas en `tasks.md`;
3. validar: `npx openspec validate --all --strict`, typecheck del backend, build del frontend y prueba E2E real;
4. archivar el change para actualizar `openspec/specs/`.

Los artefactos se escriben en español, manteniendo en inglés los encabezados estructurales y las palabras clave SHALL/MUST.

`openspec/specs/` describe cómo se comporta el sistema hoy: no debe contradecir al código.
