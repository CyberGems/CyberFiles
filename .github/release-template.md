<!-- release-version: 0.15.0 -->
<!-- Update release-version with the template; it must match package.json, the newest CHANGELOG.md section and the release tag. -->
<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberFiles/main/public/icon.png" width="120" alt="CyberFiles">
</p>

## 📁 CyberFiles {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Ten accent tints and live theme previews refresh the interface, a searchable shortcuts guide and rebuilt welcome flow speed up onboarding, and the toolbar, Settings, operations panel, Recycle Bin and tray pin tip receive focused usability and accessibility fixes.
<!-- changelog-summary:end -->

> **New to CyberFiles?** A dual-pane Windows file manager with tabs, queued copy and move operations you can pause or undo, archive tools, and previews powered by the real Windows Shell.

---

### ✨ Key Features & Highlights

**New features**

- 🎨 **Ten accent tints with live previews**: choose Cyan, Coral, Blue, Violet, Pink, Green, Amber, Rose, Red or Silver in the CyberFiles, Gray and Light themes, watch each theme repaint in a mini-window preview, and get an in-app brand mark that follows the active theme and tint. Teal is replaced by coral, and action hovers stay readable in the light theme.
- 🚀 **A rebuilt welcome flow**: the first-run guide moves through Appearance, Setup and Ready, applies Explorer integration on every exit, traps focus, supports arrow and Enter navigation and keeps its height steady between steps. Settings gains a searchable Welcome guide row, and the installer adds a localized Start with Windows page that mirrors existing entries on upgrades.
- ⌨️ **Searchable shortcuts guide**: the shortcuts sheet is grouped and filters by action, key or group while ignoring case and accents, with Esc clearing the query before closing. Open it with `?`, the toolbar, the status bar, the title bar More menu or the tray Help menu.
- 💛 **Support the project**: release notes now include a donation link in their footer.

**Improvements**

- 🎯 **Keyboard and dialog polish**: Copy path moves to `Alt+C`, dialogs restore focus to the control that opened them when they close, and Esc closes Settings even while the shortcut recorder has focus.
- ⚙️ **Settings redesign**: every tab gets a title and description, every group gets help text, typography and separators are unified, Close moves to the foot of the tab rail and a footer shows the brand, version and About link. A tinted Saved indicator confirms changes without flashing when Settings opens.
- 🧰 **Toolbar and pane workflow**: the header organizes into three zones with the view menu centered, labels collapse to icons before groups hide, one overflow menu serves the command bar and pane action bar, the layout toggle becomes a split button, lister view modes move into each pane filter bar with Flat view beside them, pane action buttons lose their resting outlines and the window can be dragged from titlebar buttons.
- 📊 **Accessible operations panel**: the panel is a labelled non-modal dialog with live status announcements and progressbar semantics, progress slides while scanning, metrics stack on narrow panels, errors and cancelled transfers follow the active language, archive passwords can be revealed, durations include hours and sub-second values, and clearing history asks for a second click.
- 📌 **Tray pin tip refinements**: scheduling and persistence move to the backend, its buttons dismiss the tip immediately, the card sits against the taskbar with softer shadows, its animation matches the suite and the accent highlight behind the dragged icon is gone.

**Fixes**

- 🗑️ **Recycle Bin and sidebar fixes**: the Recycle Bin size appears beside its Empty action while the title keeps its full width until hover, and the disabled Recycle Bin tooltip and drive-row keyboard guard are fixed.

**Security**

- 🛡️ **Security hardening**: the webview enforces a content security policy, link opening is limited to CyberGems hosts, and the unused process plugin permission is removed.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Diez tonos de acento y vistas previas de tema en vivo renuevan la interfaz, una guía de atajos con búsqueda y un flujo de bienvenida reconstruido agilizan el inicio, y la barra de herramientas, Configuración, el panel de operaciones, la Papelera y el consejo de anclaje de la bandeja reciben mejoras de uso y accesibilidad.

> **¿Nuevo en CyberFiles?** Un gestor de archivos Windows de doble panel, con pestañas, operaciones de copia y movimiento en cola que puedes pausar o deshacer, herramientas de archivos comprimidos y vistas previas con el Shell real de Windows.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🎨 **Diez tonos de acento con vistas previas en vivo**: elige Cian, Coral, Azul, Violeta, Fucsia, Verde, Ámbar, Rosa, Rojo o Plata en los temas CyberFiles, Gray y Light, ve cada tema repintado en una vista previa en miniatura y obtén una marca de la app que sigue el tema y el tono activos. El verde azulado se sustituye por coral, y el hover de acciones sigue siendo legible en el tema claro.
- 🚀 **Un flujo de bienvenida reconstruido**: la guía de primer inicio recorre Apariencia, Configuración y Listo, aplica la integración con el Explorador en cada salida, confina el foco, admite navegación con flechas e Intro y mantiene la misma altura entre pasos. Configuración añade una fila buscable de Guía de bienvenida, y el instalador añade una página localizada de Iniciar con Windows que refleja las entradas existentes en las actualizaciones.
- ⌨️ **Guía de atajos con búsqueda**: la hoja de atajos está agrupada y filtra por acción, tecla o grupo sin distinguir mayúsculas ni acentos, y Esc limpia la consulta antes de cerrarla. Ábrela con `?`, la barra de herramientas, la barra de estado, el menú Más de la barra de título o el menú Ayuda de la bandeja.
- 💛 **Apoya el proyecto**: las notas de la versión incluyen ahora un enlace de donación en el pie.

