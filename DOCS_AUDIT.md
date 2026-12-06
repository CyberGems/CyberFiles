# Auditoría de documentación de CyberFiles

Fecha: 2026-12-06 · Alcance: `README.md`, `README.es.md`, `CHANGELOG.md`, `PRIVACY.md`, `PRIVACY.es.md`, `AI-DISCLOSURE.md`, `AGENTS.md`, `docs/`, plantillas de configuración y guías de la wiki enlazadas desde el README. No se ha modificado código de la aplicación ni ningún documento existente.

**Estado (2026-12-06):** las 19 propuestas quedaron resueltas por trabajos posteriores a esta auditoría. El informe se conserva versionado como registro histórico; no requiere acciones pendientes. `AGENTS.md` sigue siendo un archivo de control local excluido de git y no se ha tocado en el cierre.

## Resumen

| Prioridad | Descripción | Nº |
|---|---|---:|
| **P1** | Instrucciones incorrectas o afirmaciones que hoy no se cumplen y afectan a la instalación/release | 5 |
| **P2** | Contenido desactualizado, contradictorio o incompleto | 12 |
| **P3** | Pulido, enlaces mejorables y estructura | 2 |
| | **Total** | **19** |

### Recuento por categoría

| Categoría | Nº |
|---|---:|
| Instalación y release | 5 |
| Idiomas y localización | 3 |
| Privacidad y actualizaciones | 3 |
| Configuración y metadatos obsoletos | 2 |
| Atajos y enlaces a guías | 3 |
| Wiki (repositorio separado) | 2 |
| Arquitectura y estructura del repositorio | 1 |
| **Total** | **19** |

## Cómo se revisó

- Se leyeron los documentos de la raíz, los `package.json`, `tauri.conf.json`, `installer.nsh`, `languages.json`, las plantillas winget y los workflows de CI/release.
- Se comprobaron las rutas locales de imágenes y assets enlazadas desde el README: `docs/screenshots/main-en.png`, `docs/screenshots/main-es.png` y `assets/donate/*` existen.
- Se abrieron las páginas de wiki enlazadas (`Home`, `Home-es`, `Keyboard-Shortcuts`, `Installation-and-Setup`, `Settings`, `Languages-and-Localization`) y las páginas externas `cybergems.org/translations`, `cybergems.org/es/translations`, `cybergems.org/download#smartscreen` y `cybergems.org/es/download#smartscreen`.
- Se contrastaron las afirmaciones con el código y los workflows cuando era necesario (por ejemplo, actualización portable, `Ctrl+J`, valor por defecto del bloqueo de estilo y nombres de los assets del release).
- No se ejecutó la app ni se hizo una prueba visual de la interfaz; la revisión de capturas se limita a comprobar que los archivos existen y que su contenido general coincide con la leyenda.

---

## P1 — Instrucciones incorrectas o afirmaciones que hoy no se cumplen

### 1. El README nombra un instalador que no existe

**Ubicación:** `README.md:222` y `README.md:226`; `README.es.md:220` y `README.es.md:224`.

