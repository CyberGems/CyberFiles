import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_OPERATION_HISTORY_ENTRIES,
  OPERATION_BADGES_STORAGE_KEY,
  OPERATION_HISTORY_STORAGE_KEY,
  hasPartialFailures,
  isRetryableHistoryOperation,
  isRetryableTransferOperation,
  transferRetrySources,
  matchesOperationDateFilter,
  pruneTransferOperations,
  readTransferHistory,
  readUnreviewedOperationCounts,
  selectRetryableHistoryOperations,
  serializeTransferCheckpoint,
  serializeTransferHistory,
  writeTransferHistorySnapshot,
  writeUnreviewedOperationCounts,
} from './operationHistory';
import type { TransferOperationView } from '../components/FileOperationModal';

test('retry skips completed transfers and retains the unprocessed tail on cancellation', () => {
  const batch = {
    ...operation(1, 'failed'),
    sourcePaths: ['a', 'b', 'c', 'd'],
    completedPaths: ['out/a', 'out/c'],
    failures: [{ path: 'b', error: 'locked' }, { path: 'outside', error: 'other' }],
  };
  assert.deepEqual(transferRetrySources(batch), ['b']);
  assert.deepEqual(transferRetrySources({ ...batch, kind: 'compress' }), batch.sourcePaths);
  assert.deepEqual(transferRetrySources({
    ...batch, kind: 'move', status: 'cancelled', completedPaths: ['out/a'],
    failures: [{ path: 'b', error: 'TRANSFER_CANCELLED' }],
  }), ['b', 'c', 'd']);
});

test('restart retains interrupted work without replaying it or including transient state', () => {
  const env = installWindow();
  try {
    for (const status of ['running', 'paused', 'cancelling'] as const) {
      const active = { ...operation(3, status), kind: 'move' as const, clipboardSequence: 45 };
      const snapshot = serializeTransferCheckpoint([operation(1), active, operation(4, 'queued')]);
      assert.equal(snapshot, serializeTransferCheckpoint([operation(1), { ...active, bytesCopied: 90 }]));
      writeTransferHistorySnapshot(snapshot);
      const recovered = readTransferHistory();
      assert.equal(recovered.length, 2);
      assert.equal(recovered[1].status, 'failed');
      assert.equal(recovered[1].error, 'TRANSFER_INTERRUPTED');
      assert.equal(recovered[1].clipboardSequence, undefined);
      assert.equal(isRetryableHistoryOperation(recovered[1]), false);
      assert.deepEqual(selectRetryableHistoryOperations(recovered), []);
      writeTransferHistorySnapshot(serializeTransferCheckpoint([operation(1), operation(3)]));
      assert.equal(readTransferHistory()[1].status, 'completed');
    }
  } finally { env.restore(); }
});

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

function operation(index: number, status: TransferOperationView['status'] = 'completed'): TransferOperationView {
  return {
    jobId: `job-${index}`,
    kind: 'copy',
    phase: 'copying',
    currentItem: '',
    bytesCopied: 10,
    totalBytes: 10,
    currentFileBytes: 0,
    currentFileTotal: 0,
    itemsCompleted: 1,
    totalItems: 1,
    sourcePaths: [`C:\\src\\file-${index}.txt`],
    targetPath: 'C:\\dst',
    status,
    startedAt: 1000 + index,
    finishedAt: 2000 + index,
  };
}

test('pruning keeps active operations and the newest terminal entries', () => {
  const operations = [
    ...Array.from({ length: MAX_OPERATION_HISTORY_ENTRIES + 5 }, (_, index) => operation(index)),
    operation(999, 'running'),
  ];
  const pruned = pruneTransferOperations(operations);
  assert.equal(pruned.filter(item => item.status === 'running').length, 1);
  assert.equal(pruned.filter(item => item.status === 'completed').length, MAX_OPERATION_HISTORY_ENTRIES);
  assert.equal(pruned[0].jobId, 'job-5');
  assert.equal(pruned[pruned.length - 1].jobId, 'job-999');
});

test('serializing history drops active operations and bounds the array', () => {
  const operations = [
    ...Array.from({ length: MAX_OPERATION_HISTORY_ENTRIES + 3 }, (_, index) => operation(index)),
    operation(500, 'paused'),
  ];
  const saved = JSON.parse(serializeTransferHistory(operations)) as TransferOperationView[];
  assert.equal(saved.length, MAX_OPERATION_HISTORY_ENTRIES);
  assert.equal(saved[0].jobId, 'job-3');
  assert.ok(saved.every(item => item.status === 'completed'));
});

