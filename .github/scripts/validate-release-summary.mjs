import { readFileSync } from 'node:fs';
import { validateReleaseSummary } from './releaseSummary.mjs';

const root = new URL('../..', import.meta.url);
const read = (relative) => readFileSync(new URL(relative, root), 'utf8');

const template = read('.github/release-template.md');
const packageVersion = JSON.parse(read('package.json')).version;
const changelog = read('CHANGELOG.md');
const releaseTag = process.env.RELEASE_TAG ?? '';

const result = validateReleaseSummary({ template, packageVersion, changelog, releaseTag });

if (result.errors.length > 0) {
  for (const error of result.errors) console.error(`::error::${error}`);
  process.exit(1);
}

console.log(
  `Release summary valid: ${result.words} words for ${result.version}; rendered notes ${result.renderedLength}/${result.maxRenderedChars} chars.`,
);
