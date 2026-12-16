<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberFiles/main/public/icon.png" width="120" alt="CyberFiles">
</p>

## 📁 CyberFiles {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Dropping files on the address bar now navigates to their folder or opens the file you type with its default app, while folder tabs reveal on hover, window size and scale survive restores, and the installer header, update notice and recovery checks are cleaner.
<!-- changelog-summary:end -->

> **New to CyberFiles?** A dual-pane Windows file manager with tabs, queued copy and move operations you can pause or undo, archive tools, and previews powered by the real Windows Shell.

---

### ✨ Key Features & Highlights

- 📍 **Drop to navigate**: drop a file or folder on the address bar to enter its folder or reveal the dropped file with it selected; dropping several items resolves only when they share one folder, and failures show a toast.
- 📄 **Typed paths open files**: pasting or typing a file path now opens it with its Windows default app instead of reporting it is not a folder; short paths also navigate correctly.
- 🗂️ **Hover to reveal tabs**: partially clipped folder tabs slide into view when you hover the tab bar.
- 🪟 **Window state that survives**: the saved display scale is used when restoring, stale coordinates are ignored, and two saved-layout bugs are fixed.
- 🔔 **Suite-standard update notice**: the titlebar control drops its custom border and gains the suite hover zoom, skipped under reduced motion.
- 🛡️ **Safer recovery**: a snapshot with invalid tabs or a broken timestamp is refused instead of crashing when it is offered.
- 🌐 **Language and rename fixes**: recent renames no longer miss descendants when a separator appears in the name, and the language hook runs before early returns.
- ✨ **Smaller fixes**: the installer header glitch is gone, file sizes and unique names are corrected, and eight stale callbacks are fixed so search and shortcuts stay in sync.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Al soltar archivos en la barra de direcciones ahora navegas a su carpeta, y las rutas que escribes abren el archivo con la app predeterminada; las pestañas se revelan al pasar el cursor, el tamaño y la escala de la ventana se conservan al restaurar, y mejoran el encabezado del instalador, el aviso de actualización y la recuperación.

> **¿Nuevo en CyberFiles?** Un gestor de archivos Windows de doble panel, con pestañas, operaciones de copia y movimiento en cola que puedes pausar o deshacer, herramientas de archivos comprimidos y vistas previas con el Shell real de Windows.

---

### ✨ Novedades destacadas

- 📍 **Arrastrar para navegar**: suelta un archivo o carpeta en la barra de direcciones para entrar en su carpeta o ver el archivo soltado seleccionado; varios elementos solo se aceptan si comparten una carpeta, y los fallos se muestran en un aviso.
- 📄 **Las rutas escritas abren archivos**: pegar o escribir la ruta de un archivo lo abre con la app predeterminada de Windows en lugar de decir que no es una carpeta; las rutas cortas también navegan correctamente.
- 🗂️ **Pestañas visibles al pasar el cursor**: las pestañas de carpetas parcialmente recortadas se muestran al pasar el cursor por la barra.
- 🪟 **Estado de la ventana que se conserva**: se usa la escala guardada al restaurar, se ignoran coordenadas obsoletas y se corrigen dos errores del diseño guardado.
- 🔔 **Aviso de actualización acorde a la suite**: el control de la barra de título pierde su borde propio y añade el zoom al pasar el cursor, desactivado con movimiento reducido.
- 🛡️ **Recuperación más segura**: se rechaza una instantánea con pestañas inválidas o una fecha rota en lugar de fallar al ofrecerla.
- 🌐 **Correcciones de idioma y renombrado**: los renombres recientes ya no omiten descendientes cuando el nombre contiene un separador, y el hook de idioma se ejecuta antes de las salidas anticipadas.
- ✨ **Arreglos menores**: desaparece el fallo del encabezado del instalador, se corrigen los tamaños de archivo y los nombres únicos, y se arreglan ocho callbacks obsoletos para mantener sincronizados la búsqueda y los atajos.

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