**Qué está mal:** El README pide ejecutar `CyberFiles-Setup.exe`, pero el release publica `CyberFiles_<versión>_x64-setup.exe` (por ejemplo, `CyberFiles_0.12.0_x64-setup.exe`). Además, la línea 224 de `README.es.md` escribe `\CyberFiles-Setup.exe\` con barras invertidas en lugar de backticks, así que el nombre se muestra mal.

**Texto propuesto (EN):**

```markdown
1. Run the downloaded `CyberFiles_<version>_x64-setup.exe` installer. Windows may show the blue "Windows protected your PC" dialog.
...
2. Click the small **More info** link. The expanded dialog shows your installer: `CyberFiles_<version>_x64-setup.exe`.
```

**Texto propuesto (ES):**

```markdown
1. Ejecuta el instalador descargado `CyberFiles_<version>_x64-setup.exe`. Windows puede mostrar el diálogo azul "Windows protegió tu PC".
...
2. Pulsa el enlace pequeño **Más información**. El diálogo expandido muestra tu instalador: `CyberFiles_<version>_x64-setup.exe`.
```

---

### 2. El README y la wiki dicen que el mensaje de la etiqueta es el resumen del release; no es así

**Ubicación:** `README.md:333`; `README.es.md:331`. La wiki `Installation-and-Setup` repite el mismo texto en su sección «Future releases».

**Qué está mal:** El workflow `.github/workflows/release.yml` genera el cuerpo del release desde `.github/release-template.md` (con `body_path: release_notes.md`) y valida esa plantilla con `validate-release-summary.mjs`. El mensaje de la etiqueta no se usa como resumen. Además, el workflow exige que la etiqueta coincida con **cuatro** versiones: `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` y el propio tag; el README solo menciona las dos primeras. Que la etiqueta sea anotada tampoco se valida.

**Texto propuesto (EN):**

```markdown
Pushing a `v*` tag whose version matches `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` builds and publishes a release. Before tagging, fill in `.github/release-template.md` with the release notes; CI validates that template and uses it as the release body. The tag message is not used as the release summary.
```

**Texto propuesto (ES):**

```markdown
Publicar una etiqueta `v*` cuya versión coincida con `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` compila y publica una versión. Antes de etiquetar, rellena `.github/release-template.md` con las notas; la CI valida esa plantilla y la usa como cuerpo del release. El mensaje de la etiqueta no se usa como resumen.
```

---

### 3. PRIVACY afirma que la edición portable desactiva el actualizador; el código la actualiza por ZIP

**Ubicación:** `PRIVACY.md:13`; `PRIVACY.es.md:13`.

**Qué está mal:** La tabla dice «portable builds disable the updater». El código hace lo contrario: `src/utils/updates.ts:110` indica que la edición portable se actualiza descargando un ZIP nuevo, y `src-tauri/src/update_download.rs:145-210` descarga el ZIP y verifica `SHA256SUMS.txt` antes de aceptarlo. El propio README (`README.md:175`) y la wiki (`Installation-and-Setup`) describen correctamente esa actualización por ZIP. La frase de privacidad está obsoleta y contradice al resto de la documentación.

**Texto propuesto (EN):**

```markdown
| On startup and every 6 hours | `raw.githubusercontent.com` (signed update manifest) | Check for a newer version | Toggle in About → Automatic update checks (`cyberfiles_auto_check_updates_v1`). The same switch applies to both editions; portable builds download the portable ZIP and verify its published SHA-256 checksum instead of running the installer. |
```

**Texto propuesto (ES):**

```markdown
| Al iniciar y cada 6 horas | `raw.githubusercontent.com` (manifiesto de actualizaciones firmado) | Consultar una versión nueva | Interruptor en Acerca de → Comprobación automática (`cyberfiles_auto_check_updates_v1`). El mismo interruptor se aplica a ambas ediciones; las versiones portables descargan el ZIP portátil y verifican su suma SHA-256 publicada en lugar de ejecutar el instalador. |
```

---

### 4. El README describe seis idiomas como si ya estuvieran en la versión publicada

**Ubicación:** `README.md:181`, `README.md:201` y `README.md:267`; `README.es.md:179`, `README.es.md:199` y `README.es.md:265`.

**Qué está mal:** La rama `main` ya tiene los seis catálogos y el instalador de seis idiomas, pero ese trabajo es posterior al tag `v0.12.0` (commits `1f49a52`, `35f7816`, `6a3f112`, `1159caa`, `b324302` y `ae2ad7b`, del 2 y 3 de diciembre). La última versión publicada sigue siendo `v0.12.0`, anterior a esos commits. Un usuario que llega al README desde «Download the latest release» leerá que la interfaz y el instalador ofrecen seis idiomas, pero la release descargable todavía no los incluye.

**Texto propuesto:** La opción recomendada es **publicar la próxima versión** y dejar las afirmaciones como están. Si no se va a publicar todavía, hay que calificarlas hasta el siguiente release:

```markdown
The development build ships six interface languages; the currently published installer offers English and Spanish, and the six-language installer will ship with the next release.
```

En español:

```markdown
La compilación de desarrollo incluye seis idiomas de interfaz; el instalador publicado actualmente ofrece inglés y español, y el instalador con seis idiomas se publicará con la próxima versión.
```

Al publicar, eliminar la calificación y dejar el texto actual. Ver también el punto 6 (CHANGELOG).

---

### 5. `.env.example` es una plantilla de AI Studio que no tiene relación con CyberFiles

**Ubicación:** `.env.example:1-9`.

**Qué está mal:** El archivo declara `GEMINI_API_KEY` como «Required for Gemini AI API calls» y `APP_URL` como «The URL where this applet is hosted». CyberFiles no lee ninguna de esas variables: es una app Tauri de escritorio, no un applet de AI Studio. El archivo está trackeado en git y confunde sobre la configuración real del proyecto.

**Texto propuesto:** Eliminar `.env.example`. Si se quiere conservar un archivo de ejemplo, sustituirlo por un contenido honesto:

```dotenv
# CyberFiles has no runtime environment variables.
# Release and CI secrets are documented in README.md (Release signing).
```

---

## P2 — Contenido desactualizado, contradictorio o incompleto

### 6. El CHANGELOG no registra la ampliación a seis idiomas ni el selector del instalador

**Ubicación:** `CHANGELOG.md:1-5` (no existe una sección posterior a `0.12.0`).

**Qué está mal:** Los seis catálogos y el selector de idiomas del instalador se añadieron después de `v0.12.0`, pero el CHANGELOG sigue terminando en `[0.12.0] - 2026-11-26`. No hay ninguna entrada que explique al usuario que la interfaz y el instalador pasan a ofrecer alemán, francés, italiano y portugués (Brasil). Esto deja la documentación de idiomas incompleta justo en la parte que más ha cambiado.

**Texto propuesto:** Añadir una sección para la próxima versión, con el formato bilingüe habitual:

```markdown
## [X.Y.Z] - YYYY-MM-DD

