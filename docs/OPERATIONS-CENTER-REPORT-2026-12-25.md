# Reporte de revisión del centro de operaciones

Fecha: 2026-12-25 · Alcance: panel del centro de operaciones, botón de la barra de estado, cola de transferencias y comandos de pausa/cancelar/reintento. No se ha modificado código de la aplicación.

## Estado general

El centro de operaciones está completo en la práctica, no es un esqueleto. Los componentes principales son:

- `src/components/FileOperationModal.tsx` (1045 líneas): panel con progreso, velocidad y gráfica en tiempo real, pausa/cancelar, cola FIFO, contraseña de archivo, reintentos, historial con fallos por ítem y pin para mantenerlo abierto.
- `src/components/BottomStatusBar.tsx:243-383`: botón de la barra de estado con progreso activo, badge de operaciones no revisadas y tooltip con resumen.
- `src/App.tsx:4940-5070`: cola de transferencias, bomba de ejecución, pausa/cancelar/reintentar y sincronización con los eventos del backend.
- `src-tauri/src/main.rs:1394-3110`: registro de jobs (`TRANSFER_JOBS`), `wait_for_transfer_job`, progreso y comandos `pause`/`resume`/`cancel`.

El atajo es `Ctrl+J`. Las 100 claves de `operations` existen en los 6 idiomas (en, es, de, fr, it, pt). El problema real no es la falta de funciones, sino que varias existentes no funcionan como se cree.

## Issues confirmados

### 1. El reintento está roto para 5 de los 10 tipos de operación

`retryTransfer` en `src/App.tsx:5038-5070` reencola `rename`, `restore`, `create` y `attributes` por la bomba de la cola, que solo sabe ejecutar `extract`, `compress` y `copy`/`move` (bomba en `src/App.tsx:4957-4976`). Una operación de esos tipos reintentada pasa a `running` y muere en el `.catch` con un error genérico. Solo `copy`, `move`, `extract`, `compress` y `delete`/`recycle` (vía `performDeleteRef`) reintentan correctamente. Además, el botón de reintento se ofrece en cualquier `failed`/`cancelled` sin importar el `kind`.

Impacto: un fallo de renombrado, restauración de papelera, creación o atributos no puede recuperarse desde el panel; hay que rehacer la acción a mano.

### 2. `pause`/`cancel`/`resume` devuelven éxito aunque el job no exista

`pause_transfer_operation`, `resume_transfer_operation` y `cancel_transfer_operation` en `src-tauri/src/main.rs:3084-3112` hacen `if let Some(control) = find_transfer_job(...)` y devuelven `Ok(())` si el job ya salió del registro (fallo previo, carrera). La UI optimista de `toggleTransferPause`/`cancelTransfer` en `src/App.tsx:4979-5030` invierte el estado local y lo deja inconsistente sin que el usuario lo note.

Corrección esperada: devolver error si el `job_id` no existe y que el frontend reconcilie el estado local con la respuesta real.

### 3. Errores de backend en inglés sin traducir

`localizeOperationError` en `src/components/FileOperationModal.tsx:205-211` solo traduce `"File transfer cancelled."`. El resto llega crudo a la interfaz: `Cannot inspect ...`, `Cannot read ...`, `Could not prepare temporary transfer folder: ...`, y la detección de cancelación se hace con `error.toLowerCase().includes('cancelled')` en `src/App.tsx:4640`. El historial y el botón "Copiar detalles del error" muestran inglés en las 5 lenguas no inglesas.

### 4. Historial no persistente y sin límite

`transferOperations` vive solo en memoria (`src/App.tsx:951-952`). Cerrar y reabrir la aplicación pierde todo el historial y los contadores `unreviewedCompletedCount`/`unreviewedFailedCount` (`src/App.tsx:344-345`, `useState(0)`). Tampoco hay cap de crecimiento: `recentOperations` recorta a 30 entradas solo en la vista, pero el array subyacente crece sin límite durante la sesión.

### 5. `panelRef` duplicado en el mismo árbol

`src/components/FileOperationModal.tsx:436` (el `<aside>` envolvente) y `:441` (el `<section role="dialog">`) comparten `panelRef`. El segundo montaje pisa al primero, por lo que `focus()`, `contains()` y el handler de click-fuera operan sobre el `<section>`. En el estado actual probablemente no se nota, pero es un bug latente de una línea.

### 6. Pendientes de verificación visual (no confirmados)

- El campo de contraseña no define `onContextMenu` ni registra `TextInputContextMenu` de forma explícita. El menú global de `TextInputContextMenu.tsx` sí incluye `input` de tipo `password` en `getTextTarget`, por lo que probablemente sí lo cubre. Falta verificarlo en la build.
- El panel usa solo tokens `neutral-*` y `cyan-*`, ambos remapeados por tema en `src/index.css:1033` (gray) y `:1234` (light), así que `light`/`gray` deberían funcionar. Falta verificarlo visualmente; no se afirma sin abrir la app.

## Mejoras pendientes (no bugs)

- Sin estimación de tiempo restante para operaciones sin `totalBytes` (extracción y compresión en fase `scanning`), ni barra por archivo en `compress`/`extract` como sí hay en `copy`/`move`.
- `Cancel all` cancela también la operación activa, pero no hay "Cancelar todo" accesible desde la barra de estado, solo desde el panel.
- No hay filtro de historial por estado (`failed`/`cancelled`/`completed`) ni búsqueda; con 30 entradas ya se hace difícil encontrar un fallo.
- La velocidad del panel usa muestreo de 1 s (`src/components/FileOperationModal.tsx:340-360`); si el progreso llega cada 180 ms (throttle del backend), la gráfica se ve dentada. Impacto menor.

## Lo que sí está bien

- Apertura automática tras 450 ms solo desde idle, cierre tras 3,2 s tras terminar, pin para retener el panel, `Escape`, click fuera, y foco que no se roba en apertura automática (`src/components/FileOperationModal.tsx:267-431`).
- Las operaciones registradas con `recordTransferOperation` (rename, create, attributes, restore, delete) quedan en el historial aunque no pasen por la cola.
- La cola es FIFO real con `activeTransferIdRef`; la bomba no corre si no hay `transferEventsReady`.
- Las 100 claves de `operations` están presentes en los 6 catálogos.

## Verificación

Revisión estática completa de los tres archivos frontend y del backend de jobs. No se lanzó la aplicación: es una inspección de código, no de runtime. Los puntos de verificación visual pendientes son el menú contextual del campo de contraseña y la apariencia en los temas `light` y `gray`.

## Propuestas (pendientes de decisión)

1. Arreglar `retryTransfer` y los comandos de pausa/cancelar. Mayor impacto real: hoy el reintento de `rename`/`restore`/`create`/`attributes` falla en silencio y `pause`/`cancel` pueden mentir. Toca `src/App.tsx` y `src-tauri/src/main.rs:3084-3112`, sin cambio de i18n.
2. Persistir historial y contadores no revisados (localStorage, con cap de, por ejemplo, 100 entradas). Cierra el hueco entre sesiones sin tocar la cola ni el backend.
