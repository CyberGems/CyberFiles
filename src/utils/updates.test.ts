import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearSkippedVersion,
  extractLocalizedReleaseNotes,
  formatUpdaterError,
  getAutoCheckUpdates,
  getNotifiedVersion,
  getSkippedVersion,
  isSkippedVersion,
  isUpdaterNetworkError,
  releasePageUrl,
  sanitizeReleaseNotes,
  setAutoCheckUpdates,
  setNotifiedVersion,
  setSkippedVersion,
} from './updates';

/** Installs the bare `localStorage` global this module reads, like the app. */
function installStorage(initial?: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  globalThis.localStorage = storage as unknown as Storage;
  globalThis.window = { localStorage: storage } as unknown as Window & typeof globalThis;
  return {
    values,
    restore: () => {
      globalThis.localStorage = originalStorage;
      globalThis.window = originalWindow;
    },
  };
}

test('automatic checks are on unless the user turned them off', () => {
  const env = installStorage();
  try {
    assert.equal(getAutoCheckUpdates(), true, 'a missing key means on');
    setAutoCheckUpdates(false);
    assert.equal(getAutoCheckUpdates(), false);
    setAutoCheckUpdates(true);
    assert.equal(getAutoCheckUpdates(), true);
  } finally {
    env.restore();
  }
});

test('only the exact string "false" turns automatic checks off', () => {
  // A half-written or unexpected value must not silently disable updates.
  for (const stored of ['0', 'no', '', 'FALSE ', 'null']) {
    const env = installStorage({ cyberfiles_auto_check_updates_v1: stored });
    try {
      assert.equal(getAutoCheckUpdates(), true, `"${stored}" must not count as opt-out`);
    } finally {
      env.restore();
    }
  }
});

test('the notified version round-trips', () => {
  const env = installStorage();
  try {
    assert.equal(getNotifiedVersion(), null);
    setNotifiedVersion('0.13.0');
    assert.equal(getNotifiedVersion(), '0.13.0');
  } finally {
    env.restore();
  }
});

test('a skipped version ignores a leading v and case', () => {
  const env = installStorage();
  try {
    setSkippedVersion('v0.13.0');
    assert.equal(getSkippedVersion(), '0.13.0', 'the stored value is normalized');
    // The manifest and the tag disagree on the prefix, and the match must survive it.
    assert.equal(isSkippedVersion('0.13.0'), true);
    assert.equal(isSkippedVersion('V0.13.0'), true);
    assert.equal(isSkippedVersion('v0.13.0'), true);
    assert.equal(isSkippedVersion('0.13.1'), false);
    assert.equal(isSkippedVersion(null), false);
    assert.equal(isSkippedVersion(undefined), false);
  } finally {
    env.restore();
  }
});

test('with nothing skipped, every version is offered', () => {
  const env = installStorage();
  try {
    assert.equal(isSkippedVersion('0.13.0'), false);
    clearSkippedVersion();
    assert.equal(getSkippedVersion(), null);
  } finally {
    env.restore();
  }
});

test('clearing the skipped version forgets it', () => {
  const env = installStorage();
  try {
    setSkippedVersion('1.2.3');
    assert.equal(isSkippedVersion('1.2.3'), true);
    clearSkippedVersion();
    assert.equal(isSkippedVersion('1.2.3'), false);
  } finally {
    env.restore();
  }
});

test('a blocked storage falls back to the safe defaults', () => {
  const originalStorage = globalThis.localStorage;
  const originalWindow = globalThis.window;
  const blocked = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('blocked'); },
    removeItem: () => { throw new Error('blocked'); },
  };
  globalThis.localStorage = blocked as unknown as Storage;
  globalThis.window = { localStorage: blocked } as unknown as Window & typeof globalThis;
  try {
    // Reading fails as "no preference", which means the default of on.
    assert.equal(getAutoCheckUpdates(), true);
    assert.equal(getSkippedVersion(), null);
    assert.equal(getNotifiedVersion(), null);
    // Writing fails silently instead of throwing into the caller.
    assert.doesNotThrow(() => setAutoCheckUpdates(false));
    assert.doesNotThrow(() => setSkippedVersion('1.0.0'));
    assert.doesNotThrow(() => clearSkippedVersion());
  } finally {
    globalThis.localStorage = originalStorage;
    globalThis.window = originalWindow;
  }
});