### 🇺🇸 English

- Add German, French, Italian and Brazilian Portuguese interface catalogs, so the app now ships the six suite languages.
- The NSIS installer now offers all six suite languages in its language selection dialog.

### 🇪🇸 Español

- Añade catálogos de interfaz en alemán, francés, italiano y portugués de Brasil, así que la app ya incluye los seis idiomas de la suite.
- El instalador NSIS ofrece ahora los seis idiomas de la suite en su diálogo de selección.
```

También hay que reescribir `.github/release-template.md` para esa versión; el workflow de release no usa el CHANGELOG como cuerpo del release.

---

### 7. Falta `Ctrl+J` en la documentación de atajos del README

**Ubicación:** `README.md:141` y la tabla de `README.md:369-400`; `README.es.md:141` y la tabla de `README.es.md:367-398`.

**Qué está mal:** El centro de operaciones tiene un atajo dedicado `Ctrl+J` (aparece en `src/components/KeyboardShortcutsModal.tsx`, en la paleta de comandos de `src/App.tsx:8207` y en la wiki `Keyboard-Shortcuts`), pero ni la viñeta del centro de operaciones ni la tabla del README lo mencionan.

**Texto propuesto (EN):**

```markdown
- **Operations center (Ctrl+J)**: copy, move, extraction and ZIP creation run through a queue...
```

Y añadir a la tabla:

```markdown
| `Ctrl+J` | Show or hide the operations center |
```

**Texto propuesto (ES):**

```markdown
- **Centro de operaciones (Ctrl+J)**: copia, movimiento, extracción y creación de ZIP pasan por una cola...
```

Y añadir a la tabla:

```markdown
| `Ctrl+J` | Mostrar u ocultar el centro de operaciones |
```

---

### 8. El README en español conserva dos encabezados en inglés

**Ubicación:** `README.es.md:35` y `README.es.md:52`.

**Qué está mal:** El resto del documento está traducido, pero el índice sigue titulado `## 📑 Table of Contents` y el desplegable de enlaces externos dice `<summary><strong>🔗 Related links (outside this README)</strong></summary>`. Son restos de la versión inglesa y rompen la coherencia del README español.

**Texto propuesto:**

