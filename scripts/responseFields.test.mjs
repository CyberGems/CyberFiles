import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  RESPONSE_STRUCTS,
  camelCaseField,
  checkResponseFields,
  frontendInterfaceFields,
  rustStructFields,
} from './responseFields.mjs';

const root = path.resolve(import.meta.dirname, '..');

function frontendSources() {
  const walk = (directory, collected = []) => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) walk(full, collected);
      else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
    }
    return collected;
  };
  return walk(path.join(root, 'src')).map(file => ({ file, source: readFileSync(file, 'utf8') }));
}

function rustSources() {
  return readdirSync(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFileSync(path.join(root, 'src-tauri/src', file), 'utf8'));
}

test('the camelCase mapping matches what serde does', () => {
  assert.equal(camelCaseField('has_more'), 'hasMore');
  assert.equal(camelCaseField('view_state_mode'), 'viewStateMode');
  assert.equal(camelCaseField('entries'), 'entries');
});

test('a struct with rename_all reports camelCase fields', () => {
  const rust = [
    `
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryCounts {
    file_count: usize,
    folder_count: usize,
}
`,
  ];
  assert.deepEqual(rustStructFields(rust, 'DirectoryCounts'), ['fileCount', 'folderCount']);
});

test('a struct without rename_all keeps its snake_case fields', () => {
  // Not every struct opts in; assuming camelCase everywhere would produce a
  // false mismatch on every field.
  const rust = [
    `
#[derive(Serialize)]
struct Plain {
    has_more: bool,
}
`,
  ];
  assert.deepEqual(rustStructFields(rust, 'Plain'), ['has_more']);
});

test('a missing struct is null, not an empty list', () => {
  // An empty list would compare equal to an interface with no fields.
  assert.equal(rustStructFields(['fn main() {}'], 'Gone'), null);
});

test('an interface reports its fields, optional ones included', () => {
  const frontend = [
    { file: 'a.ts', source: 'interface LoadedNativeFolder {\n  rootPath: string;\n  viewStateMode?: string | null;\n}\n' },
  ];
  assert.deepEqual(frontendInterfaceFields(frontend, 'LoadedNativeFolder'), ['rootPath', 'viewStateMode']);
  assert.equal(frontendInterfaceFields(frontend, 'Gone'), null);
});

test('a field the frontend reads and Rust does not send is reported', () => {
  const rust = [
    `#[serde(rename_all = "camelCase")]
struct DirectoryListing {
    root_path: String,
}
`,
  ];
  const frontend = [{ file: 'a.ts', source: 'interface LoadedNativeFolder {\n  rootPath: string;\n  ghost: string;\n}\n' }];
  const problems = checkResponseFields(frontend, rust);
  // Every pair absent from this fixture reports as a missing struct, which is
  // correct; the assertion targets the ghost field.
  assert.ok(problems.some(problem => problem.includes('reads `ghost` from DirectoryListing')));
});

test('a field Rust sends and the frontend ignores is reported', () => {
  const rust = [
    `#[serde(rename_all = "camelCase")]
struct DirectoryListing {
    root_path: String,
    brand_new: bool,
}
`,
  ];
  const frontend = [{ file: 'a.ts', source: 'interface LoadedNativeFolder {\n  rootPath: string;\n}\n' }];
  const problems = checkResponseFields(frontend, rust);
  assert.ok(problems.some(problem => problem.includes('DirectoryListing sends `brandNew`')));
});

test('the real structs and interfaces agree on every field', () => {
  assert.deepEqual(checkResponseFields(frontendSources(), rustSources()), []);
});

test('the pairs in the table all exist in the real sources', () => {
  const rust = rustSources();
  const frontend = frontendSources();
  for (const pair of RESPONSE_STRUCTS) {
    assert.notEqual(rustStructFields(rust, pair.rust), null, `${pair.rust} must exist in Rust`);
    assert.notEqual(
      frontendInterfaceFields(frontend, pair.frontend),
      null,
      `${pair.frontend} must exist in the frontend`,
    );
  }
});

test('a renamed Rust field is caught against the real files', () => {
  const rust = rustSources().join('\n').replace('    has_more: bool,', '    has_more_items: bool,');
  const problems = checkResponseFields(frontendSources(), [rust]);
  // Renaming has_more affects both structs that carry it.
  assert.ok(problems.some(problem => problem.includes('reads `hasMore`')));
});

test('the table grows when a serialized struct gains an interface', () => {
  // The gap this check closes is coverage, not correctness: a struct left off
  // the table is simply unguarded. A floor keeps a trimmed table from passing.
  assert.ok(
    RESPONSE_STRUCTS.length >= 30,
    `expected the full response surface, got ${RESPONSE_STRUCTS.length} pairs`,
  );
  // Every pair is compared, so a pair pointing at a wrong name fails above.
  // This asserts the direction: a struct that stopped being serialized should
  // not stay on the table pretending to be covered.
  const rust = rustSources();
  for (const pair of RESPONSE_STRUCTS) {
    const fields = rustStructFields(rust, pair.rust);
    assert.ok(fields !== null && fields.length > 0, `${pair.rust} must serialize at least one field`);
  }
});