test('a release page link always carries exactly one v', () => {
  const tag = (version: string) => releasePageUrl(version).split('/tag/')[1];
  assert.equal(tag('0.13.0'), 'v0.13.0');
  assert.equal(tag('v0.13.0'), 'v0.13.0');
  assert.equal(tag('  v0.13.0  '), 'v0.13.0');
  // A doubled prefix used to produce a tag that does not exist.
  assert.equal(tag('vv0.13.0'), 'v0.13.0');
});

test('an updater error is reduced to one readable line', () => {
  assert.equal(formatUpdaterError(null), 'Unknown error');
  assert.equal(formatUpdaterError(undefined), 'Unknown error');
  assert.equal(formatUpdaterError(''), 'Unknown error');
  assert.equal(formatUpdaterError('   '), 'Unknown error');
  assert.equal(formatUpdaterError('network unreachable'), 'network unreachable');
  assert.equal(formatUpdaterError(new Error('manifest 404')), 'manifest 404');
  // A bare object from the plugin carries the useful part in one of its fields.
  assert.equal(formatUpdaterError({ message: 'TLS failure' }), 'TLS failure');
  assert.equal(formatUpdaterError({ error: 'bad signature' }), 'bad signature');
  assert.equal(formatUpdaterError(7), '7');
});

test('a nested cause is appended when it adds information', () => {
  const withCause = new Error('update failed', { cause: new Error('certificate expired') });
  const formatted = formatUpdaterError(withCause);
  assert.ok(formatted.startsWith('update failed'));
  assert.ok(formatted.includes('certificate expired'));

  // The same text twice is not worth showing twice.
  const repeated = new Error('same', { cause: new Error('same') });
  assert.equal(formatUpdaterError(repeated), 'same');
});

test('a network failure is recognized so the user is not told to retry forever', () => {
  for (const message of [
    'fetch failed',
    'Network error',
    'could not connect',
    'connection timed out',
    'timed out',
    'dns lookup failed',
    'tls handshake',
    'invalid certificate',
    'error sending request for url',
    'connection reset by peer',
    'host unreachable',
    'name resolution failed',
    '502 Bad Gateway',
    '503 Service Unavailable',
  ]) {
    assert.equal(isUpdaterNetworkError(message), true, `"${message}" is a transport problem`);
  }

  for (const message of ['signature verification failed', 'no update available', 'permission denied']) {
    assert.equal(isUpdaterNetworkError(message), false, `"${message}" is not a transport problem`);
  }
});

test('Spanish notes are picked when the interface is Spanish', () => {
  const body = [
    '## What is new',
    'Faster copy.',
    '<details>',
    '<summary>Español</summary>',
    '## Novedades',
    'Copia más rápida.',
    '</details>',
  ].join('\n');

  const spanish = extractLocalizedReleaseNotes(body, 'es');
  assert.ok(spanish.includes('Copia más rápida.'));
  assert.equal(spanish.includes('Faster copy.'), false);
});

test('every other language reads the English notes without the Spanish block', () => {
  const body = [
    '## What is new',
    'Faster copy.',
    '<details>',
    '<summary>Español</summary>',
    '## Novedades',
    'Copia más rápida.',
    '</details>',
  ].join('\n');

  for (const language of ['en', 'de', 'fr', 'it', 'pt']) {
    const notes = extractLocalizedReleaseNotes(body, language);
    assert.ok(notes.includes('Faster copy.'), `${language} keeps the English notes`);
    assert.equal(notes.includes('Copia más rápida.'), false, `${language} drops the Spanish block`);
    assert.equal(notes.includes('<details>'), false);
  }
});