test('history round-trips through storage and rejects malformed entries', () => {
  const env = installWindow();
  try {
    const snapshot = serializeTransferHistory([
      operation(1),
      operation(2, 'failed'),
      {
        ...operation(3, 'cancelled'),
        error: 'Cannot read C:\\x: denied',
        failures: [{ path: 'C:\\x', error: 'denied' }],
        completedPaths: ['C:\\dst\\file-3.txt'],
      },
    ]);
    writeTransferHistorySnapshot(snapshot);
    const restored = readTransferHistory();
    assert.equal(restored.length, 3);
    assert.equal(restored[1].status, 'failed');
    assert.equal(restored[2].error, 'Cannot read C:\\x: denied');
    assert.deepEqual(restored[2].failures, [{ path: 'C:\\x', error: 'denied' }]);

    env.values.set(OPERATION_HISTORY_STORAGE_KEY, JSON.stringify([
      operation(4),
      { jobId: 'bad-status', kind: 'copy', status: 'running', sourcePaths: [], targetPath: '' },
      { jobId: 'bad-kind', kind: 'teleport', status: 'completed', sourcePaths: [], targetPath: '' },
      { nope: true },
      'not an object',
    ]));
    assert.deepEqual(readTransferHistory().map(item => item.jobId), ['job-4']);
  } finally {
    env.restore();
  }
});

test('a corrupted or blocked store reads as empty history', () => {
  const env = installWindow({ [OPERATION_HISTORY_STORAGE_KEY]: '{not json' });
  try {
    assert.deepEqual(readTransferHistory(), []);
  } finally {
    env.restore();
  }
});

test('unreviewed counts persist and ignore invalid values', () => {
  const env = installWindow();
  try {
    assert.deepEqual(readUnreviewedOperationCounts(), { completed: 0, failed: 0 });
    writeUnreviewedOperationCounts({ completed: 4, failed: 2 });
    assert.deepEqual(readUnreviewedOperationCounts(), { completed: 4, failed: 2 });

    env.values.set(OPERATION_BADGES_STORAGE_KEY, JSON.stringify({ completed: -3, failed: '2' }));
    assert.deepEqual(readUnreviewedOperationCounts(), { completed: 0, failed: 0 });
  } finally {
    env.restore();
  }
});

test('retry metadata survives a history round-trip and malformed retry data is dropped', () => {
  const env = installWindow();
  try {
    const withRetry: TransferOperationView = {
      ...operation(10, 'failed'),
      kind: 'rename',
      retry: { type: 'rename', targets: [{ path: 'C:\\src\\old.txt', name: 'new.txt' }] },
    };
    const metadataRetry: TransferOperationView = {
      ...operation(11, 'failed'),
      kind: 'attributes',
      retry: {
        type: 'attributes',
        update: {
          paths: ['C:\\src\\a.txt'],
          subfolderDepth: null,
          includeFiles: true,
          includeFolders: false,
          createdMs: null,
          modifiedMs: 1000,
          accessedMs: null,
          copyTime: { from: 'modified', toCreated: true, toModified: false, toAccessed: false },
          timeOffset: { amount: 2, unit: 'hours', applyCreated: false, applyModified: true, applyAccessed: false },
          readOnly: 'on',
          hidden: 'unchanged',
          system: 'toggle',
        },
      },
    };
    const malformed: TransferOperationView = {
      ...operation(12, 'failed'),
      kind: 'create',
      retry: { type: 'create', request: { kind: 'folder', name: '', parentPath: 'C:\\src', pane: 'left' } },
    };
    writeTransferHistorySnapshot(serializeTransferHistory([withRetry, metadataRetry, malformed]));
    const restored = readTransferHistory();
    assert.deepEqual(restored[0].retry, withRetry.retry);
    assert.deepEqual(restored[1].retry, metadataRetry.retry);
    assert.equal(restored[2].retry, undefined);
  } finally {
    env.restore();
  }
});

