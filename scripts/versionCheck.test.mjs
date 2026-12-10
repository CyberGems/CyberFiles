import assert from 'node:assert/strict';
import test from 'node:test';
import { cargoLockVersion, cargoTomlVersion, compareVersions } from './versionCheck.mjs';

test('reads the version from the Cargo.toml package block', () => {
  const source = [
    '[package]',
    'name = "cyberfiles"',
    'version = "0.13.0"',
    'edition = "2021"',
    '',
    '[dependencies]',
    'serde = { version = "1" }',
  ].join('\n');
  assert.equal(cargoTomlVersion(source), '0.13.0');
});

test('a dependency named like the app never wins', () => {
  // `[dependencies.cyberfiles]` would sit before `[package]` in a workspace
  // that depends on the app. Only the `[package]` block may be read.
  const source = [
    '[dependencies.cyberfiles]',
    'version = "9.9.9"',
    '',
    '[package]',
    'name = "app"',
    'version = "1.2.3"',
  ].join('\n');
  assert.equal(cargoTomlVersion(source), '1.2.3');
});

test('an indented version is not the package version', () => {
  // `[package.metadata.release]` can carry its own indented `version`; the
  // key must start at column zero to count.
  const source = [
    '[package]',
    'name = "app"',
    'version = "2.0.0"',
    '',
    '[package.metadata.release]',
    '  version = "should-not-match"',
  ].join('\n');
  assert.equal(cargoTomlVersion(source), '2.0.0');
});

test('a Cargo.toml without a version is reported as missing', () => {
  assert.equal(cargoTomlVersion('[package]\nname = "app"\n'), null);
});

test('reads one package from a Cargo.lock that lists many', () => {
  const source = [
    'version = 3',
    '',
    '[[package]]',
    'name = "webview2-com"',
    'version = "2.0.1"',
    '',
    '[[package]]',
    'name = "cyberfiles"',
    'version = "0.13.0"',
    'dependencies = [',
    ' "serde",',
    ']',
  ].join('\n');
  assert.equal(cargoLockVersion(source, 'cyberfiles'), '0.13.0');
  assert.equal(cargoLockVersion(source, 'serde'), null);
});

test('a lock entry with CRLF line endings still parses', () => {
  const source = [
    '[[package]]',
    'name = "cyberfiles"',
    'version = "0.13.0"',
  ].join('\r\n');
  assert.equal(cargoLockVersion(source, 'cyberfiles'), '0.13.0');
});

test('a missing package in the lock returns null, not a neighbour', () => {
  // The first crate must not be returned for a name that never appears.
  const source = '[[package]]\nname = "a"\nversion = "1.0.0"\n';
  assert.equal(cargoLockVersion(source, 'b'), null);
});

test('agreeing manifests produce no findings', () => {
  const sources = [
    { file: 'package.json', version: () => '1.0.0' },
    { file: 'Cargo.toml', version: () => '1.0.0' },
  ];
  assert.deepEqual(compareVersions(sources), { reference: '1.0.0', missing: [], mismatched: [] });
});

test('a disagreement names the file and its version', () => {
  const sources = [
    { file: 'package.json', version: () => '1.0.0' },
    { file: 'Cargo.lock', version: () => '0.9.0' },
  ];
  const result = compareVersions(sources);
  assert.equal(result.reference, '1.0.0');
  assert.deepEqual(result.mismatched, [{ file: 'Cargo.lock', version: '0.9.0' }]);
  assert.deepEqual(result.missing, []);
});

test('an unreadable version is missing, not a mismatch', () => {
  const sources = [
    { file: 'package.json', version: () => '1.0.0' },
    { file: 'Cargo.toml', version: () => null },
  ];
  const result = compareVersions(sources);
  assert.deepEqual(result.missing, ['Cargo.toml']);
  assert.deepEqual(result.mismatched, []);
});
