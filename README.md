<p align="center">
  English · <a href="./README.es.md">Español</a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles">
    <img src="https://cybergems.org/banners/cyberfiles.png" alt="A fast, tabbed dual-pane file manager" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles/releases/latest"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCyberGems%2FCyberFiles%2Fmain%2Fpackage.json&query=%24.version&prefix=%20Download%20v&suffix=%20&style=for-the-badge&label=&labelColor=0891B2&color=0891B2" alt="Download Latest Release" /><img src="https://img.shields.io/badge/Windows_10%2F11_(64--bit)-2563EB?style=for-the-badge" alt="Windows 10/11 (64-bit)" /></a>
  &nbsp;<a href="https://github.com/CyberGems/CyberFiles/releases"><img src="https://img.shields.io/badge/All_releases-30363D?style=for-the-badge&logo=github&logoColor=white" alt="All Releases" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-GPL--3.0-1F2428.svg?style=flat-square&color=334155" alt="License" />&nbsp;
  <img src="https://img.shields.io/badge/Platform-Windows_10%2F11-1F2428.svg?style=flat-square&color=334155" alt="Platform" />&nbsp;
  <img src="https://img.shields.io/badge/Tauri-2.x-1F2428.svg?style=flat-square&logo=tauri&logoColor=white&color=334155" alt="Tauri" />&nbsp;
  <img src="https://img.shields.io/badge/React-19-1F2428.svg?style=flat-square&logo=react&logoColor=white&color=334155" alt="React" />&nbsp;
  <a href="https://github.com/CyberGems/CyberFiles/wiki"><img src="https://img.shields.io/badge/Wiki-Documentation-1F2428?style=flat-square&logo=gitbook&logoColor=white&color=334155" alt="Wiki" /></a>&nbsp;
  <a href="https://github.com/CyberGems/CyberFiles/blob/main/CHANGELOG.md"><img src="https://img.shields.io/badge/Changelog-475569?style=flat-square" alt="Changelog" /></a>
</p>

---

<div align="center">

### A dual-pane file manager for Windows built for keyboard-first work.

</div>

---

## 📑 Table of Contents

