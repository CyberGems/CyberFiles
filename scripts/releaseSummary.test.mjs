import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { validateReleaseSummary } from '../.github/scripts/releaseSummary.mjs';

const root = path.resolve(import.meta.dirname, '..');
const summary =
  'Adds focused file manager improvements with clearer folder navigation, faster list refresh, safer archive handling and smoother keyboard use across both panes for daily work.';

function template(overrides = {}) {
  const marker = overrides.marker ?? '<!-- release-version: 1.2.3 -->';
  return [
    marker,
    '## 📁 CyberFiles {{VERSION}}: Release Notes',
    '<!-- changelog-summary:start -->',
    overrides.summary ?? summary,
    '<!-- changelog-summary:end -->',
    '{{VERSION_NUM}} {{VT_SCAN_STATUS}} {{INSTALLER_HASH}} {{PORTABLE_HASH}}',
  ].join('\n');
}

const changelogFor = (version) => `# Changelog\n\n## [${version}] - 2026-01-01\n\n- Change.\n`;
const validInput = (overrides = {}) => ({
  template: template(overrides),
  packageVersion: '1.2.3',
  changelog: changelogFor('1.2.3'),
  releaseTag: 'v1.2.3',
  ...overrides,
});

test('accepts a fresh template matching package, changelog and tag', () => {
  const result = validateReleaseSummary(validInput());
  assert.deepEqual(result.errors, []);
  assert.equal(result.version, '1.2.3');
  assert.ok(result.words >= 20 && result.words <= 55);
});

test('rejects a template left on the previous release version', () => {
  const result = validateReleaseSummary(validInput({
    template: template({ marker: '<!-- release-version: 1.2.2 -->' }),
  }));
  assert.ok(result.errors.some((error) => /does not match package\.json version 1\.2\.3/.test(error)));
});

test('rejects a template whose version does not match the newest changelog section', () => {
  const result = validateReleaseSummary(validInput({
    template: template({ marker: '<!-- release-version: 1.2.4 -->' }),
    packageVersion: '1.2.4',
    releaseTag: 'v1.2.4',
  }));
  assert.ok(result.errors.some((error) => /newest CHANGELOG\.md section \[1\.2\.3\]/.test(error)));
});

test('rejects a release tag that disagrees with the template version', () => {
  const result = validateReleaseSummary(validInput({ releaseTag: 'v1.2.4' }));
  assert.ok(result.errors.some((error) => /Release tag v1\.2\.4/.test(error)));
});

test('requires the version marker, version tokens and post-build tokens', () => {
  const missingMarker = validateReleaseSummary(validInput({
    template: template().replace('<!-- release-version: 1.2.3 -->', ''),
  }));
  assert.ok(missingMarker.errors.some((error) => /release-version/.test(error)));

  const missingToken = validateReleaseSummary(validInput({
    template: template().replace('{{VERSION_NUM}}', '1.2.3'),
  }));
  assert.ok(missingToken.errors.some((error) => /\{\{VERSION_NUM\}\}/.test(error)));

  const duplicateMarker = validateReleaseSummary(validInput({
    template: `<!-- release-version: 1.2.3 -->\n${template()}`,
  }));
  assert.ok(duplicateMarker.errors.some((error) => /exactly one/.test(error)));
});

test('the repository release template matches the current package version and changelog', () => {
  const result = validateReleaseSummary({
    template: readFileSync(path.join(root, '.github/release-template.md'), 'utf8'),
    packageVersion: JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version,
    changelog: readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'),
    releaseTag: `v${JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version}`,
  });
  assert.deepEqual(result.errors, []);
});
