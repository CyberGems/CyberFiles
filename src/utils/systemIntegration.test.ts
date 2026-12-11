import test from 'node:test';
import assert from 'node:assert/strict';
import { getLaunchTargetPath } from './systemIntegration';

test('resolves camelCase targetPath from launch context', () => {
  assert.equal(getLaunchTargetPath({ startup: false, targetPath: 'C:\\Projects' }), 'C:\\Projects');
});

test('an empty targetPath resolves to null instead of the launch folder', () => {
  assert.equal(getLaunchTargetPath({ startup: false, targetPath: '' }), null);
});

test('a snake_case payload reads null, because serde sends camelCase', () => {
  // Rust has `#[serde(rename_all = "camelCase")]` on LaunchContext, so a
  // snake_case field is never on the wire. `scripts/responseFields.mjs`
  // enforces the interface against the Rust struct; this pins the cast.
  const asWire = { startup: false, target_path: 'C:\\Downloads' } as unknown as {
    startup: boolean;
    targetPath?: string | null;
  };
  assert.equal(getLaunchTargetPath(asWire), null);
});

test('returns null when target path is missing or empty', () => {
  assert.equal(getLaunchTargetPath(null), null);
  assert.equal(getLaunchTargetPath(undefined), null);
  assert.equal(getLaunchTargetPath({ startup: true, targetPath: null }), null);
});