```markdown
## 📑 Índice
```

```markdown
<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>
```

---

### 9. PRIVACY no refleja todas las ubicaciones de datos

**Ubicación:** `PRIVACY.md:5`; `PRIVACY.es.md:5`.

**Qué está mal:** El texto dice que todo se queda en `%APPDATA%\com.cybergems.cyberfiles\` y, para portable, en `CyberFiles_Data\config`. En una instalación normal, el perfil de WebView2 vive en `%LOCALAPPDATA%\com.cybergems.cyberfiles` (así lo documenta la propia wiki, `Installation-and-Setup`), y en portable el perfil WebView2 se guarda en `CyberFiles_Data\WebView2` (`src-tauri/src/main.rs:135-139`), no en `config`. Además, la última frase del párrafo repite que las versiones portables guardan sus datos junto al ejecutable.

**Texto propuesto (EN):**

```markdown
Settings live in `%APPDATA%\com.cybergems.cyberfiles`; the WebView2 profile lives in `%LOCALAPPDATA%\com.cybergems.cyberfiles`. Portable builds keep both under `CyberFiles_Data` (`config` for settings and `WebView2` for the profile) next to the executable. The installer includes a **Delete app data** checkbox.
```

**Texto propuesto (ES):**

```markdown
La configuración vive en `%APPDATA%\com.cybergems.cyberfiles`; el perfil de WebView2 vive en `%LOCALAPPDATA%\com.cybergems.cyberfiles`. Las versiones portables guardan ambos en `CyberFiles_Data` (`config` para la configuración y `WebView2` para el perfil), junto al ejecutable. El instalador incluye la casilla **Delete app data**.
```

---

### 10. `metadata.json` es un resto de AI Studio con una descripción y una capacidad que no existen

**Ubicación:** `metadata.json:3-5`.

**Qué está mal:** El archivo describe la app como «High-performance dual-pane file explorer for Windows inspired by Directory Opus with batch rename, instant filtering, and quick preview» y declara `majorCapabilities: ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]`. CyberFiles no tiene integración con Gemini ni capacidades de servidor, y esa descripción no coincide con la de `package.json` ni con la del README. Es un resto del scaffolding de AI Studio.

**Texto propuesto:** Eliminar `metadata.json`. Si alguna herramienta externa todavía lo consume, actualizarlo como mínimo a:

```json
{
  "name": "CyberFiles",
  "description": "A dual-pane file manager for Windows built for keyboard-first file work.",
  "requestFramePermissions": [],
  "majorCapabilities": []
}
```

---

### 11. Los secretos opcionales del release no están documentados en el README

**Ubicación:** `README.md:337-341`; `README.es.md:335-339`.

**Qué está mal:** La sección «Release signing» documenta `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, pero el workflow usa además `VIRUSTOTAL_API_KEY` (opcional; si falta, el escaneo se omite: `.github/scripts/scan-virus-total.ps1:22-23`) y `WINGET_PAT` (opcional; si falta, la submission de winget queda inactiva: `.github/workflows/submit-winget.yml:58-65`). Un mantenedor que prepare el release no sabe que existen ni qué pasa si no están.

**Texto propuesto (EN):**

```markdown
Optional release secrets:

- `VIRUSTOTAL_API_KEY`: runs the VirusTotal scan on the installer and portable ZIP. Without it the scan is skipped and the release continues.
- `WINGET_PAT`: arms the winget submission workflow. Without it the winget kit stays idle and no PR is opened.
```

**Texto propuesto (ES):**

```markdown
Secretos opcionales del release:

- `VIRUSTOTAL_API_KEY`: ejecuta el escaneo de VirusTotal del instalador y del ZIP portable. Sin él, el escaneo se omite y el release continúa.
- `WINGET_PAT`: activa el flujo de envío a winget. Sin él, el kit de winget queda inactivo y no se abre ningún PR.
```

---

### 12. `AGENTS.md` sigue pidiendo etiquetas de menú «in both English and Spanish»

**Ubicación:** `AGENTS.md:62`.