test('an empty body produces empty notes, not the string "undefined"', () => {
  assert.equal(extractLocalizedReleaseNotes(null, 'en'), '');
  assert.equal(extractLocalizedReleaseNotes(undefined, 'es'), '');
  assert.equal(extractLocalizedReleaseNotes('', 'es'), '');
  assert.equal(sanitizeReleaseNotes(null), '');
});

test('the release-page furniture is removed from the notes', () => {
  const body = [
    '<!-- TODO remove before publish -->',
    '<p align="center"><img src="logo.png"></p>',
    '## What is new',
    '- A real bullet.',
    '## 📦 Downloads',
    '- setup.exe',
    '> New to CyberFiles? Start here.',
    '## ⚠️ Before you install',
    'Close the app first.',
    '---',
    '*Crafted with precision',
  ].join('\n');

  const notes = sanitizeReleaseNotes(body);
  assert.ok(notes.includes('A real bullet.'));
  // Every piece of release-page chrome is gone.
  for (const gone of ['TODO remove', '<p align', '📦 Downloads', 'setup.exe', 'New to CyberFiles', 'Before you install', 'Close the app first', 'Crafted with precision']) {
    assert.equal(notes.includes(gone), false, `"${gone}" must be stripped`);
  }
});

test('sanitized notes do not keep runs of blank lines', () => {
  const notes = sanitizeReleaseNotes('First.\n\n\n\n\nSecond.\n');
  assert.equal(notes, 'First.\n\nSecond.');
});

test('the install notice is removed with the template info badge in both languages', () => {
  const english = [
    '## 📁 CyberFiles v0.15.0: Release Notes',
    '### ✨ Key Features & Highlights',
    '- A real bullet.',
    '---',
    '### ℹ️ Before you install',
    '- English SmartScreen notice.',
    '---',
    '### 📦 Downloads & Packages',
    '- setup.exe',
  ].join('\n');
  const sanitized = sanitizeReleaseNotes(english);
  assert.ok(sanitized.includes('A real bullet.'));
  assert.equal(sanitized.includes('Before you install'), false);
  assert.equal(sanitized.includes('English SmartScreen notice.'), false);
  assert.equal(sanitized.endsWith('---'), false);

  const bilingual = [
    '## 📁 CyberFiles v0.15.0: Release Notes',
    '### ✨ Key Features & Highlights',
    '- A real bullet.',
    '### ℹ️ Before you install',
    '- English SmartScreen notice.',
    '<details>',
    '<summary>🇪🇸 Ver notas de la versión en Español</summary>',
    '### ✨ Novedades destacadas',
    '- Viñeta real.',
    '### ℹ️ Antes de instalar',
    '- Aviso de SmartScreen en español.',
    '</details>',
  ].join('\n');

  const spanish = extractLocalizedReleaseNotes(bilingual, 'es');
  assert.ok(spanish.includes('Viñeta real.'));
  assert.equal(spanish.includes('Antes de instalar'), false);
  assert.equal(spanish.includes('SmartScreen'), false);

  const englishOnly = extractLocalizedReleaseNotes(bilingual, 'en');
  assert.ok(englishOnly.includes('A real bullet.'));
  assert.equal(englishOnly.includes('Before you install'), false);
  assert.equal(englishOnly.includes('SmartScreen'), false);
  assert.equal(englishOnly.includes('Viñeta real.'), false);
  assert.equal(englishOnly.endsWith('---'), false);
});

test('the Spanish block survives the English sanitizer only when asked for', () => {
  const body = [
    'English note.',
    '<details>',
    '<summary>Español</summary>',
    'Nota en español.',
    '</details>',
  ].join('\n');

  assert.equal(extractLocalizedReleaseNotes(body, 'en').includes('Nota en español.'), false);
  assert.equal(extractLocalizedReleaseNotes(body, 'es'), 'Nota en español.');
});
