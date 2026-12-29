import assert from 'node:assert/strict';
import test from 'node:test';
import { translations } from '../locales/translations';
import {
  TRANSFER_CANCELLED_ERROR,
  TRANSFER_JOB_NOT_FOUND_ERROR,
  isTransferCancelledError,
  localizeOperationError,
} from './operationErrors';

test('cancellation is detected by its code, not by an English substring', () => {
  assert.equal(isTransferCancelledError(TRANSFER_CANCELLED_ERROR), true);
  assert.equal(isTransferCancelledError(`Cannot extract a.txt: ${TRANSFER_CANCELLED_ERROR}`), true);
  assert.equal(isTransferCancelledError('File transfer cancelled.'), true);
  assert.equal(isTransferCancelledError('The operation was cancelled by policy.'), false);
  assert.equal(isTransferCancelledError(undefined), false);
});

test('the cancellation code and the legacy message translate in every shipped language', () => {
  for (const code of ['en', 'es', 'de', 'fr', 'it', 'pt'] as const) {
    assert.equal(
      localizeOperationError(TRANSFER_CANCELLED_ERROR, code),
      translations[code].operations.transfer_cancelled,
    );
    assert.equal(
      localizeOperationError('File transfer cancelled.', code),
      translations[code].operations.transfer_cancelled,
    );
  }
});

test('interruption and changed transfer endpoints are localized, including cleanup details', () => {
  for (const [code, catalog] of Object.entries(translations)) {
    assert.equal(localizeOperationError('TRANSFER_INTERRUPTED', code), catalog.operations.transfer_interrupted);
    assert.equal(localizeOperationError('TRANSFER_SOURCE_CHANGED', code), catalog.operations.transfer_source_changed);
    const cleanup = localizeOperationError('The item was copied, but its original could not be removed (TRANSFER_DESTINATION_CHANGED).', code);
    assert.ok(cleanup?.includes(catalog.operations.transfer_destination_changed));
  }
});

test('archive failure codes reuse the localized archive messages', () => {
  assert.equal(localizeOperationError('ARCHIVE_UNSAFE_ENTRY', 'es'), translations.es.core.archiveUnsafeExtraction);
  assert.equal(localizeOperationError('ARCHIVE_SIZE_LIMIT', 'de'), translations.de.core.archiveSizeLimit);
  assert.equal(localizeOperationError('UNDO_DESTINATION_CONFLICT', 'fr'), translations.fr.toolbar.undoMoveConflict);
  assert.equal(localizeOperationError('ARCHIVE_INVALID_PASSWORD', 'pt'), translations.pt.core.archivePasswordIncorrect);
});

test('backend sentences with paths and reasons keep their placeholders in the active language', () => {
  assert.equal(
    localizeOperationError('Cannot inspect C:\\data\\a.txt: Access is denied.', 'es'),
    'No se pudo inspeccionar C:\\data\\a.txt: Access is denied.',
  );
  assert.equal(
    localizeOperationError('Cannot read C:\\data\\dir: The device is not ready.', 'de'),
    'C:\\data\\dir konnte nicht gelesen werden: The device is not ready.',
  );
  assert.equal(
    localizeOperationError('Could not prepare temporary transfer folder: disk full', 'fr'),
    'Impossible de préparer le dossier temporaire de transfert : disk full',
  );
  assert.equal(
    localizeOperationError('Could not prepare temporary transfer folder: disk full', 'it'),
    'Impossibile preparare la cartella temporanea di trasferimento: disk full',
  );
});

test('cleanup suffixes keep the cancellation meaning', () => {
  const localized = localizeOperationError(
    `${TRANSFER_CANCELLED_ERROR} Partial ZIP cleanup failed: access denied`,
    'fr',
  );
  assert.equal(
    localized,
    `${translations.fr.operations.transfer_cancelled} ${translations.fr.operations.error_zip_cleanup.replace('{reason}', 'access denied')}`,
  );
});

test('pause and cancel command failures translate and unknown OS errors pass through', () => {
  assert.equal(
    localizeOperationError(TRANSFER_JOB_NOT_FOUND_ERROR, 'es'),
    translations.es.operations.error_job_not_found,
  );
  assert.equal(
    localizeOperationError('Windows could not create the shortcut: denied', 'pt'),
    'O Windows não pôde criar o atalho: denied',
  );
  assert.equal(localizeOperationError('(os error 5)', 'es'), '(os error 5)');
  assert.equal(localizeOperationError(undefined, 'es'), undefined);
});