**Mejoras**

- 🎯 **Mejoras de teclado y diálogos**: Copiar ruta pasa a `Alt+C`, los diálogos restauran el foco al control que los abrió al cerrarse y Esc cierra Configuración incluso con el grabador de atajos enfocado.
- ⚙️ **Rediseño de Configuración**: cada pestaña recibe un título y una descripción, cada grupo recibe texto de ayuda, se unifican tipografía y separadores, Cerrar pasa al pie de la barra de pestañas y un pie muestra la marca, la versión y el enlace Acerca de. Un indicador Guardado con tinte confirma los cambios sin destellar al abrir Configuración.
- 🧰 **Barra de herramientas y paneles**: la cabecera se organiza en tres zonas con el menú de vistas centrado, las etiquetas se colapsan a iconos antes de ocultar grupos, un menú de desbordamiento sirve a la barra de comandos y a la barra de acciones del panel, el conmutador de diseño pasa a botón dividido, los modos del listador se mueven a la barra de filtro de cada panel con la vista plana al lado, los botones de acción del panel pierden sus contornos en reposo y la ventana se puede arrastrar desde los botones de la barra de título.
- 📊 **Panel de operaciones accesible**: el panel es un diálogo no modal etiquetado con anuncios de estado en vivo y semántica de barra de progreso, el progreso se desliza durante el escaneo, las métricas se apilan en paneles estrechos, los errores y transferencias canceladas siguen el idioma activo, las contraseñas de archivo se pueden mostrar, las duraciones incluyen horas y valores de menos de un segundo, y borrar el historial pide un segundo clic.
- 📌 **Ajustes del consejo de anclaje de la bandeja**: la programación y la persistencia pasan al backend, sus botones descartan el consejo de inmediato, la tarjeta se apoya en la barra de tareas con sombras más suaves, su animación coincide con la de la suite y desaparece el resaltado de acento tras el icono arrastrado.

**Correcciones**

- 🗑️ **Papelera y correcciones de la barra lateral**: el tamaño de la Papelera aparece junto a su acción Vaciar mientras el título conserva todo el ancho hasta pasar el cursor, y se corrigen el tooltip desactivado de la Papelera y la guarda de teclado de las filas de unidad.

**Seguridad**

- 🛡️ **Seguridad reforzada**: el webview aplica una política de seguridad de contenidos, la apertura de enlaces se limita a los hosts de CyberGems y se elimina el permiso del plugin de procesos sin uso.

### ℹ️ Antes de instalar

- **Windows:** esta versión aún no está firmada digitalmente. SmartScreen puede avisar antes de ejecutarla: **Más información › Ejecutar de todas formas**. Cuando Smart App Control está activado, Windows rechaza programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica la descarga con los checksums SHA256 que aparecen más abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. SmartScreen may ask before it runs: **More info › Run anyway**. Where Smart App Control is on, Windows refuses unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the download with the SHA256 checksums below.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now. Same files as in **Assets** at the bottom of this page.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberFiles_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/CyberFiles_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS setup with Start Menu, Desktop & Startup options) | Windows 10 / 11 (x64) |
| **[`CyberFiles_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/CyberFiles_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Archive** (Extract and run without installation. Settings stay beside the app.) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. Sometimes one or two antivirus providers flag a safe file while the rest clear it; that is usually a false alarm. Our software is threat-free and the [source code is public](https://github.com/CyberGems/CyberFiles), so anyone can check it. Compare the SHA-256 below with your download and use only the links on this page.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro como amenaza, mientras los demás lo dan por limpio; suele ser una falsa alarma. Nuestro software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberFiles), cualquiera puede comprobarlo. Compara el SHA-256 de abajo con tu descarga y usa solo los enlaces de esta página.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```

**VirusTotal scan**: {{VT_SCAN_STATUS}}


The checksums are also available as a downloadable [SHA256SUMS.txt](https://github.com/CyberGems/CyberFiles/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Full changelog:** browse every version in [CHANGELOG.md](https://github.com/CyberGems/CyberFiles/blob/main/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*