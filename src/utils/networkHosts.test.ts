import assert from 'node:assert/strict';
import test from 'node:test';
import type { SavedNetworkHost } from '../types';
import {
  MAX_SAVED_NETWORK_HOSTS,
  SAVED_NETWORK_HOSTS_STORAGE_KEY,
  readSavedNetworkHosts,
  removeSavedNetworkHost,
  togglePinnedSavedNetworkHost,
  updateSavedNetworkHost,
  upsertSavedNetworkHost,
} from './networkHosts';

function installWindow(initial?: Record<string, string>) {
  const values = new Map<string, string>(Object.entries(initial ?? {}));
  const originalWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    },
  } as unknown as Window & typeof globalThis;
  return { values, restore: () => { globalThis.window = originalWindow; } };
}

test('readSavedNetworkHosts reads nothing from empty or corrupt storage', () => {
  const empty = installWindow();
  try {
    assert.deepEqual(readSavedNetworkHosts(), []);
  } finally {
    empty.restore();
  }
  const corrupt = installWindow({ [SAVED_NETWORK_HOSTS_STORAGE_KEY]: '{not json' });
  try {
    assert.deepEqual(readSavedNetworkHosts(), []);
  } finally {
    corrupt.restore();
  }
});

test('readSavedNetworkHosts migrates legacy strings, dedupes roots and sanitizes fields', () => {
  const env = installWindow({
    [SAVED_NETWORK_HOSTS_STORAGE_KEY]: JSON.stringify([
      '\\\\Legacy\\Share\\Folder',
      { path: '\\\\server\\share\\sub', alias: `  ${'a'.repeat(100)}  `, note: `  ${'n'.repeat(200)}  `, pinned: true },
      { path: '\\\\SERVER\\other', alias: 'Duplicate root' },
      { path: 'C:\\Local', alias: 'Ignored' },
      { path: '\\\\server2', alias: '   ', note: 4, pinned: 'true' },
      'not a unc path',
      null,
    ]),
  });
  try {
    const hosts = readSavedNetworkHosts();
    assert.equal(hosts.length, 3);
    assert.deepEqual(hosts[0], { path: '\\\\Legacy' });
    assert.equal(hosts[1].path, '\\\\server');
    assert.equal(hosts[1].alias, 'a'.repeat(80));
    assert.equal(hosts[1].note, 'n'.repeat(160));
    assert.equal(hosts[1].pinned, true);
    assert.equal(hosts[2].path, '\\\\server2');
    assert.equal(hosts[2].alias, undefined);
    assert.equal(hosts[2].note, undefined);
    assert.equal(hosts[2].pinned, undefined);
  } finally {
    env.restore();
  }
});

test('readSavedNetworkHosts stops at the saved host limit', () => {
  const env = installWindow({
    [SAVED_NETWORK_HOSTS_STORAGE_KEY]: JSON.stringify(
      Array.from({ length: MAX_SAVED_NETWORK_HOSTS + 5 }, (_, index) => ({ path: `\\\\host${index}\\share` })),
    ),
  });
  try {
    const hosts = readSavedNetworkHosts();
    assert.equal(hosts.length, MAX_SAVED_NETWORK_HOSTS);
    assert.equal(hosts[0].path, '\\\\host0');
  } finally {
    env.restore();
  }
});

test('upsertSavedNetworkHost adds to the front and moves an existing root to the front keeping its details', () => {
  const existing: SavedNetworkHost[] = [
    { path: '\\\\alpha', pinned: true },
    { path: '\\\\beta', alias: 'Beta' },
  ];
  const added = upsertSavedNetworkHost(existing, '\\\\gamma\\share\\folder');
  assert.deepEqual(added.map(host => host.path), ['\\\\gamma', '\\\\alpha', '\\\\beta']);

  const moved = upsertSavedNetworkHost(existing, '\\\\BETA\\share\\folder');
  assert.deepEqual(moved.map(host => host.path), ['\\\\BETA', '\\\\alpha']);
  assert.equal(moved[0].alias, 'Beta');

  assert.equal(upsertSavedNetworkHost(existing, 'C:\\Local'), existing);
});

