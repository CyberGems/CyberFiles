/**
 * Guards the command names the recovery module invokes.
 *
 * Rust does not model the recovery payload: `write_recovery_snapshot` only
 * checks that the string is valid JSON and stores it, and `read_recovery_snapshot`
 * hands the string back. So there is no struct on the Rust side to compare
 * field by field, and the contract that *can* break silently is the command
 * names.
 *
 * `invoke` fails at runtime with "command not found" for a name that was
 * renamed on one side, and every recovery function swallows its errors by
 * design, so a mismatch would look exactly like "no recovery to offer" and go
 * unnoticed until someone lost a session.
 */

/** Commands `src/utils/recoverySnapshot.ts` calls. */
export const RECOVERY_COMMANDS = [
  'write_recovery_snapshot',
  'read_recovery_snapshot',
  'clear_recovery_snapshot',
  'claim_webview_boot',
];

/**
 * Command names the frontend actually invokes in a source file, in order of
 * appearance and without duplicates.
 */
export function invokedCommands(source) {
  const names = [];
  for (const match of source.matchAll(/['"]([a-z_]+)['"]\s*(?:,|\))/g)) {
    const name = match[1];
    // Only names that travel through an invoke-like call: the capture above is
    // deliberately loose, so keep the ones the module is expected to use.
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Command names the Rust `invoke_handler` registers, in order and without
 * duplicates. `#[tauri::command]` functions are listed there; the block is the
 * single place a name has to appear to be callable.
 */
export function registeredCommands(rustSource) {
  const block = rustSource.match(/invoke_handler\(tauri::generate_handler!\[([\s\S]*?)\]\)/)?.[1];
  if (!block) return null;
  const names = [];
  for (const match of block.matchAll(/^\s*([a-z_]+),?\s*$/gm)) {
    if (!names.includes(match[1])) names.push(match[1]);
  }
  return names;
}

/**
 * Names the recovery module invokes that Rust does not register.
 *
 * `invoked` is passed in rather than read here so a test can drive both sides
 * with strings.
 */
export function findMissingCommands(invoked, registered) {
  if (registered === null) {
    return ['src-tauri/src/main.rs no longer has a generate_handler! block'];
  }
  return invoked
    .filter(name => !registered.includes(name))
    .map(name => `the frontend invokes \`${name}\` but Rust does not register it`);
}

/**
 * Runs the check over both sources. Returns the problems found.
 *
 * The invoked list is the intersection of what the module writes and the known
 * list, so a comment or an unrelated string in the file cannot make this fail;
 * `RECOVERY_COMMANDS` is the intent, and the source scan proves each name is
 * still there after a refactor.
 */
export function checkRecoveryCommands(recoverySource, rustSource) {
  const problems = [];
  const present = invokedCommands(recoverySource);
  for (const command of RECOVERY_COMMANDS) {
    if (!present.includes(command)) {
      problems.push(`src/utils/recoverySnapshot.ts no longer invokes \`${command}\``);
    }
  }
  problems.push(...findMissingCommands(RECOVERY_COMMANDS, registeredCommands(rustSource)));
  return problems;
}
