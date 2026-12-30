<!-- release-version: 0.15.0 -->
<!-- Update release-version with the template; it must match package.json, the newest CHANGELOG.md section and the release tag. -->
<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberFiles/main/public/icon.png" width="120" alt="CyberFiles">
</p>

## 📁 CyberFiles {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- LENGTH: GitHub cuts release bodies around 10,000 characters on the releases list page and can split a link or table there, so keep this rendered body under 9,700 characters. `node .github/scripts/validate-release-summary.mjs` enforces it. -->
<!-- changelog-summary:start -->
Ten accent tints and live theme previews refresh the interface, a searchable shortcuts guide and rebuilt welcome flow speed up onboarding, and the toolbar, Settings, operations panel, Recycle Bin and tray pin tip receive focused usability and accessibility fixes.
<!-- changelog-summary:end -->

---

### ✨ Key Features & Highlights

**New features**

- 🎨 **Ten accent tints with live previews**: choose Cyan, Coral, Blue, Violet, Pink, Green, Amber, Rose, Red or Silver in the CyberFiles, Gray and Light themes, watch each theme repaint in a mini-window preview, and get a brand mark that follows the active tint. Teal becomes coral and action hovers stay readable in the light theme.
- 🚀 **A rebuilt welcome flow**: the first-run guide moves through Appearance, Setup and Ready, applies Explorer integration on every exit, traps focus, supports arrows and Enter and keeps its height. Settings gains a searchable Welcome guide row, and the installer adds a localized Start with Windows page.
- ⌨️ **Searchable shortcuts guide**: the shortcuts sheet is grouped and filters by action, key or group ignoring case and accents, with Esc clearing the query first. Open it with `?`, the toolbar, the status bar, the title bar More menu or the tray Help menu.

**Improvements**

- 🎯 **Keyboard and dialog polish**: Copy path moves to `Alt+C`, dialogs restore focus to the control that opened them, and Esc closes Settings even while the shortcut recorder has focus.
- ⚙️ **Settings redesign**: every tab gets a title and description, every group gets help text, Close moves to the foot of the tab rail and a footer shows the brand, version and About link. A tinted Saved indicator confirms changes without flashing.
- 🧰 **Toolbar and pane workflow**: the header organizes into three zones with the view menu centered, one overflow menu serves the command bar and pane action bar, the layout toggle becomes a split button, lister view modes move into each pane filter bar with Flat view, and titlebar buttons drag the window.
- 📊 **Accessible operations panel**: the panel is a labelled non-modal dialog with live status announcements and progressbar roles, progress slides while scanning, metrics stack on narrow panels, errors and cancelled transfers follow the active language, archive passwords can be revealed, and clearing history asks for a second click.
- 📌 **Tray pin tip refinements**: scheduling and persistence move to the backend, its buttons dismiss the tip immediately, the card sits against the taskbar with softer shadows, and the accent highlight behind the dragged icon is gone.

**Fixes**

- 🗑️ **Recycle Bin and sidebar fixes**: the Recycle Bin size appears beside its Empty action while the title keeps full width until hover, and the disabled tooltip and drive-row keyboard guard are fixed.

**Security**

- 🛡️ **Security hardening**: the webview enforces a content security policy, link opening is limited to CyberGems hosts, and the unused process plugin permission is removed.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Diez tonos de acento y vistas previas de tema en vivo renuevan la interfaz, una guía de atajos con búsqueda y un flujo de bienvenida reconstruido agilizan el inicio, y la barra de herramientas, Configuración, el panel de operaciones, la Papelera y el consejo de anclaje de la bandeja reciben mejoras de uso y accesibilidad.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🎨 **Diez tonos de acento con vistas previas en vivo**: elige Cian, Coral, Azul, Violeta, Fucsia, Verde, Ámbar, Rosa, Rojo o Plata en los temas CyberFiles, Gray y Light, ve cada tema repintado en una mini vista previa y obtén una marca que sigue el tono activo. El verde azulado pasa a coral y el hover de acciones sigue legible en el tema claro.
- 🚀 **Un flujo de bienvenida reconstruido**: la guía de primer inicio recorre Apariencia, Configuración y Listo, aplica la integración con el Explorador en cada salida, confina el foco, admite flechas e Intro y mantiene la altura. Configuración añade una fila buscable de Guía de bienvenida, y el instalador añade una página localizada de Iniciar con Windows.
- ⌨️ **Guía de atajos con búsqueda**: la hoja de atajos está agrupada y filtra por acción, tecla o grupo sin distinguir mayúsculas ni acentos, y Esc limpia la consulta antes de cerrarla. Ábrela con `?`, la barra de herramientas, el menú Más de la barra de título o el menú Ayuda de la bandeja.

