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
 * The parsers live in `versionCheck.mjs` so they can be tested; this file
 * reads the repository and reports.
 *
 * Usage: node scripts/check-versions.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cargoLockVersion, cargoTomlVersion, compareVersions } from './versionCheck.mjs';

const root = join(import.meta.dirname, '..');

function readJson(relative) {
  return JSON.parse(readFileSync(join(root, relative), 'utf8'));
}

function readText(relative) {
  return readFileSync(join(root, relative), 'utf8');
}

const sources = [
  { file: 'package.json', version: () => readJson('package.json').version },
  { file: 'package-lock.json', version: () => readJson('package-lock.json').version },
  {
    file: 'package-lock.json (packages[""])',
    version: () => readJson('package-lock.json').packages?.['']?.version ?? null,
  },
  { file: 'src-tauri/tauri.conf.json', version: () => readJson('src-tauri/tauri.conf.json').version },
  { file: 'src-tauri/Cargo.toml', version: () => cargoTomlVersion(readText('src-tauri/Cargo.toml')) },
  {
    file: 'src-tauri/Cargo.lock',
    version: () => cargoLockVersion(readText('src-tauri/Cargo.lock'), 'cyberfiles'),
  },
];

const { reference, missing, mismatched } = compareVersions(sources);

if (missing.length > 0) {
  for (const file of missing) console.error(`::error::check-versions: could not read a version from ${file}`);
  process.exit(1);
}

if (mismatched.length > 0) {
  console.error(`::error::check-versions: package.json is ${reference} but:`);
  for (const { file, version } of mismatched) console.error(`  - ${file} is ${version}`);
  console.error('  Bump every copy together: package.json, package-lock.json (both fields),');
  console.error('  src-tauri/tauri.conf.json, src-tauri/Cargo.toml and the Cargo.lock package entry.');
  process.exit(1);
}

console.log(`check-versions: every manifest agrees on ${reference}`);