test('retry is offered only for kinds the queue or delete flow can replay, or when retry metadata exists', () => {
  const retryable = (kind: TransferOperationView['kind'], sourcePaths = ['C:\\a'], retry?: TransferOperationView['retry']) =>
    isRetryableTransferOperation({ kind, sourcePaths, retry });
  assert.equal(retryable('copy'), true);
  assert.equal(retryable('move'), true);
  assert.equal(retryable('extract'), true);
  assert.equal(retryable('compress'), true);
  assert.equal(retryable('delete'), true);
  assert.equal(retryable('recycle'), true);
  assert.equal(retryable('delete', ['::cyberfiles-recycle-bin::']), false);
  assert.equal(retryable('rename'), false);
  assert.equal(retryable('restore'), false);
  assert.equal(retryable('create'), false);
  assert.equal(retryable('attributes'), false);
  assert.equal(retryable('rename', ['C:\\a'], { type: 'rename', targets: [{ path: 'C:\\a', name: 'b' }] }), true);
  assert.equal(retryable('restore', ['C:\\a'], { type: 'restore', items: [{ recycleId: 'r1', originalPath: 'C:\\a', name: 'a' }] }), true);
  assert.equal(retryable('create', ['C:\\a'], { type: 'create', request: { kind: 'folder', name: 'a', parentPath: 'C:\\', pane: 'left' } }), true);
  assert.equal(retryable('attributes', ['C:\\a'], { type: 'attributes', restoreEntries: [{ path: 'C:\\a', createdMs: null, modifiedMs: null, accessedMs: null, rawAttributes: 0 }] }), true);
  assert.equal(retryable('rename', ['C:\\a'], { type: 'attributes' }), false);
});

test('history retry requires a failure, cancellation, or partial failure', () => {
  const history = (status: TransferOperationView['status'], failures?: TransferOperationView['failures'], retry?: TransferOperationView['retry']) =>
    isRetryableHistoryOperation({ kind: 'rename', sourcePaths: ['C:\\a'], retry: retry ?? { type: 'rename', targets: [{ path: 'C:\\a', name: 'b' }] }, status, failures });
  assert.equal(history('failed'), true);
  assert.equal(history('cancelled'), true);
  assert.equal(history('completed', [{ path: 'C:\\a', error: 'denied' }]), true);
  assert.equal(history('completed'), false);
  assert.equal(history('completed', [{ path: 'C:\\a', error: 'denied' }], { type: 'attributes' }), false);
});

test('retry all selects retryable history entries oldest first', () => {
  const oldest = { ...operation(1, 'failed'), startedAt: 100 };
  const middle = { ...operation(2, 'completed'), startedAt: 200, failures: [{ path: 'C:\\x', error: 'denied' }] };
  const newest = { ...operation(3, 'cancelled'), startedAt: 300 };
  const selected = selectRetryableHistoryOperations([newest, operation(4), middle, oldest]);
  assert.deepEqual(selected.map(item => item.jobId), ['job-1', 'job-2', 'job-3']);
});

test('partial and date filters classify history entries', () => {
  assert.equal(hasPartialFailures({ status: 'completed', failures: [{ path: 'C:\\x', error: 'denied' }] }), true);
  assert.equal(hasPartialFailures({ status: 'completed' }), false);
  assert.equal(hasPartialFailures({ status: 'failed', failures: [{ path: 'C:\\x', error: 'denied' }] }), false);
  const now = 1_000_000_000;
  const entry = { startedAt: now - 10_000, finishedAt: now - 5_000 };
  assert.equal(matchesOperationDateFilter(entry, 'all', now), true);
  assert.equal(matchesOperationDateFilter(entry, 'hour', now), true);
  assert.equal(matchesOperationDateFilter({ startedAt: now - 2 * 60 * 60 * 1000, finishedAt: now - 2 * 60 * 60 * 1000 }, 'hour', now), false);
  assert.equal(matchesOperationDateFilter({ startedAt: now - 2 * 60 * 60 * 1000, finishedAt: now - 2 * 60 * 60 * 1000 }, 'day', now), true);
  assert.equal(matchesOperationDateFilter({ startedAt: now - 8 * 24 * 60 * 60 * 1000, finishedAt: null }, 'week', now), false);
  assert.equal(matchesOperationDateFilter({ startedAt: now - 8 * 24 * 60 * 60 * 1000, finishedAt: null }, 'month', now), true);
  assert.equal(matchesOperationDateFilter({ startedAt: null, finishedAt: null }, 'day', now), false);
});