**Mejoras**

- 🎯 **Mejoras de teclado y diálogos**: Copiar ruta pasa a `Alt+C`, los diálogos restauran el foco al control que los abrió y Esc cierra Configuración incluso con el grabador enfocado.
- ⚙️ **Rediseño de Configuración**: cada pestaña recibe título y descripción, cada grupo texto de ayuda, Cerrar pasa al pie de las pestañas y un pie muestra la marca, la versión y el enlace Acerca de. Un indicador Guardado con tinte confirma los cambios sin destellar.
- 🧰 **Barra de herramientas y paneles**: la cabecera se organiza en tres zonas con el menú de vistas centrado, un menú de desbordamiento sirve a la barra de comandos y a la de acciones del panel, el conmutador de diseño pasa a botón dividido, los modos del listador pasan a la barra de filtro de cada panel con la vista plana, y los botones de la barra de título arrastran la ventana.
- 📊 **Panel de operaciones accesible**: el panel es un diálogo no modal etiquetado con anuncios de estado en vivo y semántica de progreso, el progreso se desliza durante el escaneo, las métricas se apilan en paneles estrechos, los errores y transferencias canceladas siguen el idioma activo, las contraseñas de archivo se pueden mostrar, y borrar el historial pide un segundo clic.
- 📌 **Ajustes del consejo de anclaje de la bandeja**: la programación y la persistencia pasan al backend, sus botones descartan el consejo de inmediato, la tarjeta se apoya en la barra de tareas con sombras más suaves y desaparece el resaltado de acento tras el icono arrastrado.

**Correcciones**

- 🗑️ **Papelera y correcciones de la barra lateral**: el tamaño de la Papelera aparece junto a su acción Vaciar mientras el título conserva todo el ancho hasta el cursor, y se corrigen el tooltip desactivado y la guarda de teclado de las filas de unidad.

**Seguridad**

- 🛡️ **Seguridad reforzada**: el webview aplica una política de seguridad de contenidos, la apertura de enlaces se limita a hosts de CyberGems y se elimina un permiso de procesos sin uso.

### ℹ️ Antes de instalar

- **Windows:** esta versión no está firmada. Si SmartScreen avisa, elige **Más información › Ejecutar de todas formas**. Con Smart App Control activado, Windows bloquea programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica el SHA256 de abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. If SmartScreen warns, choose **More info › Run anyway**. With Smart App Control on, Windows blocks unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the SHA256.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberFiles_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/CyberFiles_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup) | Windows 10 / 11 (x64) |
| **[`CyberFiles_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/CyberFiles_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Archive** (no installation; settings stay beside the app) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. One or two antivirus providers may flag a safe file while the rest clear it; that is usually a false alarm. The software is threat-free and the [source code is public](https://github.com/CyberGems/CyberFiles). Compare the SHA-256 below with your download.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro mientras los demás lo dan por limpio; suele ser una falsa alarma. El software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberFiles). Compara el SHA-256 de abajo con tu descarga.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```

**VirusTotal scan**: {{VT_SCAN_STATUS}}


Checksums are also in [SHA256SUMS.txt](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Changelog:** [CHANGELOG.md](https://github.com/CyberGems/CyberFiles/blob/main/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*