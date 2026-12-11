import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearRecoverySnapshot,
  readRecoverySnapshot,
  writeRecoverySnapshot,
  type RecoveryInvoker,
  type RecoverySnapshot,
} from './recoverySnapshot';

/**
 * Installs a `window` that looks like the Tauri webview, which is what the
 * module checks before touching `invoke`. Without it every function returns
 * early and the command wiring stays untested.
 */
function installDesktop() {
  const originalWindow = globalThis.window;
  globalThis.window = { __TAURI_INTERNALS__: {} } as unknown as Window & typeof globalThis;
  return () => { globalThis.window = originalWindow; };
}

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    savedAt: 1_700_000_000_000,
    activePane: 'left',
    activeLeftTabIndex: 0,
    activeRightTabIndex: 0,
    leftTabs: [{ id: 'tab-1', currentPath: 'C:\\Docs' }],
    rightTabs: [],
    ...overrides,
  } as unknown as RecoverySnapshot;
}

/** Records the calls and answers from a queue. */
function stubInvoker(answers: unknown[] = []) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const invoker = (async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    const answer = answers.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  }) as RecoveryInvoker;
  return { calls, invoker };
}

test('a write sends the snapshot as JSON to the Rust command', async () => {
  const restore = installDesktop();
  const { calls, invoker } = stubInvoker();
  try {
    const payload = snapshot();
    await writeRecoverySnapshot(payload, invoker);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].command, 'write_recovery_snapshot');
    // Rust stores the string verbatim, so the frontend owns the wire format.
    const data = calls[0].args?.data;
    assert.equal(typeof data, 'string');
    assert.deepEqual(JSON.parse(data as string), payload);
  } finally {
    restore();
  }
});

test('a failed write is swallowed: recovery must never disturb the session', async () => {
  const restore = installDesktop();
  const { invoker } = stubInvoker([new Error('disk full')]);
  try {
    await assert.doesNotReject(writeRecoverySnapshot(snapshot(), invoker));
  } finally {
    restore();
  }
});

test('a read parses a valid snapshot back', async () => {
  const restore = installDesktop();
  const payload = snapshot();
  const { calls, invoker } = stubInvoker([JSON.stringify(payload)]);
  try {
    const result = await readRecoverySnapshot(invoker);
    assert.equal(calls[0].command, 'read_recovery_snapshot');
    assert.deepEqual(result, payload);
  } finally {
    restore();
  }
});

test('an empty read means no recovery', async () => {
  const restore = installDesktop();
  try {
    // A file that is missing, empty or literally null all mean the same thing:
    // there is nothing to offer, and the caller must not see a half-parsed value.
    for (const answer of [null, undefined, '', 'null']) {
      const { invoker } = stubInvoker([answer]);
      assert.equal(await readRecoverySnapshot(invoker), null, `${String(answer)} must read as no recovery`);
    }
  } finally {
    restore();
  }
});

test('a corrupted file reads as no recovery, not as a crash', async () => {
  const restore = installDesktop();
  try {
    // Invalid JSON.
    assert.equal(await readRecoverySnapshot(stubInvoker(['{not json']).invoker), null);
    // Valid JSON with the wrong shape.
    assert.equal(await readRecoverySnapshot(stubInvoker([JSON.stringify({ hello: 'world' })]).invoker), null);
    // The shape that used to reach the modal's render.
    const withNullTab = snapshot({ leftTabs: [null] });
    assert.equal(await readRecoverySnapshot(stubInvoker([JSON.stringify(withNullTab)]).invoker), null);
  } finally {
    restore();
  }
});

test('a failing read returns null instead of throwing', async () => {
  const restore = installDesktop();
  try {
    assert.equal(await readRecoverySnapshot(stubInvoker([new Error('io')]).invoker), null);
  } finally {
    restore();
  }
});

test('a clear calls the command and swallows a failure', async () => {
  const restore = installDesktop();
  try {
    const ok = stubInvoker();
    await clearRecoverySnapshot(ok.invoker);
    assert.equal(ok.calls[0].command, 'clear_recovery_snapshot');

    // A cleanup failure must not surface: the next boot compares contents.
    await assert.doesNotReject(clearRecoverySnapshot(stubInvoker([new Error('locked')]).invoker));
  } finally {
    restore();
  }
});

test('outside the desktop shell no command is sent at all', async () => {
  const originalWindow = globalThis.window;
  globalThis.window = {} as unknown as Window & typeof globalThis;
  const { calls, invoker } = stubInvoker();
  try {
    await writeRecoverySnapshot(snapshot(), invoker);
    assert.equal(await readRecoverySnapshot(invoker), null);
    await clearRecoverySnapshot(invoker);
    assert.deepEqual(calls, [], 'the browser guard must run before any invoke');
  } finally {
    globalThis.window = originalWindow;
  }
});
