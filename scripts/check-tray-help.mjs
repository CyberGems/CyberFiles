#!/usr/bin/env node
/**
 * Guards the suite Help submenu standard in CyberFiles.
 *
 * The tray Help flyout and the Help submenu inside the in-app More menu must
 * keep the same order, names, icons and destinations, the flyout must reserve
 * enough width for every shipped language, and the website row must use the
 * suite gem glyph. The runtime counterpart lives in tests/e2e/desktop.e2e.mjs,
 * which measures the real windows in all six languages and three themes.
 *
 * Usage: node scripts/check-tray-help.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const problems = [];

function fail(message) {
  problems.push(message);
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach(entry => walk(entry, visit));
    return;
  }
  if (typeof node.type === 'string') visit(node);
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'parent' || key === 'loc' || key === 'range') continue;
    walk(node[key], visit);
  }
}

function jsxElements(node) {
  const found = [];
  walk(node, candidate => {
    if (candidate.type === 'JSXElement') found.push(candidate);
  });
  return found;
}

function jsxTagName(element) {
  const name = element?.openingElement?.name;
  if (!name) return '';
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') return `${name.object?.name ?? ''}.${name.property?.name ?? ''}`;
  return '';
}

function attribute(element, name) {
  return element?.openingElement?.attributes?.find(
    entry => entry.type === 'JSXAttribute' && entry.name?.name === name,
  );
}

function stringAttribute(element, name) {
  const value = attribute(element, name)?.value;
  return value?.type === 'Literal' ? value.value : null;
}

function expressionAttribute(element, name) {
  const value = attribute(element, name)?.value;
  return value?.type === 'JSXExpressionContainer' ? value.expression : null;
}

function memberPath(node) {
  if (!node) return null;
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
    const object = memberPath(node.object);
    return object ? `${object}.${node.property.name}` : null;
  }
  if (node.type === 'ChainExpression') return memberPath(node.expression);
  return null;
}

function sourceOf(source, node) {
  if (!node || typeof node.start !== 'number' || typeof node.end !== 'number') return '';
  return source.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
}

function labelKey(node, mode) {
  const pathName = memberPath(node);
  if (!pathName) return null;
  if (mode === 'tray') {
    if (pathName.startsWith('t.')) return `trayMenu.${pathName.slice(2)}`;
    if (pathName.startsWith('catalog.')) return pathName.slice('catalog.'.length);
    return pathName;
  }
  if (pathName.startsWith('t.')) return pathName.slice(2);
  return pathName;
}

function findLabelSpan(element, mode) {
  const spans = jsxElements(element).filter(candidate => jsxTagName(candidate) === 'span');
  return spans.find(span => {
    const className = stringAttribute(span, 'className') ?? '';
    return mode === 'tray'
      ? className.split(/\s+/).includes('tray-item-label')
      : className.split(/\s+/).includes('flex-1');
  });
}

function iconName(button, mode) {
  if (mode === 'tray') {
    const iconSpan = jsxElements(button).find(
      span => jsxTagName(span) === 'span' && (stringAttribute(span, 'className') ?? '').split(/\s+/).includes('tray-item-icon'),
    );
    const icon = iconSpan ? jsxElements(iconSpan).find(candidate => candidate !== iconSpan) : null;
    return icon ? jsxTagName(icon).split('.').pop() : null;
  }
  const direct = (button.children ?? [])
    .filter(child => child.type === 'JSXElement')
    .map(child => jsxTagName(child))
    .find(name => name && name !== 'span' && name !== 'div');
  return direct ?? null;
}

function extractRows(container, source, mode) {
  const rows = [];
  for (const child of container.children ?? []) {
    if (child.type === 'JSXText') continue;
    let element = null;
    if (child.type === 'JSXElement') element = child;
    if (child.type === 'JSXExpressionContainer' && child.expression?.type === 'JSXElement') {
      element = child.expression;
    }
    if (!element) continue;
    const tag = jsxTagName(element);
    if (tag === 'Tooltip') {
      element = jsxElements(element)[0];
      if (!element) continue;
    }
    const role = stringAttribute(element, 'role');
    if (role === 'separator' || (tag === 'div' && (stringAttribute(element, 'className') ?? '').includes('tray-sub-sep'))) {
      rows.push({ type: 'separator' });
      continue;
    }
    if (tag !== 'button' || role !== 'menuitem') continue;
    const labelSpan = findLabelSpan(element, mode);
    const expression = labelSpan?.children?.find(entry => entry.type === 'JSXExpressionContainer')?.expression;
    const key = labelKey(expression, mode);
    const action = expressionAttribute(element, 'onClick');
    if (!key) {
      fail(`check-tray-help: a ${mode} Help row has no readable catalog key`);
    }
    rows.push({
      type: 'item',
      key,
      icon: iconName(element, mode),
      action: sourceOf(source, action),
    });
  }
  return rows;
}

const EXPECTED_TRAY = [
  { type: 'item', key: 'trayMenu.shortcuts', icon: 'Keyboard', action: "runAction('shortcuts')" },
  { type: 'item', key: 'trayMenu.docs', icon: 'BookOpen', action: 'openExternal(HELP_URLS.docs)' },
  { type: 'item', key: 'trayMenu.faq', icon: 'HelpCircle', action: 'openExternal(HELP_URLS.faq)' },
  { type: 'item', key: 'trayMenu.changelog', icon: 'ScrollText', action: 'openExternal(HELP_URLS.changelog)' },
  { type: 'item', key: 'trayMenu.issues', icon: 'Bug', action: 'openExternal(HELP_URLS.issues)' },
  { type: 'item', key: 'about.copyDiagnostics', icon: 'ClipboardCopy', action: 'copyDiagnosticInfo(language)' },
  { type: 'separator' },
  { type: 'item', key: 'githubStar.idle', icon: 'Star', action: "invoke('star_repository')" },
  { type: 'item', key: 'trayMenu.website', icon: 'Gem', action: 'openExternal(HELP_URLS.website)' },
  { type: 'item', key: 'trayMenu.donate', icon: 'Heart', action: 'openExternal(HELP_URLS.donate)' },
  { type: 'separator' },
  { type: 'item', key: 'trayMenu.pinTray', icon: 'Pin', action: "runAction('pin-tray')" },
  { type: 'separator' },
  { type: 'item', key: 'trayMenu.checkUpdates', icon: 'RefreshCw', action: "runAction('check-updates')" },
  { type: 'item', key: 'trayMenu.about', icon: 'Info', action: "runAction('about')" },
];

const EXPECTED_MORE = [
  { type: 'item', key: 'trayMenu.shortcuts', icon: 'Keyboard', action: 'onOpenShortcuts' },
  { type: 'item', key: 'trayMenu.docs', icon: 'BookOpen', action: 'openExternal(HELP_URLS.docs)' },
  { type: 'item', key: 'trayMenu.faq', icon: 'HelpCircle', action: 'openExternal(HELP_URLS.faq)' },
  { type: 'item', key: 'trayMenu.changelog', icon: 'ScrollText', action: 'openExternal(HELP_URLS.changelog)' },
  { type: 'item', key: 'trayMenu.issues', icon: 'Bug', action: 'openExternal(HELP_URLS.issues)' },
  { type: 'item', key: 'about.copyDiagnostics', icon: 'ClipboardCopy', action: 'copyDiagnosticInfo(language)' },
  { type: 'separator' },
  { type: 'item', key: 'githubStar.idle', icon: 'Star', action: "invoke('star_repository')" },
  { type: 'item', key: 'trayMenu.website', icon: 'Gem', action: 'openExternal(HELP_URLS.website)' },
  { type: 'separator' },
  { type: 'item', key: 'trayMenu.pinTray', icon: 'Pin', action: "invoke('show_tray_pin_tip')" },
  { type: 'separator' },
  { type: 'item', key: 'trayMenu.checkUpdates', icon: 'RefreshCw', action: 'onCheckUpdates' },
  { type: 'item', key: 'trayMenu.about', icon: 'Info', action: 'onOpenAbout' },
];

function compareRows(label, actual, expected, source) {
  if (actual.length !== expected.length) {
    fail(`check-tray-help: ${label} has ${actual.length} rows, expected ${expected.length}`);
  }
  for (let index = 0; index < expected.length; index += 1) {
    const want = expected[index];
    const got = actual[index];
    if (!want) continue;
    if (!got) {
      fail(`check-tray-help: ${label} row ${index + 1} is missing (${want.key ?? want.type})`);
      continue;
    }
    if (want.type === 'separator') {
      if (got.type !== 'separator') fail(`check-tray-help: ${label} row ${index + 1} must be a separator`);
      continue;
    }
    if (got.type !== 'item') {
      fail(`check-tray-help: ${label} row ${index + 1} must be ${want.key}`);
      continue;
    }
    if (got.key !== want.key) fail(`check-tray-help: ${label} row ${index + 1} is ${got.key}, expected ${want.key}`);
    if (got.icon !== want.icon) fail(`check-tray-help: ${label} row ${index + 1} icon is ${got.icon}, expected ${want.icon}`);
    if (!got.action.includes(want.action)) {
      fail(`check-tray-help: ${label} row ${index + 1} action is "${got.action}", expected it to call ${want.action}`);
    }
    if (want.key === 'trayMenu.website' && got.icon !== 'Gem') {
      fail(`check-tray-help: ${label} website row must use the suite gem glyph`);
    }
  }
}

// ── Tray Help flyout ───────────────────────────────────────────────────
const traySource = read('src/tray/TrayMenu.tsx');
let trayFlyout = null;
walk(parseAst(traySource, { lang: 'tsx' }), node => {
  if (node.type === 'JSXElement' && stringAttribute(node, 'id') === 'flyout-help') trayFlyout = node;
});
if (!trayFlyout) {
  fail('check-tray-help: src/tray/TrayMenu.tsx no longer has the id="flyout-help" flyout');
} else {
  const group = (trayFlyout.children ?? []).find(
    child => child.type === 'JSXElement' && (stringAttribute(child, 'className') ?? '').includes('tray-group'),
  );
  if (!group) {
    fail('check-tray-help: the tray Help flyout has no tray-group container');
  } else {
    const rows = extractRows(group, traySource, 'tray');
    compareRows('tray Help', rows, EXPECTED_TRAY, traySource);
    if (jsxElements(trayFlyout).some(element => jsxTagName(element) === 'Globe')) {
      fail('check-tray-help: the tray Help flyout still uses a globe icon');
    }
  }
}

// ── In-app More Help submenu ───────────────────────────────────────────
const titlebarSource = read('src/components/WindowTitleBar.tsx');
const titlebarAst = parseAst(titlebarSource, { lang: 'tsx' });
let moreMenu = null;
let helpMenu = null;
walk(titlebarAst, node => {
  if (node.type !== 'JSXElement' || stringAttribute(node, 'role') !== 'menu') return;
  const pathName = memberPath(expressionAttribute(node, 'aria-label'));
  if (pathName === 't.windowTitleBar.more_options') moreMenu = node;
  if (pathName === 't.windowTitleBar.help') helpMenu = node;
});
if (!moreMenu) {
  fail('check-tray-help: src/components/WindowTitleBar.tsx no longer has the More menu');
} else {
  const topRows = extractRows(moreMenu, titlebarSource, 'more').filter(row => row.type === 'item');
  const first = topRows[0];
  if (!first || first.key !== 'trayMenu.donate') {
    fail(`check-tray-help: More menu first row must be Donate, found ${first?.key ?? 'nothing'}`);
  }
  if (topRows.filter(row => row.key === 'trayMenu.donate').length !== 1) {
    fail('check-tray-help: Donate must appear once at the top of the More menu');
  }
  if (!topRows.some(row => row.key === 'windowTitleBar.help')) {
    fail('check-tray-help: More menu has no Help submenu trigger');
  }
  if (!stringAttribute(moreMenu, 'className')?.includes('w-max') || !stringAttribute(moreMenu, 'className')?.includes('min-w-56')) {
    fail('check-tray-help: the More menu must size to its content (w-max min-w-56)');
  }
  if (!titlebarSource.includes('whitespace-nowrap')) {
    fail('check-tray-help: More menu labels must not wrap');
  }
}
if (!helpMenu) {
  fail('check-tray-help: src/components/WindowTitleBar.tsx no longer has the Help submenu');
} else {
  const rows = extractRows(helpMenu, titlebarSource, 'more');
  compareRows('More Help', rows, EXPECTED_MORE, titlebarSource);
  if (rows.some(row => row.key === 'trayMenu.donate')) {
    fail('check-tray-help: More Help submenu must omit Donate, which stays at the top level');
  }
  if (jsxElements(helpMenu).some(element => jsxTagName(element) === 'Globe')) {
    fail('check-tray-help: the More Help submenu still uses a globe icon');
  }
  const flyoutClass = stringAttribute(helpMenu, 'className') ?? '';
  if (!flyoutClass.split(/\s+/).includes('window-titlebar-help-flyout') || !flyoutClass.split(/\s+/).includes('fixed')) {
    fail('check-tray-help: More Help must use the fixed-position window-titlebar-help-flyout surface');
  }
  if (moreMenu && jsxElements(moreMenu).includes(helpMenu)) {
    fail('check-tray-help: More Help must portal outside the More dropdown, never render inline inside it');
  }
  for (const marker of [
    'createPortal(',
    'document.body',
    'ref={morePanelRef}',
    'ref={helpTriggerRef}',
    'const positionHelpFlyout = useCallback(',
    'helpFlyoutRef.current?.contains(event.target as Node)',
  ]) {
    if (!titlebarSource.includes(marker)) {
      fail(`check-tray-help: WindowTitleBar.tsx is missing the More Help flyout wiring ${marker}`);
    }
  }
}

// ── Destinations and geometry / no-clipping contract ───────────────────
const links = read('src/utils/helpLinks.ts');
for (const fragment of [
  'docs: `${CYBERFILES_REPO}/wiki`',
  'faq: `${CYBERFILES_REPO}/wiki/FAQ`',
  'changelog: `${CYBERFILES_REPO}/blob/main/CHANGELOG.md`',
  'website: CYBERGEMS_SITE',
  'donate: `${CYBERFILES_REPO}#%EF%B8%8F-donate`',
  'issues: `${CYBERFILES_REPO}/issues`',
]) {
  if (!links.includes(fragment)) fail(`check-tray-help: src/utils/helpLinks.ts lost ${fragment}`);
}
const suiteLinks = read('src/tray/suiteApps.ts');
if (!suiteLinks.includes("CYBERGEMS_SITE = 'https://cybergems.org'")) {
  fail('check-tray-help: the official website destination is no longer https://cybergems.org');
}
if (!suiteLinks.includes("CYBERFILES_REPO = 'https://github.com/CyberGems/CyberFiles'")) {
  fail('check-tray-help: the repository destination changed');
}

const trayCss = read('src/tray/tray.css');
if (!/\.tray-flyout-slot\s*\{[^}]*width:\s*360px;[^}]*flex:\s*0 0 360px;/s.test(trayCss)) {
  fail('check-tray-help: src/tray/tray.css must reserve a 360px flyout slot');
}
if (!/\.tray-flyout\.tray-flyout-help\s*\{[^}]*width:\s*max-content;/s.test(trayCss)) {
  fail('check-tray-help: the tray Help flyout must grow to fit its longest label');
}
if (!/\.tray-flyout-help \.tray-item-label\s*\{[^}]*overflow:\s*visible;[^}]*text-overflow:\s*clip;/s.test(trayCss)) {
  fail('check-tray-help: tray Help labels must not clip or show an ellipsis');
}
if (!/\.tray-flyout\s*\{[^}]*left:\s*auto;[^}]*right:\s*0;/s.test(trayCss)) {
  fail('check-tray-help: the tray flyout must anchor against the main card side of the wide slot');
}
if (!traySource.includes('const FLYOUT_EXTRA_LOGICAL_WIDTH = 364;')) {
  fail('check-tray-help: TrayMenu must report the 360px slot plus the 4px gap (364)');
}
const rustSource = read('src-tauri/src/main.rs');
if (!rustSource.includes('const TRAY_MENU_FLYOUT_EXTRA_WIDTH: f64 = 364.0;')) {
  fail('check-tray-help: Rust must reserve 364 logical pixels for the help flyout slot');
}
if (!/"check-updates"\s*=>\s*\{\s*reveal_main_window\(&app\);\s*let _ = app\.emit\("tray-check-updates", \(\)\);\s*\}/s.test(rustSource)) {
  fail('check-tray-help: tray check-updates must reveal the main window and emit tray-check-updates');
}
if (!/#\[tauri::command\]\s*fn show_tray_pin_tip\(/.test(rustSource)
  || !/\bshow_tray_pin_tip,/.test(rustSource)) {
  fail('check-tray-help: Rust must expose and register show_tray_pin_tip for the More menu');
}

// ── Localized names across every shipped catalog ───────────────────────
const registry = JSON.parse(read('src/locales/languages.json'));
const expectedLabels = {
  en: ['Keyboard shortcuts', 'Online documentation', 'FAQ', 'Changelog', 'Report an issue', 'Copy diagnostic info', 'Star on GitHub', 'Official website', 'Donate', 'Keep visible in tray...', 'Check for updates...', 'About CyberFiles...'],
  es: ['Atajos de teclado', 'Documentación online', 'Preguntas frecuentes', 'Registro de cambios', 'Reportar un problema', 'Copiar info de diagnóstico', 'Dar una estrella en GitHub', 'Sitio web oficial', 'Donar', 'Mantener visible en la bandeja...', 'Buscar actualizaciones...', 'Acerca de CyberFiles...'],
  de: ['Tastaturkürzel', 'Online-Dokumentation', 'Häufige Fragen', 'Änderungsprotokoll', 'Ein Problem melden', 'Diagnoseinformationen kopieren', 'Auf GitHub mit Stern versehen', 'Offizielle Website', 'Spenden', 'Im Infobereich sichtbar halten...', 'Nach Updates suchen...', 'Über CyberFiles...'],
  fr: ['Raccourcis clavier', 'Documentation en ligne', 'FAQ', 'Journal des modifications', 'Signaler un problème', 'Copier les informations de diagnostic', 'Ajouter une étoile sur GitHub', 'Site officiel', 'Faire un don', 'Garder visible dans la zone de notification...', 'Rechercher des mises à jour...', 'À propos de CyberFiles...'],
  it: ['Scorciatoie da tastiera', 'Documentazione online', 'FAQ', 'Registro modifiche', 'Segnala un problema', 'Copia informazioni diagnostiche', 'Aggiungi una stella su GitHub', 'Sito ufficiale', 'Dona', 'Mantieni visibile nell’area di notifica...', 'Controlla gli aggiornamenti...', 'Informazioni su CyberFiles...'],
  pt: ['Atalhos de teclado', 'Documentação online', 'Perguntas frequentes', 'Registro de alterações', 'Relatar um problema', 'Copiar informações de diagnóstico', 'Adicionar uma estrela no GitHub', 'Site oficial', 'Doar', 'Manter visível na área de notificação...', 'Verificar atualizações...', 'Sobre o CyberFiles...'],
};
const labelPaths = [
  'trayMenu.shortcuts',
  'trayMenu.docs',
  'trayMenu.faq',
  'trayMenu.changelog',
  'trayMenu.issues',
  'about.copyDiagnostics',
  'githubStar.idle',
  'trayMenu.website',
  'trayMenu.donate',
  'trayMenu.pinTray',
  'trayMenu.checkUpdates',
  'trayMenu.about',
];
for (const entry of registry.languages) {
  const code = entry.code;
  const expected = expectedLabels[code];
  if (!expected) {
    fail(`check-tray-help: add expected Help labels for shipped language ${code}`);
    continue;
  }
  const catalog = JSON.parse(read(`src/locales/${code}.json`));
  expected.forEach((want, index) => {
    const key = labelPaths[index];
    const value = key.split('.').reduce((current, segment) => current?.[segment], catalog);
    if (value !== want) {
      fail(`check-tray-help: ${code}.json ${key} is ${JSON.stringify(value)}, expected ${JSON.stringify(want)}`);
    }
  });
}

if (problems.length > 0) {
  console.error('::error::check-tray-help: the Help submenu standard drifted');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('check-tray-help: tray and More Help match the suite standard in six languages, with no clipping');
