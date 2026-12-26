## Context

Un reporte HTML es una página ajena con scripts. Servida en el mismo origen podría usar la sesión del visitante.

## Decisions

- **Aislamiento con `Content-Security-Policy: sandbox` sin `allow-same-origin`**: sus scripts funcionan pero su origen es opaco. Otro dominio obligaría a configurar DNS.
- **Pase firmado en la dirección (8 h, un solo reporte)**: un origen opaco no envía la cookie, y cada página pide muchos archivos. El pase se oculta en los logs. Al caducar vuelve a pedir la sesión.
- **Almacenamiento en memoria** para los reportes que usan `localStorage`, que el navegador niega sin origen.
- **El ZIP no se extrae a disco**: se leen sus entradas, así una ruta hostil es solo un nombre. Máximo 4 abiertos y 10 minutos sin uso.
- **El script encuentra el reporte**: como los pipelines lo descargan de Qualnexa, los existentes lo envían sin cambiar nada.
- **Solo los pasos fallidos guardan log, recortado a 4.000 caracteres**: el resto está en el reporte.

## Risks / Trade-offs

- Quien tenga la dirección con pase puede ver ese reporte hasta 8 horas.
- Las ejecuciones publicadas antes no tienen reporte: no se envió.