**Qué está mal:** La regla de los menús contextuales de campos de texto dice que cada etiqueta debe existir «in both English and Spanish». La app ya envía seis idiomas y la propia sección de multilingüe de `AGENTS.md` exige que todo texto visible exista en los seis catálogos. La frase quedó de cuando solo había dos idiomas.

**Texto propuesto:**

```markdown
The menu offers Undo, Redo, Cut, Copy, Paste, Select all and Delete, each with its icon and its label in every shipped interface language (currently English, Spanish, German, French, Italian and Portuguese).
```

`AGENTS.md` es un archivo de control local protegido: no debe commitearse. Este cambio requiere tu autorización expresa.

---

### 13. La tabla de FAQ promete atajos pero no enlaza la página de atajos

**Ubicación:** `README.md:475-480`; `README.es.md:473-478`.

**Qué está mal:** El párrafo introductorio dice «For usage guides, settings, keyboard shortcuts, safety details and troubleshooting» y la tabla incluye uso, configuración, operaciones, instalación y solución de problemas, pero no la página `Keyboard-Shortcuts` de la wiki, que existe y es la referencia completa. El lector no tiene un enlace directo a la guía que el texto promete.

**Texto propuesto (EN):**

```markdown
| [Keyboard Shortcuts](https://github.com/CyberGems/CyberFiles/wiki/Keyboard-Shortcuts) | Full key map, including Ctrl+J, Ctrl+Z, Ctrl+H/E/B/G, Alt+1/2/3 and Alt+W |
```

**Texto propuesto (ES):**

```markdown
| [Atajos de teclado](https://github.com/CyberGems/CyberFiles/wiki/Keyboard-Shortcuts-es) | Mapa completo de teclas, incluidos Ctrl+J, Ctrl+Z, Ctrl+H/E/B/G, Alt+1/2/3 y Alt+W |
```

---

### 14. La licencia del manifiesto winget no coincide con la del proyecto

**Ubicación:** `winget-locale.yaml:7`.

**Qué está mal:** El manifiesto declara `License: GPL-3.0-or-later`, mientras que `package.json:6` declara `GPL-3.0-only`, el README dice «GNU General Public License v3.0» y `LICENSE` reproduce la GPLv3 sin una cláusula «or later». Un manifiesto winget con una licencia más permisiva que la del proyecto es información incorrecta para el usuario y para el repositorio winget-pkgs.

**Texto propuesto:**

```yaml
License: GPL-3.0-only
```

Si la intención real es «or later», habría que cambiarlo en `package.json`, README y LICENSE de forma coordinada; hoy la fuente de verdad es `GPL-3.0-only`.

---

### 15. La wiki dice que el bloqueo de estilo está activado por defecto; el código y el README dicen que está desactivado

**Ubicación:** wiki `Settings` y `Settings-es`, tabla «Folders», fila «Keep style between folders (Lock)» / «Mantener el estilo entre carpetas (Bloqueo)».

**Qué está mal:** La wiki muestra `Default: On`. En el código, `src/App.tsx:456-459` devuelve `true` solo si `localStorage` contiene `'true'`, así que el valor inicial es `false` (desactivado). El README (`README.md:134` y `README.es.md:134`, «Folder style Lock (off by default)» / «Bloqueo de estilo de carpeta (desactivado por defecto)») coincide con el código. La wiki está al revés.

**Texto propuesto:** Cambiar el valor por defecto de esa fila a **Off** / **Desactivado** en ambas páginas, y ajustar la descripción si hace falta para que diga que, al activarlo, se conservan vista, orden y anchos de columna al navegar.

> La wiki es un repositorio separado (`../CyberFiles.wiki`); este punto no se puede corregir desde el repositorio de la app.

---

### 16. La guía de instalación de la wiki repite las instrucciones obsoletas del release

**Ubicación:** wiki `Installation-and-Setup`, secciones «Download and install a release» y «Future releases»; `Installation-and-Setup-es` en las mismas secciones.

