# Tasks

## 1. Tokenizar y entrecomillar

- [x] 1.1 Crear `frontend/src/lib/command-line.ts` con `parseCommandArguments` (comillas simples/dobles, escapes, error en comilla sin cerrar) y `formatCommandArguments` (entrecomilla solo lo necesario), con tests de los casos del spec y de ida y vuelta (`parse(format(args)) == args`); añadir el script `test` (`node --test`) a `frontend/package.json` y verificar con `npm --prefix frontend test`

## 2. Diálogo de configuración

- [x] 2.1 Usar `formatCommandArguments` al cargar y `parseCommandArguments` al guardar en `ExecutionConfigurationDialog.tsx`; mostrar el error de comilla sin cerrar y bloquear guardar/preparar; conservar `environment` del Custom Command cargado; verificar con `npm --prefix frontend run build`
- [x] 2.2 Verificar en el navegador: un Custom Command `sh` con argumentos `-c 'echo "step 1"; echo fin >&2; exit 3'` y una variable de entorno guardada por API se ejecuta tal cual (log con `step 1`, `fin` en stderr, estado `ERROR`), las preferencias tras "Prepare execution" conservan argumentos y entorno, y una comilla sin cerrar muestra el error

## 3. Cierre

- [x] 3.1 Ejecutar `npm --prefix frontend test`, `npm --prefix frontend run build`, `npm --prefix backend test` y `npx openspec validate --all --strict`

## Workflow follow-up

- Archivar el change y actualizar `CONTEXTO.md` (limitaciones, bitácora 0.4.1).
