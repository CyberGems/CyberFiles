import { translations } from '../locales/translations';
import type { Language } from '../locales/translations';

/* Backend transfer commands stop a job by returning this code, so cancellation
   detection never depends on an English sentence. The legacy sentence is still
   recognized so history saved before the code existed reads the same. */
export const TRANSFER_CANCELLED_ERROR = 'TRANSFER_CANCELLED';
export const TRANSFER_JOB_NOT_FOUND_ERROR = 'TRANSFER_JOB_NOT_FOUND';

export function isTransferCancelledError(error: string | null | undefined): boolean {
  if (!error) return false;
  return error === 'File transfer cancelled.' || error.includes(TRANSFER_CANCELLED_ERROR);
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/**
 * Translates the backend messages the operations center can show (history,
 * error details and per-item failures) into the active catalog. Strings that
 * are already localized (frontend catch messages) or come from the OS pass
 * through unchanged.
 */
export function localizeOperationError(error: string | undefined, language: string): string | undefined {
  if (!error) return error;
  const t = translations[language as Language] ?? translations.en;
  const detail = (value: string) => localizeOperationError(value, language) ?? value;

  const cleanupMatch = /^([\s\S]+) Partial (ZIP|extraction) cleanup failed: ([\s\S]+)$/.exec(error);
  if (cleanupMatch) {
    const base = localizeOperationError(cleanupMatch[1], language) ?? cleanupMatch[1];
    const suffix = cleanupMatch[2] === 'ZIP'
      ? fill(t.operations.error_zip_cleanup, { reason: cleanupMatch[3] })
      : fill(t.operations.error_extraction_cleanup, { reason: cleanupMatch[3] });
    return `${base} ${suffix}`;
  }

  const code = error.trim();
  switch (code) {
    case 'ARCHIVE_UNSAFE_ENTRY': return t.core.archiveUnsafeExtraction;
    case 'ARCHIVE_ADDITIONAL_VOLUMES': return t.core.archiveRequiresVolumes;
    case 'ARCHIVE_SIZE_LIMIT': return t.core.archiveSizeLimit;
    case 'ARCHIVE_SUSPICIOUS_COMPRESSION': return t.core.archiveSuspiciousCompression;
    case 'ARCHIVE_TOO_MANY_ENTRIES': return t.core.archiveTooManyEntries;
    case 'ARCHIVE_OUTPUT_NAME': return t.operations.error_archive_output_name;
    case 'ARCHIVE_SOURCE_SYMLINK': return t.core.archiveSourceSymlink;
    case 'ARCHIVE_UNSUPPORTED_SOURCE': return t.core.archiveUnsupportedSource;
    case 'ARCHIVE_SOURCE_CHANGED': return t.core.archiveSourceChanged;
    case 'ARCHIVE_OUTPUT_INSIDE_SOURCE': return t.core.archiveOutputInsideSource;
    case 'ARCHIVE_INVALID_SOURCE': return t.core.archiveInvalidSource;
    case 'ARCHIVE_NO_SOURCES': return t.core.archiveNoSources;
    case 'ARCHIVE_SOURCE_TOO_MANY_ENTRIES': return t.core.archiveZipTooManyEntries;
    case 'ARCHIVE_PASSWORD_REQUIRED': return t.operations.this_archive_is_password_protected;
    case 'ARCHIVE_INVALID_PASSWORD': return t.core.archivePasswordIncorrect;
    case 'TRANSFER_INTERRUPTED': return t.operations.transfer_interrupted;
    case 'TRANSFER_CONFLICT_CHANGED': return t.decisions.changed;
    case 'TRANSFER_SOURCE_CHANGED': return t.operations.transfer_source_changed;
    case 'TRANSFER_DESTINATION_CHANGED': return t.operations.transfer_destination_changed;
    case 'UNDO_DESTINATION_CONFLICT': return t.toolbar.undoMoveConflict;
  }

  const fixedMessages: Record<string, string> = {
    [TRANSFER_CANCELLED_ERROR]: t.operations.transfer_cancelled,
    'File transfer cancelled.': t.operations.transfer_cancelled,
    [TRANSFER_JOB_NOT_FOUND_ERROR]: t.operations.error_job_not_found,
    'File transfer registry is unavailable.': t.operations.error_transfer_unavailable,
    'File transfer state is unavailable.': t.operations.error_transfer_unavailable,
    'File transfer queue is unavailable.': t.operations.error_transfer_unavailable,
    'File operation queue is unavailable.': t.operations.error_transfer_unavailable,
    'A file transfer with this identifier already exists.': t.operations.error_duplicate_operation,
    'A file operation with this identifier already exists.': t.operations.error_duplicate_operation,
    'A folder cannot be transferred inside itself.': t.operations.error_folder_inside_itself,
    'A filesystem root cannot be transferred as an item.': t.operations.error_filesystem_root,
    'Portable device and storage roots cannot be transferred directly.': t.operations.error_portable_roots,
    'Open a storage volume inside the device before transferring items.': t.operations.error_open_storage_volume,
    'Could not initialize Windows COM for portable devices.': t.operations.error_portable_com,
    'Invalid portable device parent path.': t.operations.error_portable_invalid_path,
    'Invalid portable device path.': t.operations.error_portable_invalid_path,
    'Invalid portable destination path.': t.operations.error_portable_invalid_path,
    'Portable device did not return a data stream.': t.operations.error_portable_stream,
    'Portable device did not provide a readable stream.': t.operations.error_portable_stream,
    'The portable item exceeds the allowed size limit.': t.operations.error_portable_size_limit,
    'Portable device and storage roots cannot be renamed.': t.operations.error_portable_roots_rename,
    'Portable device and storage roots cannot be deleted.': t.operations.error_portable_roots_delete,
    'Symbolic links cannot be transferred to portable devices.': t.operations.error_portable_symlink,
    'Could not create a unique ZIP archive name.': t.operations.error_unique_zip_name,
    'Could not find an unused extraction folder name.': t.operations.error_unique_extraction_folder,
    'Only ZIP and RAR archives are supported.': t.operations.error_unsupported_archive,
    'Archive entry has no parent folder.': t.operations.error_archive_entry_parent,
    'Only regular archive files can be opened.': t.operations.error_regular_archive_only,
    'The destination must be an absolute folder path.': t.operations.error_destination_absolute,
    'The destination is not a regular folder.': t.operations.error_destination_not_folder,
    'The source must be an absolute filesystem path.': t.operations.error_source_absolute,
    'Symbolic links are not followed by file operations.': t.operations.error_symlink_not_followed,
    'The selected item has no parent folder.': t.operations.error_no_parent_folder,
    'Could not find an unused item name.': t.operations.error_unique_item_name,
    'The name is not valid for a Windows file or folder.': t.core.invalidName,
    'An item with that name already exists.': t.core.conflict,
    'Windows shortcuts cannot be created on portable devices.': t.operations.error_shortcut_portable,
    'Windows shortcuts are available only in CyberFiles for Windows.': t.operations.error_shortcut_unavailable,
    'File metadata editing is available only in the Windows desktop app.': t.operations.error_metadata_windows_only,
    'The Windows Recycle Bin is available only in the Windows desktop app.': t.operations.error_recycle_windows_only,
    'Only fully qualified paths can be sent to the Recycle Bin.': t.operations.error_recycle_absolute,
    'Network shares cannot be safely sent to the Windows Recycle Bin.': t.operations.error_recycle_network,
    'A filesystem root cannot be sent to the Recycle Bin.': t.operations.error_recycle_root,
    'Symbolic links are not supported for Recycle Bin operations.': t.operations.error_recycle_symlink,
    'Only local drive-letter paths can be safely sent to the Recycle Bin.': t.operations.error_recycle_local_only,
    'This drive type cannot be safely sent to the Windows Recycle Bin.': t.operations.error_recycle_drive_type,
    'Windows aborted the Recycle Bin operation.': t.operations.error_recycle_aborted,
    'Windows reported success but the selected item still exists.': t.operations.error_recycle_item_still_exists,
    'The selected Recycle Bin item identifier is invalid.': t.operations.error_recycle_invalid_id,
    'The Recycle Bin item is no longer available.': t.operations.error_recycle_item_unavailable,
    'The original location already contains an item with that name.': t.operations.error_recycle_original_exists,
    'The original folder is no longer available.': t.operations.error_recycle_original_missing,
    'Windows reported success, but the item was not restored.': t.operations.error_recycle_restore_unconfirmed,
    'Only fully qualified paths can be permanently deleted.': t.operations.error_delete_absolute,
    'Network shares cannot be permanently deleted through this operation.': t.operations.error_delete_network,
    'The path traverses above a filesystem root.': t.operations.error_path_above_root,
    'A filesystem root cannot be permanently deleted.': t.operations.error_delete_root,
    'Symbolic links cannot be permanently deleted through this operation.': t.operations.error_delete_symlink,
    'The selected item still exists after deletion.': t.operations.error_delete_item_still_exists,
    'Permanent deletion is available only in the Windows desktop app.': t.operations.error_delete_windows_only,
  };
  const fixedMessage = fixedMessages[error];
  if (fixedMessage) return fixedMessage;

  let match = /^Cannot open ZIP entry (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_zip_entry_open, { name: match[1], reason: match[2] });
  match = /^Cannot open (ZIP|RAR) archive: ([\s\S]+)$/.exec(error);
  if (match) {
    return fill(
      match[1] === 'ZIP' ? t.operations.error_zip_archive_open : t.operations.error_rar_archive_open,
      { reason: match[2] },
    );
  }
  match = /^Cannot read (ZIP|RAR) archive: ([\s\S]+)$/.exec(error);
  if (match) {
    return fill(
      match[1] === 'ZIP' ? t.operations.error_zip_archive_read : t.operations.error_rar_archive_read,
      { reason: match[2] },
    );
  }
  match = /^Cannot inspect archive: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_inspect_archive, { reason: match[1] });
  match = /^Cannot resolve archive: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_resolve_archive, { reason: match[1] });
  match = /^Cannot open archive: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_open_archive, { reason: match[1] });
  match = /^Cannot create ZIP archive: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_create_zip, { reason: match[1] });
  match = /^Cannot create extraction folder: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_create_extraction_folder, { reason: match[1] });
  match = /^Cannot add folder to ZIP: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_zip_add_folder, { reason: match[1] });
  match = /^Cannot add file to ZIP: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_zip_add_file, { reason: match[1] });
  match = /^Cannot flush ZIP archive: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_zip_archive_flush, { reason: match[1] });
  match = /^Cannot read attributes: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_read_attributes, { reason: match[1] });
  match = /^Cannot read file times: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_read_times, { reason: match[1] });
  match = /^Cannot clear Read-Only attribute: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_clear_readonly, { reason: match[1] });
  match = /^Cannot open handle(?: for time update)?: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_open_handle, { reason: match[1] });
  match = /^Cannot update file timestamps: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_update_times, { reason: match[1] });
  match = /^Cannot update file attributes: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_metadata_update_attributes, { reason: match[1] });
  match = /^Cannot extract (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_extract, { member: match[1], reason: detail(match[2]) });
  match = /^Cannot compress (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_compress, { path: match[1], reason: match[2] });
  match = /^Cannot inspect (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_inspect, { path: match[1], reason: match[2] });
  match = /^Cannot read (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_read, { path: match[1], reason: match[2] });
  match = /^Cannot open (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_open, { path: match[1], reason: match[2] });
  match = /^Cannot create (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_create, { path: match[1], reason: match[2] });
  match = /^Cannot flush (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_flush, { name: match[1], reason: match[2] });
  match = /^Move failed \(([\s\S]+)\); copy fallback failed \(([\s\S]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_move_failed, { rename: detail(match[1]), copy: detail(match[2]) });
  match = /^The item was copied, but its original could not be removed \(([\s\S]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_copy_cleanup, { reason: detail(match[1]) });
  match = /^Could not prepare temporary transfer folder: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_prepare_temp_folder, { reason: match[1] });
  match = /^Windows could not create the shortcut: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_shortcut_create, { reason: match[1] });
  match = /^Windows could not set the shortcut target: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_shortcut_target, { reason: match[1] });
  match = /^Windows could not save the shortcut: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_shortcut_save, { reason: match[1] });
  match = /^Could not initialize the Windows Shell apartment \(HRESULT (0x[0-9A-Fa-f]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_shell_apartment, { code: match[1] });
  match = /^Windows could not move the item to the Recycle Bin: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_recycle_move_failed, { reason: match[1] });
  match = /^Windows could not restore the item: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_recycle_restore_failed, { reason: match[1] });
  match = /^Windows could not empty the Recycle Bin \(HRESULT (0x[0-9A-Fa-f]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_empty_recycle_failed, { code: match[1] });
  match = /^Could not access portable device content: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_access, { reason: match[1] });
  match = /^Could not read portable device properties: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_properties, { reason: match[1] });
  match = /^Could not inspect portable item (.+?)\.$/.exec(error);
  if (match) return fill(t.operations.error_portable_inspect, { name: match[1] });
  match = /^Could not read from portable device stream: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_stream_read, { reason: match[1] });
  match = /^Could not write downloaded file: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_download_write, { reason: match[1] });
  match = /^Device rejected rename \(([\s\S]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_portable_rename_rejected, { code: match[1] });
  match = /^Device rejected deletion \(([\s\S]+)\)\.$/.exec(error);
  if (match) return fill(t.operations.error_portable_delete_rejected, { code: match[1] });
  match = /^Could not write file data to portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_write_data, { code: match[1] });
  match = /^Could not create folder on portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_create_folder, { reason: match[1] });
  match = /^Could not create file on portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_create_file, { reason: match[1] });
  match = /^Could not rename item on portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_rename_failed, { reason: match[1] });
  match = /^Could not delete item on portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_delete_failed, { reason: match[1] });
  match = /^Could not open portable device transfer channel: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_transfer_channel, { reason: match[1] });
  match = /^Could not open stream on portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_open_stream, { reason: match[1] });
  match = /^Could not commit file to portable device: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_commit_file, { reason: match[1] });
  match = /^Could not read source file: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_read_source, { reason: match[1] });
  match = /^Unsupported item type: ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_portable_unsupported_item, { path: match[1] });
  match = /^Could not create (.+?): ([\s\S]+)$/.exec(error);
  if (match) return fill(t.operations.error_cannot_create, { path: match[1], reason: match[2] });

  return error;
}
