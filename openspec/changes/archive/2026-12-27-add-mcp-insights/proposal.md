## Why

Una aplicación de IA conectada puede leer ejecuciones, pero para saber qué cambió, qué test es inestable o cuál es lento tiene que pedir muchas y calcularlo ella, y puede equivocarse.

## What Changes

- Tres consultas nuevas, solo de lectura: comparar dos ejecuciones, tests inestables y tests lentos.
- Los cálculos los hace Qualnexa con ejecuciones guardadas; también los usa el chat de AI Insights.
- Sin permisos nuevos: usan los que ya existen para ejecuciones e informes.

## Impact

- Specs: `ai-app-access`
- Código: `backend/src/core/analytics`, `backend/src/core/ai/agents`, `backend/src/mcp`
- Sin migraciones