test('upsertSavedNetworkHost keeps the saved host list bounded', () => {
  const full: SavedNetworkHost[] = Array.from({ length: MAX_SAVED_NETWORK_HOSTS }, (_, index) => ({ path: `\\\\host${index}` }));
  const next = upsertSavedNetworkHost(full, '\\\\new');
  assert.equal(next.length, MAX_SAVED_NETWORK_HOSTS);
  assert.equal(next[0].path, '\\\\new');
  assert.equal(next[MAX_SAVED_NETWORK_HOSTS - 1].path, `\\\\host${MAX_SAVED_NETWORK_HOSTS - 2}`);
});

test('removeSavedNetworkHost removes by host path case-insensitively', () => {
  const hosts: SavedNetworkHost[] = [{ path: '\\\\Server\\Share' }, { path: '\\\\Other' }];
  assert.deepEqual(removeSavedNetworkHost(hosts, '\\\\server\\share'), [{ path: '\\\\Other' }]);
  assert.deepEqual(removeSavedNetworkHost(hosts, '\\\\missing'), hosts);
});

test('updateSavedNetworkHost edits fields in place, clears with empty strings and ignores non-UNC input', () => {
  const hosts: SavedNetworkHost[] = [{ path: '\\\\server', alias: 'Old', note: 'Keep me', pinned: true }];

  const updated = updateSavedNetworkHost(hosts, '\\\\server\\share', { alias: '  New Alias  ', note: 'New note' });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].path, '\\\\server');
  assert.equal(updated[0].alias, 'New Alias');
  assert.equal(updated[0].note, 'New note');
  assert.equal(updated[0].pinned, true);

  const cleared = updateSavedNetworkHost(hosts, '\\\\server', { alias: '' });
  assert.equal(cleared[0].alias, undefined);
  assert.equal(cleared[0].note, 'Keep me');
  assert.equal(cleared[0].pinned, true);

  const added = updateSavedNetworkHost(hosts, '\\\\fresh\\share', { alias: '  Fresh  ', pinned: false });
  assert.equal(added.length, 2);
  assert.deepEqual(added[0], { path: '\\\\fresh', alias: 'Fresh', note: undefined, pinned: undefined });

  assert.equal(updateSavedNetworkHost(hosts, 'C:\\Local', { alias: 'No' }), hosts);
});

test('updateSavedNetworkHost keeps the bound when adding a new host', () => {
  const full: SavedNetworkHost[] = Array.from({ length: MAX_SAVED_NETWORK_HOSTS }, (_, index) => ({ path: `\\\\host${index}` }));
  const next = updateSavedNetworkHost(full, '\\\\new', {});
  assert.equal(next.length, MAX_SAVED_NETWORK_HOSTS);
  assert.equal(next[0].path, '\\\\new');
  assert.equal(next[MAX_SAVED_NETWORK_HOSTS - 1].path, `\\\\host${MAX_SAVED_NETWORK_HOSTS - 2}`);
});

test('togglePinnedSavedNetworkHost toggles an existing entry and pins an unknown one at the front', () => {
  const unpinned: SavedNetworkHost[] = [{ path: '\\\\server' }, { path: '\\\\other', pinned: true }];
  const pinned = togglePinnedSavedNetworkHost(unpinned, '\\\\server\\share');
  assert.equal(pinned[0].pinned, true);
  assert.equal(pinned[1].pinned, true);

  const unpinnedAgain = togglePinnedSavedNetworkHost(pinned, '\\\\server');
  assert.equal(unpinnedAgain[0].pinned, undefined);
  assert.equal(unpinnedAgain[0].path, '\\\\server');

  const added = togglePinnedSavedNetworkHost(unpinned, '\\\\new');
  assert.equal(added.length, 3);
  assert.deepEqual(added[0], { path: '\\\\new', pinned: true });

  assert.equal(togglePinnedSavedNetworkHost(unpinned, 'C:\\Local'), unpinned);
});