**Qué está mal:** Repite que el mensaje de la etiqueta se convierte en el resumen y que las versiones que deben coincidir son solo `package.json` y `src-tauri/tauri.conf.json`. Es el mismo error del punto 2, pero en la guía que el README enlaza para instalar. También presenta el instalador de seis idiomas como si ya estuviera en la release descargable, con el mismo desfase del punto 4.

**Texto propuesto:** Aplicar en la wiki el mismo texto corregido del punto 2 (plantilla `.github/release-template.md` y las cuatro versiones) y, hasta que se publique la próxima versión, calificar la frase de los seis idiomas igual que en el README. Mantener `Installation-and-Setup` y `Installation-and-Setup-es` sincronizadas.

---

### 17. Erratas y concordancia en `PRIVACY.es.md`

**Ubicación:** `PRIVACY.es.md:3`, `PRIVACY.es.md:9` y `PRIVACY.es.md:21`.

**Qué está mal:** Hay errores de concordancia y conjugación: «Nunca envía tu rutas» (dos veces; debe ser «tus rutas») y «las carpetas y rutas que introdujes en la app» (debe ser «que introduzcas» o «que introduces»). No cambian el significado, pero restan credibilidad a la declaración de privacidad.

**Texto propuesto:**

```markdown
Nunca envía tus rutas, preferencias de vista o copias de seguridad a su autor ni a nadie más.
...
Ninguna envía tus rutas, preferencias de vista o copias de seguridad.
...
CyberFiles lee las carpetas y rutas que introduzcas en la app.
```

---

## P3 — Pulido y estructura

### 18. El árbol de arquitectura del README ya no describe los módulos actuales

**Ubicación:** `README.md:267-280`; `README.es.md:265-278`.

**Qué está mal:** El árbol solo lista `main.rs` y tres archivos `windows_*.rs`, pero `src-tauri/src` contiene también `languages.rs`, `update_download.rs`, `github_star.rs`, `windows_folder_handler.rs`, `windows_notification_area.rs`, `windows_shell_menu.rs` y `windows_thumbnails.rs`; tampoco aparece `installer.nsh`, que es relevante para la documentación del instalador. La línea de `scripts/` dice solo «Portable packaging and dev server helper», aunque el directorio también contiene `check-i18n.cjs`, `check-i18n.test.mjs`, `sync-languages.mjs`, `smoke.mjs`, `check-light-theme.mjs`, `generate-installer-art.py` y `check-github-star.mjs`.

**Texto propuesto:** Añadir al árbol, como mínimo, `src-tauri/src/languages.rs`, `src-tauri/src/update_download.rs`, `src-tauri/src/windows_folder_handler.rs` y `src-tauri/installer.nsh`, y ampliar la descripción de `scripts/`:

```text
├── scripts/                    Portable packaging, i18n checks, smoke tests and dev helpers
```

Si se prefiere no mantener un inventario completo, cambiar la etiqueta del bloque por «Selected files» / «Archivos seleccionados» para que no parezca exhaustivo.

---

### 19. La guía de traducciones enlazada no incluye CyberFiles

**Ubicación:** `README.md:353` y `README.es.md:353` (enlace a `https://cybergems.org/translations/` y `https://cybergems.org/es/translations/`).

**Qué está mal:** La página existe, pero su lista de guías de traducción incluye diez apps de la suite y no incluye CyberFiles. El enlace resuelve, pero no lleva a la guía de este proyecto; el README sí enlaza después la página correcta de la wiki (`Languages-and-Localization` / `-es`).

**Texto propuesto:** Sustituir el enlace genérico por la guía específica:

```markdown
See the [translation guide](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization).
```

```markdown
Consulta la [guía de traducciones](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization-es).
```

Alternativamente, añadir CyberFiles a la página de `cybergems.org/translations` (fuera de este repositorio) y conservar el enlace genérico.

---

## Comprobaciones que sí pasaron

