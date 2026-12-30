/**
 * Validates the release template before a tag can spend a full build.
 *
 * The checks are pure so the workflow script and the unit tests agree on the
 * exact rules. The release version marker in the template must match
 * package.json, the newest CHANGELOG.md section and the release tag; every
 * substitution token the workflow replaces must be present, because a missing
 * token makes `String.Replace` a silent no-op.
 */

const START_MARKER = '<!-- changelog-summary:start -->';
const END_MARKER = '<!-- changelog-summary:end -->';
const REQUIRED_TOKENS = [
  '{{VERSION}}',
  '{{VERSION_NUM}}',
  '{{VT_SCAN_STATUS}}',
  '{{INSTALLER_HASH}}',
  '{{PORTABLE_HASH}}',
];
const VERSION_MARKER_RE = /<!--\s*release-version:\s*([^\s>]+)\s*-->/g;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
// GitHub truncates release bodies around 10,000 characters in the releases list
// preview and can cut a link or table in half. Keep the rendered body below it.
const MAX_RENDERED_CHARS = 9700;

export function validateReleaseSummary({ template, packageVersion, changelog, releaseTag = '' }) {
  const errors = [];
  const count = (value, token) => value.split(token).length - 1;

  if (count(template, START_MARKER) !== 1 || count(template, END_MARKER) !== 1) {
    errors.push('Release template must contain exactly one changelog summary marker pair.');
  }

  const start = template.indexOf(START_MARKER);
  const end = template.indexOf(END_MARKER);
  let summary = '';

  if (start >= 0 && end > start) {
    summary = template
      .slice(start + START_MARKER.length, end)
      .replace(/<!--\s*[\s\S]*?-->/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[*_~`>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const words = summary.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? [];
  const appName = template.match(/^##\s+.*?\b(Cyber[A-Za-z0-9]+)\s+\{\{VERSION\}\}/m)?.[1];

  if (!summary) errors.push('Release summary is empty.');
  if (words.length < 20 || words.length > 55) {
    errors.push(`Release summary must contain 20-55 words; found ${words.length}.`);
  }
  if (summary.length > 360) errors.push('Release summary must be 360 characters or fewer.');
  if (/welcome\s+to\s+(?:the\s+)?official/i.test(summary)) {
    errors.push('Release summary must lead with changes, not a generic welcome.');
  }
  if (/\{\{(?:VERSION|RAW_VERSION|VERSION_NUM)\}\}/i.test(summary)) {
    errors.push('Release summary must not repeat a version token.');
  }
  if (/\b(?:TODO|TBD|REPLACE)\b/i.test(summary)) {
    errors.push('Release summary still contains placeholder text.');
  }
  if (appName && new RegExp(`\\b${appName}\\b`, 'i').test(summary)) {
    errors.push(`Release summary must not repeat the app name (${appName}).`);
  }

  const rendered = template
    .replace(/\{\{VERSION_NUM\}\}/g, packageVersion || '')
    .replace(/\{\{VERSION\}\}/g, `v${packageVersion || ''}`)
    .replace(/\{\{INSTALLER_HASH\}\}/g, 'x'.repeat(64))
    .replace(/\{\{PORTABLE_HASH\}\}/g, 'x'.repeat(64))
    .replace(/\{\{VT_SCAN_STATUS\}\}/g, 'x'.repeat(64))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (rendered.length > MAX_RENDERED_CHARS) {
    errors.push(
      `Rendered release notes are ${rendered.length} characters; keep them at ${MAX_RENDERED_CHARS} or fewer so GitHub does not truncate the preview and break the footer.`,
    );
  }

  const markers = [...template.matchAll(VERSION_MARKER_RE)];
  let version = null;
  if (markers.length !== 1) {
    errors.push('Release template must contain exactly one <!-- release-version: X.Y.Z --> marker.');
  } else {
    version = markers[0][1];
    if (!SEMVER_RE.test(version)) {
      errors.push(`Release template version marker "${version}" is not a semantic version.`);
    }
    if (!packageVersion || version !== packageVersion) {
      errors.push(
        `Release template version ${version} does not match package.json version ${packageVersion || '(missing)'}; rewrite the template for the new release.`,
      );
    }
    const changelogVersion = /^##\s+\[([^\]]+)\]/m.exec(changelog ?? '')?.[1] ?? null;
    if (!changelogVersion) {
      errors.push('CHANGELOG.md has no [version] section to compare with the release template.');
    } else if (changelogVersion !== version) {
      errors.push(
        `Release template version ${version} does not match the newest CHANGELOG.md section [${changelogVersion}].`,
      );
    }
    if (releaseTag) {
      const tagVersion = releaseTag.replace(/^v/, '');
      if (tagVersion !== version) {
        errors.push(`Release tag ${releaseTag} does not match the release template version ${version}.`);
      }
    }
  }

  for (const token of REQUIRED_TOKENS) {
    if (count(template, token) === 0) {
      errors.push(
        `Release template must carry ${token}; the workflow replaces it and the replacement is a no-op when it is missing.`,
      );
    }
  }

  return { errors, words: words.length, summary, version, renderedLength: rendered.length, maxRenderedChars: MAX_RENDERED_CHARS };
}
