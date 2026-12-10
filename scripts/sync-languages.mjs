#!/usr/bin/env node
/**
 * Generates src-tauri/src/languages.rs from src/locales/languages.json.
 *
 * Rust cannot import a JSON file that lives in the frontend tree, and a second
 * hand-written list of language codes is exactly what this repository is trying
 * to remove. The generator is the bridge: the registry stays the only list.
 *
 * Validation and rendering live in `languageSync.mjs` so they can be tested
 * without disk. This file reads, writes and reports.
 *
 * Usage:
 *   node scripts/sync-languages.mjs           rewrite the artifact
 *   node scripts/sync-languages.mjs --check   fail if the artifact is stale
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isArtifactStale, renderLanguages, validateRegistry } from './languageSync.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const registryPath = resolve(root, 'src/locales/languages.json');
const artifactPath = resolve(root, 'src-tauri/src/languages.rs');

function fail(message) {
  console.error(`i18n:sync: ${message}`);
  process.exit(1);
}

function loadRegistry() {
  if (!existsSync(registryPath)) {
    fail(`missing registry at ${registryPath}`);
  }
  let registry;
  try {
    registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  } catch (error) {
    fail(`could not parse ${registryPath}: ${error.message}`);
  }
  const problems = validateRegistry(registry);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`i18n:sync: ${problem}`);
    process.exit(1);
  }
  return registry;
}

const registry = loadRegistry();
const rendered = renderLanguages(registry);
const check = process.argv.includes('--check');

if (check) {
  const current = existsSync(artifactPath) ? readFileSync(artifactPath, 'utf8') : '';
  if (isArtifactStale(current, rendered)) {
    fail('src-tauri/src/languages.rs is stale. Run `npm run i18n:sync`.');
  }
  console.log('i18n:sync: src-tauri/src/languages.rs matches the registry');
} else {
  writeFileSync(artifactPath, rendered, 'utf8');
  const codes = registry.languages.map(entry => entry.code).join(', ');
  console.log(`i18n:sync: wrote src-tauri/src/languages.rs (${codes})`);
}