- [👋 Introduction](#-introduction)
- [🖼️ Screenshots](#️-screenshots)
- [🗂️ Why CyberFiles?](#️-why-cyberfiles)
- [✨ Key Features](#-key-features)
- [⬇️ Installation](#️-installation)
- [🧭 Using the App](#-using-the-app)
- [🛠️ Tech Stack & Architecture](#️-tech-stack--architecture)
- [⌨️ Keyboard Shortcuts](#️-keyboard-shortcuts)
- [⭐ Give CyberFiles a Star](#-give-cyberfiles-a-star)
- [❤️ Donate](#️-donate)
- [📄 License](#-license)
- [❓ FAQ](#-faq)
- [🔗 See also](#-see-also)

<details>
<summary><strong>🔗 Related links (outside this README)</strong></summary>

- 🌐 [CyberFiles on GitHub](https://github.com/CyberGems/CyberFiles) — source code, issues and release notes
- 📚 [Documentation & FAQ — Wiki](https://github.com/CyberGems/CyberFiles/wiki) — troubleshooting and deep-dives
- 💾 [Releases](https://github.com/CyberGems/CyberFiles/releases) — installers, portable builds and changelog
- 🟣 [CyberGems suite](https://github.com/CyberGems) — all open-source apps

</details>

---

## 👋 Introduction

Windows Explorer gives you one pane, one tab and a dialog for everything. CyberFiles keeps two folders side by side, each with its own tabs and history, and lets the keyboard do most of the work: queued copy and move operations you can pause, cancel or undo, ZIP and RAR tools, a Recents list of what you just opened, and a properties panel that previews text, images, PDFs, media and archives. Drive discovery, native file icons, the Recycle Bin and the Windows properties dialog go through the real Windows Shell rather than an imitation. Built with **Tauri 2**, **Rust**, **React** and **TypeScript**.

*Free and open source (GPL-3.0-only): no ads, no tracking, no telemetry, no account. Everything runs on your PC.*

- **Privacy:** see [PRIVACY.md](PRIVACY.md). CyberFiles does not send your data anywhere by itself. The only automatic connections are listed there, and none of them carries personal data.

> 🌐 The interface supports multiple languages. See [Languages and localization](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization) for the current list and how to switch.

---

## 🖼️ Screenshots

<img src="./docs/screenshots/main-en.png" alt="CyberFiles dual-pane window showing Project Orion folders, sidebar locations and file preview" />

_Dual-pane workspace in the CyberFiles dark theme with Quick Access, drive capacity bars and live Markdown preview in the Properties panel._

See the full screenshot gallery on [cybergems.org](https://cybergems.org/apps/cyberfiles#screenshots).

---

## 🗂️ Why CyberFiles?

Most Windows file managers either hide the second pane behind a paid tier or wrap basic operations in layers of dialogs. CyberFiles keeps the classic two-pane workflow, adds tabs and workspaces on top of it, and shows what is happening with every copy, move and delete.

| Need | Solution |
|---|---|
| Work in two folders at once | Dual vertical, dual horizontal or single-pane layouts, each pane with its own tabs |
| Keep a workflow across restarts | Saved layouts, tab sessions and workspaces, restored at startup if you want |
| Get back to the file you just previewed | A Recents location fed by CyberFiles' own access log, with a last-opened column |
| Move a lot of files safely | Queued operations with progress, pause, cancel, per-item errors and undo history |
| See inside a file without opening it | Properties panel with text, code, Markdown, HTML, image, PDF, media playback and archive previews |
| Handle archives in place | Preview and extract ZIP and RAR, including password-protected archives, and create ZIP files |
| Find things fast | Command palette, in-pane filter, global file finder with patterns and regular expressions |
| Tame a messy folder tree | Quick Access, folder tree, flat view, saved per-folder styles, custom folder icons |
| Stay out of the way | System tray, configurable global shortcut, single instance, remembered window placement |

---

## ✨ Key Features

### 🗂️ Panes, Tabs & Workspaces
- **Three layouts**: dual vertical, dual horizontal and single pane, with a draggable divider between panes
- **Independent tabs**: each pane keeps its own tabs, navigation history, filter and selection
- **Tab control**: duplicate, rename, color, lock or reopen tabs from the tab menu; place the tab bar above, below, left or right; choose horizontal or vertical tabs with automatic, fixed or equal widths
- **Tabs list**: a button on the tab bar opens every open tab with search by name or path, letting you jump to any of them or close them one by one or all at once; when the bar fills up, scroll arrows keep every tab reachable and partially clipped tabs slide into view on hover
- **New tab content**: choose whether a new tab opens the default folder, the current folder, a duplicate of the tab, your home folder, an empty tab or a specific location
- **Layouts, sessions and workspaces**: save the current layout, save a tab session, and combine both into a workspace that restores in one step
- **Startup behavior**: continue where you left off, open This PC, or load a saved session, chosen in Settings or the welcome screen
- **Unsaved change prompts**: saving, updating or discarding pending layout and session changes when you close the window
- **Crash recovery**: the open tabs, their history and active filters are snapshotted to disk continuously through atomic writes, so after a forced close or a power cut the next launch offers to restore them, comparing what was in flight against the last saved session; with multiple instances allowed, the snapshot is shared and the last writer wins

### 📁 Browsing & Views
- **This PC view**: drives, connected portable devices (MTP/PTP), common Windows folders, network locations and advanced Windows folders in one place
- **Portable devices (MTP/PTP)**: phones, tablets and cameras appear in This PC and the sidebar without duplicating USB drive letters; browse `mtp:\` paths, view thumbnails and file previews, run queued transfers with progress, get live connect/disconnect notifications (with USB mode refresh and locked-device guidance), and confirm permanent deletions explicitly
- **Network drives**: browse LAN devices and SMB shares, customize saved hosts with aliases, notes, pinning, live SMB reachability badges, and JSON export/import, navigate UNC paths, map and disconnect network drives, and sign in with the native credentials dialog; addresses accept environment variables such as `%APPDATA%`
- **Address bar**: the current folder path with clickable segments; click a parent to jump back, click the current segment to refresh the listing, and open recent folders from the chevron at the right edge. Type or paste a folder path with environment variables such as `%APPDATA%\CyberSnap\logs` and CyberFiles resolves the tokens automatically, while a typed file path opens with its Windows default app. Drop a folder on the empty part of the bar to enter it, or a file to show its folder with the file selected; dropping several items works only when they share one folder
- **Sidebar**: locations only, so the tree never leaves the screen: quick access with a lazy-loaded folder tree, drives with capacity bars, advanced Windows folders and Recycle Bin status
- **Collapsible locations panel**: hide the sidebar with Ctrl+L, the button beside the properties toggle or the command palette, and both panes take the full width; the choice is part of saved layouts
- **Recents**: a virtual location listing the files you opened or previewed in CyberFiles, sorted by last opened, with a last-opened column, per-item removal and a clear action
- **Quick Access**: pin up to 100 folders, rename or remove shortcuts, and sort them A–Z, Z–A or manually by dragging (Alt+Up and Alt+Down also work)
- **Views**: Details, List, Large Icons and Tiles, each with resizable columns, add or hide columns (including the optional `Attributes` column for `R`, `H`, and `S` flags), sortable headers, and grouping by date or size; every folder remembers its own view, sorting and grouping, and Ctrl+1 to Ctrl+4 switch between the four views; folders without a saved style open with an automatic default view
- **Automatic default views**: a folder without a saved style opens in Large Icons when it is a Pictures, Music or Videos folder, when Windows Explorer saved that view for it (desktop.ini), or when most of its content is media; everything else opens in Details, and changing the view or zoom yourself saves it for that folder automatically
- **Explorer-style thumbnails**: the Large Icons and Tiles views draw the same previews Windows File Explorer shows, through the Shell's own thumbnail pipeline: video frames, PDF and Office first pages, audio album art, photo stacks for folders that contain images, and HEIC or AVIF when Windows has a codec for them; formats without a preview provider fall back to the file icon, and a Settings toggle turns item thumbnails off
- **Preview zoom**: Ctrl+mouse wheel, or Ctrl+= / Ctrl+- , steps the Large Icons and Tiles preview cells through four sizes from small to extra large, remembered per folder; the view menus in the pane, the context menu and the header offer the same sizes
- **Relative graphs**: optional bars behind sizes and dates that make the shape of a folder visible at a glance
- **Progressive loading**: large folders load as you scroll while the status bar keeps accurate file, folder and item totals
- **Flat view**: recursively list every subfolder in one list, with a confirmation when the tree is large
- **Filter**: narrow the current list as you type, without running a full search; typing fills the filter instead of jumping to a matching name, the query becomes a chip above the list while a selection is active, a dropdown below the bar stores filter history with pinned queries and quick clear, and Esc always leaves it
- **Mouse gestures**: hold the right button and drag left or right to go back or forward, or up or down to jump to the start or end of the list; a normal right-click still opens the context menu
- **Folder style Lock** (off by default): keep view, sorting and column widths while navigating, or let each folder use its own saved style
- **Custom folder icons**: pick an icon, color and status badge for a folder, stored by CyberFiles and never written to Windows

### 🚚 File Operations
- **Two-pane transfers**: copy with F5 or move with F6, or drag items between panes with the intended action shown before you drop
- **System drag-and-drop**: drag files and folders from the Windows Desktop or File Explorer into any pane, folder row, breadcrumb, tab (with hover activation), This PC card, or sidebar location, with edge auto-scrolling, Explorer copy/move rules, and live Ctrl/Shift overrides; drag items across the CyberFiles window edge to drop them via Windows OLE onto Desktop, Explorer, or external apps (local, UNC, and MTP items supported)
- **Clipboard**: cut, copy and paste with Windows keyboard shortcuts
- **Operations center (Ctrl+J)**: copy, move, extraction and ZIP creation run through a queue with progress, pause, resume, cancel and per-item errors; the status bar button counts completed and failed operations since your last review, so nothing is missed between checks
- **Undo history**: the last ten supported actions can be reversed from the toolbar or from the pane context menu, with clear reasons when an action cannot be undone
- **Create and rename**: new folder, new text document, new shortcut, single rename and a batch rename studio with search and replace, prefix, suffix, sequential numbering and case changes; rename and copy path sit in the pane action bar, the name field fills the row, and clicking the name of a selected item starts an inline rename
- **Timestamps & attributes (Ctrl+Enter)**: edit Created, Modified and Accessed timestamps, fill current time, copy dates between fields, shift timestamps with relative `+/−` offsets, change Read-Only, Hidden and System flags across subfolder depths, and undo with Ctrl+Z
- **Copy path**: Alt+C copies the path of the selection, or of the current folder when nothing is selected, from the action bar, the context menu or the command palette
- **Show more options**: the pane and sidebar context menus include an entry that opens Explorer's own full context menu for the selection, with Windows and third-party extensions intact
- **Delete with your rules**: deletions go to the Windows Recycle Bin through the Shell, and Shift+Del opens the dialog with permanent deletion already ticked; the dialog can remember the chosen mode so later deletions skip it, and Settings › Deletion restores the confirmation or makes permanent deletion the default. The sidebar shows Recycle Bin contents with restore and empty actions, and accepts files dropped on its Recycle Bin row by sending them to the bin
- **Name conflicts**. When copying or moving between local folders, compare paths, sizes and modification dates. Skip, keep both or replace regular files. You can apply the choice to the remaining compatible conflicts in that transfer. Folders stay separate.
- **Operations → Recovery**. Replaced files remain in hidden folders at the destination until recovered or discarded. Recover them before moving or deleting the destination folder. After an interruption, CyberFiles offers registered partial copies at startup. Recovery adds a number if necessary and marks incomplete copies with `.partial`. Discarding requires confirmation and uses the Recycle Bin.

### 🗜️ Archives & Preview
- **Archive preview**: list the contents of ZIP and RAR files, with a password prompt for protected archives
- **Extract**: extract here or into a folder named after the archive, with unsafe paths rejected
- **Create ZIP**: compress the selection or the current folder into a new archive
- **Properties panel**: text, code, Markdown, HTML, image and PDF previews, plus file size, modification date, full path and `R`, `H` and `S` attribute flags; audio and video files play right in the panel with player controls, streaming from disk without copying the file, and formats the player cannot handle offer to open the file with its application; selecting a folder adds a contents block with its files, folders, content type and total size
- **Image previews**: PNG, JPEG, GIF, WebP, BMP, TIFF, ICO and SVG in the panel, with the same thumbnail in the file tooltip and in the item views
- **Quick actions**: copy the full path or open the original Windows properties dialog

### 🔎 Search & Tools
- **Command palette (Ctrl+K)**: jump to commands and locations without leaving the keyboard
- **Global file finder**: search by name or pattern, use regular expressions, filter by size, type or category, and locate any result in the active pane
- **Content search**: search text that CyberFiles has already previewed, with an explicit note about what is searched
- **Search history**: reuse or clear recent queries
- **Searchable shortcuts guide (?)**: the full key map, filters by action, key or group while ignoring case and accents, and is available from the toolbar, the status bar and the tray Help menu; **F1** opens About
- **Folder sizes**: hold the pointer over a folder to calculate its total, or request it from the column; the status-bar counters open the selection shortcuts and explain the folder total

### 🖥️ Windows Integration
- **Native icons and properties**: file type icons come from their Windows-associated applications, and the properties button opens the real Windows dialog
- **Terminals and Explorer**: open Command Prompt or PowerShell, with administrator variants, show the current folder in Windows File Explorer, and jump to advanced Windows folders
- **System tray**: a styled tray menu with side-by-side flyouts shows the window state, live-synced Quick Access and recent folders, the global shortcut, help links, other CyberGems apps, and settings
- **Global shortcut**: show or hide CyberFiles from anywhere with a configurable combination (Alt+Shift+F by default)
- **Instance control**: single instance by default, with an option to allow separate windows on each launch
- **Explorer context menu**: an optional "Open in CyberFiles" entry in folder right-click menus opens the folder in a new tab; registered for your user only, and removed when you turn it off or uninstall the app
- **Default folder handler and `Win+E` shortcut**: enable **Open folders and drives in CyberFiles by default** under **Settings → General → Windows integration** to handle standard Windows opens for file-system folders and drives for your account, and optionally enable the independent **`Win+E` shortcut** toggle with configurable already-running behavior. Exclude specific folders so Windows Explorer opens them instead via folder or background context menus, spot excluded folders by their badge, manage or export/import exceptions in JSON, and turn either setting off, reset preferences, or uninstall from the same Windows account to restore previous associations. Available in the installed edition. Virtual folders and system dialogs remain handled by Windows, and apps that explicitly request Explorer can still open it.
- **Start with Windows**: launch CyberFiles automatically at sign-in, with an optional start-minimized mode that keeps sign-in launches in the tray while launches you make yourself always show the window
- **Built-in updates**: the floating notice previews the release notes, shows progress after you start the download, and lets you decide when to restart. Installed copies verify the installer signature, and portable copies verify the ZIP against the published SHA-256 checksum.
- **Window memory**: size, position and maximized state are restored, and closing can minimize to tray or exit with a remembered choice
- **Status bar detail**: folder counts, selection size, drive capacity, path length, date and time, and time zone

### 🎨 Customization
- **3 themes with 10 accent tints**: CyberFiles, Gray and Light, each with ten accent tints, live mini-window previews and an in-app brand mark that follows the active theme and tint
- **Multilingual UI**: English, Spanish, German, French, Italian and Portuguese interface with one JSON catalog per language
- **Date formats**: application style, system locale or ISO
- **Display options**: recent-item highlighting and hidden-item styling with your own colors, image thumbnails in tooltips, optional notification banners and tooltips
- **Interface scale and toasts**: lister text size with scaled rows and headers, and a toast duration from 1.5 to 15 seconds with hover pause and a close button
- **Toolbar labels**: show the name of each action beside its icon on the right, left, top or bottom, or keep icons only; keyboard shortcuts stay in the button tooltips
- **Typing behavior**: choose whether the first letter typed in a pane fills the filter or jumps to the first matching name
- **Settings search**: filter settings across every tab from a single field
- **Factory reset**: Settings › General returns every preference, folder style, quick access entry and history to its initial value, without touching your files
- **Quick setup**: three-step first-run assistant (Appearance, Setup, Ready) for language, theme, accent tint, folder style, startup behavior and the Explorer context menu, reopenable from Settings

---

## ⬇️ Installation

### Install

1. Download the [latest release](https://github.com/CyberGems/CyberFiles/releases/latest)
2. Run the NSIS installer, or extract the portable ZIP and start `CyberFiles.exe`
3. Follow the quick setup to choose language, theme, accent tint, folder style, startup behavior and the Explorer context menu

The installer offers a per-user or a system-wide installation; the system-wide option may ask for administrator approval. Setup is branded with the CyberFiles artwork and offers the six suite languages in a selection dialog that applies to the installer only; the app keeps its own language setting and follows Windows on first run. A localized Startup options page offers to launch CyberFiles with Windows, mirroring an existing entry on reinstall. The final setup page offers to run CyberFiles as soon as setup finishes. When the Microsoft Edge WebView2 Evergreen Runtime is missing, setup downloads its bootstrapper, so an internet connection is needed during installation.

The release assets include `SHA256SUMS.txt` with checksums for both packages, so you can verify a download before running it.

### Portable edition

The portable ZIP contains `CyberFiles.exe` and a short `README.txt`. Extract it anywhere and run the executable; no installer is needed. Settings and the WebView2 profile are stored in the `CyberFiles_Data` folder beside the executable, so keep that folder with the application when you move or back it up, and keep the location writable.

The portable profile is separate from an installed copy, and both editions can run at the same time. Portable packages target Windows 10 and 11 on x64 and require the WebView2 Evergreen Runtime, which is already present on current Windows 11 and many updated Windows 10 installations.

### 🛡️ Windows SmartScreen

Windows may show a SmartScreen warning the first time you run the CyberFiles installer: this is an unsigned hobby app, so Windows hasn't built reputation for the file yet. This is expected; the source is public so you can inspect exactly what it does. The same can appear when launching the portable build.

To continue:

<details>
<summary><strong>See how to run the installer (step by step)</strong></summary>

Windows shows this warning for any installer without a paid code-signing certificate; it does not mean the file is unsafe. Do <strong>not</strong> click "Don't run":

1. Run the downloaded `CyberFiles_<version>_x64-setup.exe` installer. Windows may show the blue "Windows protected your PC" dialog.

![Windows SmartScreen warning](https://cybergems.org/branding/smartscreen-warning.svg)

2. Click the small **More info** link. The expanded dialog shows your installer: `CyberFiles_<version>_x64-setup.exe`.

![SmartScreen dialog after More info](https://cybergems.org/branding/smartscreen-runanyway.svg)

3. Click **Run anyway**. The installer starts normally.

You can verify the file independently: compare the SHA with the GitHub release, scan it on VirusTotal, or build from source. More details: [SmartScreen guide on the website](https://cybergems.org/download#smartscreen).

</details>

---

## 🧭 Using the App

CyberFiles opens on **This PC**, showing drives and common Windows folders instead of asking you to pick a folder.

1. Select a drive or folder to start browsing; the sidebar holds locations, not files.
2. Use `Tab` to switch between panes and `F5` to copy the selection to the opposite one.
3. Press `?` for the searchable shortcuts guide, `F1` for About, or `Ctrl+L` to hide the locations panel.

Layout choices are saved on this device and large folders load progressively as you scroll. Opening a sidebar location in a new tab is enabled by default and can be changed in **Settings**.

See [How Do You Use CyberFiles?](https://github.com/CyberGems/CyberFiles/wiki/How-Do-You-Use) for everyday examples and the full guides.

---

## 🛠️ Tech Stack & Architecture


### System Requirements

| Requirement | Minimum |
|---|---|
| **Operating system** | Windows 10 or Windows 11, 64-bit |
| **Architecture** | x64 |
| **Processor** | Dual-core 2 GHz or equivalent |
| **Memory** | 4 GB |
| **Disk space** | ~150 MB |
| **Runtime** | WebView2 Evergreen Runtime |
| **Privileges** | Standard user (system-wide install may require Administrator) |

- **Platform:** Windows 10 and 11 (x64)
- **Desktop shell:** Tauri 2 with Rust
- **Interface:** React 19, TypeScript, Vite and Tailwind CSS 4
- **Windows integration:** the `windows` and `windows-sys` crates for Shell file operations, OLE drag-and-drop, WPD portable device access (MTP/PTP), icon extraction, drive information and the Recycle Bin
- **Archives:** the `zip` crate (including AES) and `unrar-rs`
- **Storage:** no database; preferences live in the WebView profile and small JSON files in the app config folder
- **Runtime:** Microsoft Edge WebView2 Evergreen Runtime

```
CyberFiles/
├── src/                        React frontend
│   ├── components/             Panes, tabs, dialogs, settings, preview, tray-adjacent UI
│   ├── hooks/                  External OS drag-and-drop hook
│   ├── locales/                One JSON catalog per language (English, Spanish, German, French, Italian, Portuguese)
│   ├── themes/                 Theme context
│   ├── tray/                   Tray window, suite catalog and styling
│   ├── utils/                  Filesystem helpers, workspaces, search index, preferences
│   ├── App.tsx                 Application shell, state and keyboard handling
│   └── main.tsx                Frontend entry point
├── src-tauri/
│   ├── src/main.rs             Commands, Windows Shell integration, tray and hotkey
│   ├── src/languages.rs
│   ├── src/update_download.rs
│   ├── src/windows_file_icons.rs
│   ├── src/windows_folder_handler.rs
│   ├── src/windows_outbound_drag.rs
│   ├── src/windows_portable_devices.rs
│   ├── installer.nsh           NSIS installer script and language strings
│   ├── Cargo.toml
│   └── tauri.conf.json
├── scripts/                    Portable packaging, i18n checks, smoke tests and dev helpers
├── public/                     Application icons
├── tray.html                   Tray window entry
├── vite.config.ts
└── package.json
```

### Architecture Highlights

- **Rust owns the filesystem**: copy, move, rename, delete, archive and drive queries run in native commands, not in the webview
- **Shell-first Windows behavior**: deletions use `IFileOperation` with the recycle flag, icons come from the Shell image lists, and properties open the real Windows dialog
- **Queued transfers**: operations report progress and per-item results so partial failures stay visible
- **Two frontend entry points**: `index.html` for the main window and `tray.html` for the transparent tray menu, both built by one Vite config
- **Lazy UI**: the file pane and every modal load on demand, keeping startup light

### Building from Source (Developers)

Only needed if you want to work on CyberFiles or build it yourself; regular users can skip this section.

#### Prerequisites

Node.js 22 or later (the release workflow uses Node 24), a stable Rust toolchain with the `x86_64-pc-windows-msvc` target, and the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/): Microsoft C++ build tools and the WebView2 runtime. Building the installer also needs NSIS.

#### Development

```powershell
npm ci
npm run dev
```

`npm run dev` starts the desktop app through Tauri and manages the Vite server internally.

#### Interface inspection in a browser

`npm run dev:vite-internal` serves the renderer on `http://127.0.0.1:1421/` without the Tauri shell. The interface renders there so layout, themes, the six languages and copy can be inspected without a native window. A band at the top states that CyberFiles is a Windows desktop application and that this window is for inspection only: file operations, the tray and the updater are Rust commands and report the desktop-only message. This is not a supported way to use the app.

#### Checks and tests

```powershell
npm test
npm run test:native
npm run check
npm run i18n:check
```

`npm test` runs the TypeScript unit tests, `npm run test:native` runs the Rust tests, `npm run check` runs the type check, the hook guards and the frontend build, and `npm run i18n:check` verifies that every catalog covers the referenced keys with matching placeholders and plural forms.

`npm run lint` runs the type check together with the hook guards and the explicit-`any` guard. The hook guards also run on their own as `npm run check:hooks`. They report hooks that run conditionally and hooks whose dependency array omits a value the callback reads, the two halves of React's `react-hooks` rules that ESLint cannot supply here.

#### Build

```powershell
npm run build:desktop
npm run build:installer
npm run build:portable
```

The debug executable is written to `src-tauri/target/debug/CyberFiles.exe`. The installer build creates an NSIS package under `src-tauri/target/release/bundle/nsis`, and the portable build creates a ZIP under `src-tauri/target/release/bundle/portable`. The first native build takes several minutes while Rust dependencies compile.

Pushing a `v*` tag whose version matches `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` builds and publishes a release. Before tagging, fill in `.github/release-template.md` with the release notes; CI validates that template and uses it as the release body. The tag message is not used as the release summary.

#### Release signing

Installed builds verify every update against a minisign key. The public key lives in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`); the private key is the `TAURI_SIGNING_PRIVATE_KEY` repository secret, with `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` when the key has a password. Without the secret the release job stops before building, because an unsigned installer would install and then never update.

Each release also writes `latest.json` (version, notes, installer URL and signature) and publishes it to the `updater` branch. The app reads that branch instead of `releases/latest/download/latest.json`, so the updater manifest stays independent of which release GitHub marks as latest and out of the release list. Portable builds download the archive from the release and verify the same minisign signature before replacing it, so the portable ZIP is published together with its `.sig` file.

Optional release secrets:

- `VIRUSTOTAL_API_KEY`: runs the VirusTotal scan on the installer and portable ZIP. Without it the scan is skipped and the release continues.
- `WINGET_PAT`: arms the winget submission workflow. Without it the winget kit stays idle and no PR is opened.

### 🧪 Project status

CyberFiles is an early Windows-first prerelease. The current release validates the packaged installer, the portable edition and the expanded file-management workflows. Other desktop platforms have not been validated.

Three current limitations are intentional and documented:

- **Network locations cannot be used as a delete target.** Recycle Bin deletion accepts only canonical local fixed and removable drives; UNC paths, mapped network drives, optical media and filesystem roots are rejected with a per-item error. Use Windows Explorer for network deletion.
- **Portable devices delete permanently.** MTP/PTP device storage has no Windows Recycle Bin, so deleting items from a phone or camera always removes them permanently after explicit confirmation.
- **Empty Recycle Bin follows Windows behavior.** It passes a null path to the Shell, which empties the Recycle Bins of all drives, so its scope can be wider than the status indicator. It is permanent and cannot be undone.

See [File Operations and Safety](https://github.com/CyberGems/CyberFiles/wiki/File-Operations-and-Safety) for the full list of behaviors.

### 🌍 Help translate

Found a wording issue or a better translation? Open a pull request against one language catalog in this repository. Change only the translated value, keep one language per pull request, and run the localization check before submitting. See the [translation guide](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization) for the catalog path and check command.

### 🤝 Contributing

Contributions are welcome. Please open an issue describing the change before starting large work, and submit pull requests against the main branch. Keep every user-facing string in all shipped languages and update every catalog in the same change; `npm run i18n:check` verifies the catalogs.

### 🙏 Acknowledgments

CyberFiles builds on open-source components including [Tauri](https://tauri.app/), [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/), the [`zip`](https://crates.io/crates/zip) crate, and [`unrar-rs`](https://crates.io/crates/unrar-rs), thanks to their authors and maintainers.

The RAR support includes UnRAR source code. Its license terms are reproduced in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
|---|---|
| `Tab` | Switch between the left and right pane |
| `F1` | Open About |
| `?` | Open the searchable keyboard shortcuts guide |
| `F2` | Rename the selected item |
| `Alt+C` | Copy the path of the selection, or of the folder when nothing is selected |
| `F3` | Show or hide the preview |
| `Space` | Select or deselect the focused item |
| `Ctrl+L` | Show or hide the locations panel |
| `F5` | Copy the selection to the opposite pane |
| `F6` | Move the selection to the opposite pane |
| `F7` | Create a folder in the current location |
| `Ctrl+R` | Open batch rename |
| `Ctrl+Enter` | Edit timestamps and attributes for the selection |
| `Alt+Enter` | Open Windows Properties for the selected item |
| `Ctrl+F` | Search by name, path or available content |
| `Ctrl+K` | Open the command palette for commands and locations |
| `Ctrl+J` | Show or hide the operations center |
| `Ctrl+T` / `Ctrl+W` | Open a tab / close the active tab |
| `Ctrl+1` to `Ctrl+4` | Switch between the Details, List, Large Icons and Tiles views |
| `Ctrl+=` / `Ctrl+-` | Zoom the Large Icons or Tiles preview cells in or out |
| `Ctrl+A` | Select all visible items |
| `Shift+Arrow keys` | Extend or shrink the selection |
| `Shift+Home` / `Shift+End` | Select to the beginning or end of the list |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy, cut and paste files |
| `Backspace` | Go to the parent folder |
| `Enter` | Open a folder or file |
| `Delete` | Send the selection to the Recycle Bin, or delete permanently with `Shift+Delete` |
| `Esc` | Close dialogs and leave the filter |
| `Alt+Shift+F` | Show or hide CyberFiles (global, configurable) |

Press `?` or pick **Keyboard shortcuts** from the title bar More menu or the tray Help menu to open the searchable shortcuts guide. It groups every shortcut and filters rows by action, key or group as you type, ignoring case and accents; Esc clears the query before closing.

With the file list focused, typing letters fills the filter by default, or jumps to a matching name when that option is turned off in Settings › Navigation; in the jump mode, repeating the letter cycles through matches. In Manual Quick Access ordering, Alt+Up and Alt+Down move the focused shortcut. Context menus and tab menus are fully keyboard navigable: arrow keys move between items and bands, Enter or Space activates the focused item, and submenus open as anchored flyouts next to their trigger. In the Large Icons and Tiles views, holding Ctrl while spinning the mouse wheel steps the preview cells through the same four sizes as the Ctrl+= and Ctrl+- shortcuts, including pinch gestures on precision touchpads.

---

## ⭐ Give CyberFiles a Star

Enjoying **CyberFiles**? Leave a ⭐ on GitHub to support development and help others find it.

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles">
    <img src="https://cybergems.org/media/star/cyberfiles-star-en.gif" alt="Give CyberFiles a Star on GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donate

**CyberFiles** is 100% free and open source. If it helps you, please consider [donating](https://cybergems.org/donate) or [starring the repo on GitHub](https://github.com/CyberGems/CyberFiles) to support continued development. [Read the full story](https://cybergems.org/about/) behind the project. Thank you! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor CyberGems on GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donate-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donate via PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Support_me_on_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee" /></a>
</p>

<div align="center">

<details>
<summary><b>Crypto donations (BTC, ETH, USDT, LTC, DOGE): click to view addresses</b></summary>

| Asset | Address | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="BTC QR" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="ETH QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="USDT QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="USDT TRC20 QR" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="LTC QR" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="DOGE QR" /> |

> ⚠️ Send only the selected asset on the indicated network. Using the wrong network will result in permanent loss of funds.

</details>

</div>

---

## 📄 License

CyberFiles is distributed under the terms of the GNU General Public License v3.0. See [`LICENSE`](LICENSE) for the full license text.

This project uses AI coding assistants. See [AI disclosure](AI-DISCLOSURE.md).

Copyright (C) 2026 CyberGems

---

## ❓ FAQ

For usage guides, settings, keyboard shortcuts, safety details and troubleshooting, visit the [CyberFiles wiki](https://github.com/CyberGems/CyberFiles/wiki):

| Page | What it covers |
|---|---|
| [How Do You Use CyberFiles](https://github.com/CyberGems/CyberFiles/wiki/How-Do-You-Use) | This PC, panes, tabs, views and item inspection |
| [Settings](https://github.com/CyberGems/CyberFiles/wiki/Settings) | Themes, language, navigation, startup and the global shortcut |
| [File Operations and Safety](https://github.com/CyberGems/CyberFiles/wiki/File-Operations-and-Safety) | Queue, undo, Recycle Bin behavior and network restrictions |
| [Installation and Setup](https://github.com/CyberGems/CyberFiles/wiki/Installation-and-Setup) | Releases, portable edition, development commands and builds |
| [Keyboard Shortcuts](https://github.com/CyberGems/CyberFiles/wiki/Keyboard-Shortcuts) | Full key map, including Ctrl+J, Ctrl+Z, Ctrl+H/E/B/G, Alt+1/2/3 and Alt+W |
| [Troubleshooting](https://github.com/CyberGems/CyberFiles/wiki/Troubleshooting) | Common questions about operations, archives and shortcuts |

---

<div align="center" style="background:#0D0F17; border:1px solid rgba(0,255,255,0.12); border-radius:12px; padding:28px 20px; margin-top:32px;">

### Thanks for using CyberFiles! 🎉

Made by [**CyberGems**](https://cybergems.org)

</div>
<p align="center">
  <a href="https://www.reddit.com/submit?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles&title=CyberFiles%3A%20a%20dual-pane%20file%20manager%20for%20Windows"><img src="https://img.shields.io/badge/Share_on_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Share on Reddit" /></a>
  &nbsp;<a href="https://twitter.com/intent/tweet?text=CyberFiles%3A%20a%20dual-pane%20file%20manager%20for%20Windows&url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Share_on_X-1DA1F2?style=for-the-badge&logo=x&logoColor=white" alt="Share on X" /></a>
  &nbsp;<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Share_on_Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Share on Facebook" /></a>
  &nbsp;<a href="mailto:?subject=CyberFiles%3A%20a%20dual-pane%20file%20manager%20for%20Windows&body=CyberFiles%3A%20a%20dual-pane%20file%20manager%20for%20Windows%20https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Share_by_Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Share by Email" /></a>
  &nbsp;<a href="https://t.me/share/url?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles&text=CyberFiles%3A%20a%20dual-pane%20file%20manager%20for%20Windows"><img src="https://img.shields.io/badge/Share_on_Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Share on Telegram" /></a>
  &nbsp;<a href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Share_on_LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Share on LinkedIn" /></a>
</p>

---

## 🔗 See also

More free, open-source, privacy-first apps from [**CyberGems**](https://github.com/CyberGems):

| App | Description |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Desktop clock with analog & digital display, calendar, timer, stopwatch and relaxation module. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | High-performance, local-first RSS and Atom reader built for speed, privacy and clean reading. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Windows application launcher with hot corners, scheduler, system monitor and integrated terminal. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Lightweight, high-performance task manager, virtualized and NT-native, a powerful Task Manager alternative. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | Privacy-focused note-taking app with rich text, folders, tabs and bcrypt-protected local storage. |
| ⚡&nbsp;[**CyberPaste**](https://github.com/CyberGems/CyberPaste#readme) | Privacy-first clipboard manager for text, code, images, HTML and files. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Screen capture and annotation suite with vector tools, high-speed OCR, screen recording and color picker. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | High-performance tray launcher with hotspots, system monitoring, process manager and a searchable shelf for apps, files and links. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Full-featured image viewer and editor engineered for casual and power users. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | User-friendly Windows firewall with real-time per-app rules powered by the WFP kernel engine. |

➡️ **[Browse all apps at cybergems.org](https://cybergems.org)**