- **Rutas locales:** todos los assets locales enlazados desde los README existen (`docs/screenshots/main-en.png`, `docs/screenshots/main-es.png`, `assets/donate/btc.svg`, `eth.svg`, `usdt.svg`, `ltc.svg`, `doge.svg`, `qr-btc.png`, `qr-eth.png`, `qr-usdt-tron.png`, `qr-ltc.png`, `qr-doge.png`, `LICENSE`, `PRIVACY.md`, `PRIVACY.es.md`, `AI-DISCLOSURE.md`, `AI-DISCLOSURE.es.md`, `THIRD_PARTY_NOTICES.md`).
- **Enlaces de wiki:** `Home`, `Home-es`, `How-Do-You-Use`, `How-Do-You-Use-es`, `Settings`, `Settings-es`, `File-Operations-and-Safety`, `File-Operations-and-Safety-es`, `Installation-and-Setup`, `Installation-and-Setup-es`, `Troubleshooting`, `Troubleshooting-es`, `Languages-and-Localization`, `Languages-and-Localization-es` y `Keyboard-Shortcuts` resuelven.
- **Comandos del README:** `npm ci`, `npm run dev`, `npm test`, `npm run test:native`, `npm run check`, `npm run i18n:check`, `npm run build:desktop`, `npm run build:installer` y `npm run build:portable` existen en `package.json`; `dev`, `dev:desktop` y `dev:vite-internal` también.
- **Requisitos:** Node.js 22+ y Node 24 en CI/release son coherentes con `ci.yml` y `release.yml`; el target `x86_64-pc-windows-msvc` y NSIS también aparecen en los workflows.
- **Instalador:** `src-tauri/tauri.conf.json` tiene `installMode: "both"`, `displayLanguageSelector: true` y los seis idiomas (`English`, `Spanish`, `German`, `French`, `Italian`, `PortugueseBR`); `src-tauri/installer.nsh` tiene los `LangString` de los seis idiomas y los IDs 1033/1034/1031/1036/1040/1046 correctos.
- **Idiomas de la app:** `src/locales/languages.json` registra seis idiomas, con `pt` → `pt-BR` y `PortugueseBR`; `translations.ts` importa los seis catálogos.
- **Capturas:** las dos capturas existen y muestran el layout de doble panel, la barra lateral, las barras de capacidad y la vista previa Markdown que describen los README; no se evaluó si la interfaz de la captura está actualizada respecto a cada control menor.

## Cierre (2026-12-06)

Revisión de los 19 puntos contra el estado actual del repositorio, la wiki y la release publicada. No ha hecho falta editar ningún documento: las correcciones ya estaban aplicadas.

| Puntos | Cómo quedaron resueltos |
|---|---|
| 1, 2, 3, 7, 8, 9, 11, 13, 17, 18, 19 | Commit `f07d4a2` (“Correct installer name, release process, update table and data locations in docs”): nombre del instalador, cuerpo del release desde la plantilla, actualización portable, `Ctrl+J`, encabezados españoles, ubicaciones de datos, secretos opcionales, enlace de atajos, erratas y árbol de arquitectura. |
| 4 y 6 | Commit `d12bf1f` preparó `0.13.0` con el CHANGELOG y la plantilla de release bilingües; la release `v0.13.0` se publicó el 2026-12-06 con los seis idiomas y el instalador multilingüe, así que el README ya describe lo que realmente se descarga. |
| 5 y 10 | Commit `f07d4a2` eliminó los restos de AI Studio: `.env.example` y `metadata.json` ya no existen. |
| 12 | El `AGENTS.md` local ya dice que cada etiqueta del menú debe estar en todos los idiomas enviados (los seis actuales). Al ser un archivo de control protegido y excluido de git, no se ha modificado. |
| 14 | Commit `c4910c6` alineó `winget-locale.yaml` con `License: GPL-3.0-only`, la fuente de verdad de `package.json` y `LICENSE`. |
| 15 y 16 | Commit de la wiki `541edce` (“Correct release tagging instructions and style-lock default”): `Settings` / `Settings-es` muestran el bloqueo de estilo como **Off** / **Desactivado**, y `Installation-and-Setup` / `-es` usan la plantilla de release y las cuatro versiones que deben coincidir. |

Decisión: conservar este archivo en git como constancia de la auditoría y de su resolución, igual que en CyberFeeds y CyberLauncher. No se toca código de la aplicación y no quedan propuestas pendientes.
