#!/usr/bin/env node
/**
 * One version, every file that carries it.
 *
 * A release is built from four numbers and they must agree before the tag
 * exists: `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`
 * and `src-tauri/Cargo.lock`. `release.yml` already refuses a tag that
 * disagrees, but nothing checked the copies against each other, so
 * `package-lock.json` sat four releases behind and `Cargo.lock` kept the
 * previous version in its local package entry. `npm ci` does not fail on
 * either, so the drift survived every green build.
 *
 * The two lock files are included because they are the copies a tool rewrites:
 * `npm install` updates `package-lock.json` and `cargo build` updates
 * `Cargo.lock`, so a bump that forgets one leaves the repository inconsistent
 * until something regenerates it.
 *
 * Usage: node scripts/check-versions.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

function readJson(relative) {
  return JSON.parse(readFileSync(join(root, relative), 'utf8'));
}

function cargoPackageVersion(relative, name) {
  const source = readFileSync(join(root, relative), 'utf8');
  if (!name) {
    // Cargo.toml: the `[package]` block first, so a dependency named like the
    // app is never read, and the version key there takes no indentation.
    const block = source.match(/^\[package\][\s\S]*?(?=\n\[)/m)?.[0] ?? source;
    const match = block.match(/^version\s*=\s*"([^"]+)"/m);
    return match?.[1] ?? null;
  }

  /* Cargo.lock lists every crate, so the match has to stop at this one's
     entry. Splitting on the separators and looking for the package whose
     `name` is the argument is exact; a regex over the whole file also matched
     an unrelated dependency entry (webview2-com) that happened to come first. */
  for (const block of source.split(/\[\[package\]\]/).slice(1)) {
    const lines = block.split(/\r?\n/);
    const nameLine = lines.find(line => line.trimStart().startsWith('name = '));
    if (nameLine?.split('"')[1] !== name) continue;
    const versionLine = lines.find(line => line.trimStart().startsWith('version = '));
    return versionLine?.split('"')[1] ?? null;
  }
  return null;
}

const sources = [
  { file: 'package.json', version: () => readJson('package.json').version },
  { file: 'package-lock.json', version: () => readJson('package-lock.json').version },
  {
    file: 'package-lock.json (packages[""])',
    version: () => readJson('package-lock.json').packages?.['']?.version ?? null,
  },
  { file: 'src-tauri/tauri.conf.json', version: () => readJson('src-tauri/tauri.conf.json').version },
  { file: 'src-tauri/Cargo.toml', version: () => cargoPackageVersion('src-tauri/Cargo.toml') },
  { file: 'src-tauri/Cargo.lock', version: () => cargoPackageVersion('src-tauri/Cargo.lock', 'cyberfiles') },
];

const reference = sources[0].version();
const mismatched = [];
const missing = [];
for (const source of sources.slice(1)) {
  const value = source.version();
  if (!value) missing.push(source.file);
  else if (value !== reference) mismatched.push(`${source.file} is ${value}`);
}

if (missing.length > 0) {
  for (const file of missing) console.error(`::error::check-versions: could not read a version from ${file}`);
  process.exit(1);
}

if (mismatched.length > 0) {
  console.error(`::error::check-versions: package.json is ${reference} but:`);
  for (const line of mismatched) console.error(`  - ${line}`);
  console.error('  Bump every copy together: package.json, package-lock.json (both fields),');
  console.error('  src-tauri/tauri.conf.json, src-tauri/Cargo.toml and the Cargo.lock package entry.');
  process.exit(1);
}

console.log(`check-versions: every manifest agrees on ${reference}`);
