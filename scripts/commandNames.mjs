/**
 * Guards every command name that crosses the Tauri boundary.
 *
 * `invoke('some_command')` fails at runtime with "command not found" when the
 * name is not in the Rust `generate_handler!` block. Nothing at build time
 * catches it: the string is a string. The window state and recovery guards
 * each covered their own corner; this one covers the app.
 *
 * Two forms count as a registration, because the handler block contains both:
 * a bare name (`hide_main_window`) and a module path
 * (`update_download::download_update_package`). Missing the second form would
 * report four false positives.
 */

/**
 * Command names registered by the Rust handler, in the order they appear and
 * without duplicates. Strips a module path so a caller compares against the
 * command name it invokes.
 *
 * Returns `null` when the block is gone, which callers must treat as a failure
 * rather than "nothing registered".
 */
export function registeredCommands(rustSource) {
  const block = rustSource.match(/invoke_handler\(tauri::generate_handler!\[([\s\S]*?)\]\)/)?.[1];
  if (!block) return null;
  const names = [];
  for (const match of block.matchAll(/^\s*(?:[a-z_][a-z0-9_]*::)?([a-z_][a-z0-9_]*),?\s*$/gm)) {
    const name = match[1];
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Command names a frontend source invokes.
 *
 * Handles the shapes the app uses:
 * - `invoke('name')` and `invoke<T>('name')`
 * - `runner('name', ...)`, the injectable form recovery added
 * - `invoke(cond ? 'a' : 'b')`, where both branches are command names
 * - `invoke(variable, args)` where the variable is a command chosen in another
 *   module (`transferInvocation` picks between copy and move). Those are named
 *   by `COMMAND_NAME_LITERALS` so the scan stays honest about the ones it
 *   cannot read from the call site.
 *
 * Anything else (a name built at runtime from user input) cannot be checked,
 * and `DYNAMIC_INVOKE_ALLOWLIST` exists so such a case is a conscious entry
 * instead of a silent hole.
 */
export function invokedCommands(source) {
  const names = [];

  // `invoke('x')`, `invoke<T>('x')`, `runner('x')`.
  for (const match of source.matchAll(/\b(?:invoke|runner)(?:<[^>()]*>)?\(\s*'([a-z0-9_]+)'/g)) {
    if (!names.includes(match[1])) names.push(match[1]);
  }

  // A conditional call: `invoke(cond ? 'a' : 'b')`. Only the literals that look
  // like command names count: the ternary also compares against values such as
  // `choice === 'hide'`, and those are not commands. A command name always has
  // an underscore and the compared value here does not.
  for (const match of source.matchAll(/\binvoke\(([^()]*)\)/g)) {
    const argument = match[1];
    if (!argument.includes('?')) continue;
    for (const literal of argument.matchAll(/'([a-z0-9_]+)'/g)) {
      if (!literal[1].includes('_')) continue;
      if (!names.includes(literal[1])) names.push(literal[1]);
    }
  }

  for (const name of COMMAND_NAME_LITERALS) {
    if (source.includes(name) && !names.includes(name)) names.push(name);
  }

  return names;
}

/**
 * Command names that exist only as string literals in a module that builds a
 * call elsewhere.
 *
 * `transferInvocation` returns `{ command: moveItems ? 'start_move_operation' :
 * 'start_copy_operation' }`, and `nativeFileSystem.ts` passes that value to
 * `invoke`. The call site therefore holds a variable, not a name, so a scan of
 * the call site alone would report both commands as unused and would not catch
 * a rename in either place.
 */
export const COMMAND_NAME_LITERALS = ['start_move_operation', 'start_copy_operation'];

/**
 * Command names that are intentionally not checked because the frontend builds
 * them at runtime. Empty today: the one conditional call is covered by the
 * branch scan above. Add an entry only with the reason next to it.
 */
export const DYNAMIC_INVOKE_ALLOWLIST = [];

/**
 * Compares what a set of frontend files invokes with what Rust registers.
 *
 * `sources` is an array of `{ file, source }`. Every name invoked must be
 * registered; a name that is neither invoked nor allowlisted is reported.
 */
export function checkCommandNames(sources, rustSource) {
  const problems = [];
  const registered = registeredCommands(rustSource);
  if (registered === null) {
    return ['src-tauri/src/main.rs no longer has a generate_handler! block'];
  }

  const invoked = new Map();
  for (const { file, source } of sources) {
    for (const name of invokedCommands(source)) {
      if (!invoked.has(name)) invoked.set(name, []);
      invoked.get(name).push(file);
    }
  }

  for (const [name, files] of invoked) {
    if (!registered.includes(name)) {
      problems.push(`${files[0]} invokes \`${name}\` but Rust does not register it`);
    }
  }

  for (const name of DYNAMIC_INVOKE_ALLOWLIST) {
    if (!invoked.has(name) && !registered.includes(name)) {
      problems.push(`DYNAMIC_INVOKE_ALLOWLIST lists \`${name}\`, which is neither invoked nor registered`);
    }
  }

  if (invoked.size === 0) {
    problems.push('no invoke calls were found: the scan is broken, not the app');
  }

  return problems;
}

/**
 * Command names the frontend invokes that no file in the set invokes.
 *
 * Not an error: some commands are called from Rust itself or are part of the
 * public surface on purpose. Returned so the guard can print the count and a
 * reviewer can spot one that lost its caller by accident.
 */
export function uninvokedCommands(registered, sources) {
  const invoked = new Set();
  for (const { source } of sources) {
    for (const name of invokedCommands(source)) invoked.add(name);
  }
  return registered.filter(name => !invoked.has(name));
}

/** Every command name invoked across a set of sources, deduplicated. */
export function allInvokedCommands(sources) {
  const invoked = new Set();
  for (const { source } of sources) {
    for (const name of invokedCommands(source)) invoked.add(name);
  }
  return invoked;
}
