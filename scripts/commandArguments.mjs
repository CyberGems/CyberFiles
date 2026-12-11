/**
 * Compares the argument names a frontend `invoke` sends with the parameter
 * names the Rust `#[tauri::command]` declares.
 *
 * Names are the half a build cannot check: `invoke('cmd', { targetPath })` fails
 * at runtime if Rust declares `target_path` and Tauri renames it to something
 * else, or if the key was never declared at all. The existing command-name guard
 * covers which commands exist; this one covers what goes into them.
 *
 * Two limits are deliberate:
 *
 * - Only an inline object literal is compared. `invoke('cmd', args)` and a
 *   payload built in another module cannot be read here, so they are skipped and
 *   counted instead of guessed.
 * - Parameters Tauri injects (`app`, `window`, `webview`, `state`) are never
 *   sent by the frontend, so they are removed from the Rust side before the
 *   comparison.
 */

/**
 * Parameters Tauri fills in; the frontend never sends them.
 *
 * `request` and `event` are deliberately absent: they are ordinary struct
 * payloads here (`request: FileMetadataUpdateRequest`), and listing them made
 * the guard skip a parameter the frontend does send.
 */
const INJECTED_PARAMETERS = new Set(['app', 'window', 'webview', 'state']);

/** `target_path` becomes `targetPath`, which is what Tauri puts on the wire. */
export function camelCase(name) {
  return name.replace(/_([a-z0-9])/g, (_, letter) => letter.toUpperCase());
}

/**
 * Splits a parameter list on top-level commas, ignoring commas inside `<>`,
 * `()` and `[]`.
 *
 * `state: State<'_, UpdateDownload>` contains a comma inside the generic, and a
 * naive split turned it into a parameter named `UpdateDownload>`.
 */
export function splitTopLevel(list) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const character of list) {
    if ('<([{'.includes(character)) depth += 1;
    else if ('>)]}'.includes(character)) depth = Math.max(0, depth - 1);
    if (character === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  if (current.trim()) parts.push(current);
  return parts.map(part => part.trim()).filter(Boolean);
}

/**
 * Rust command name → the wire names of its payload parameters.
 *
 * Reads every `#[tauri::command]` function in the given sources. A command with
 * only injected parameters maps to an empty array.
 *
 * A single parameter that is a struct (`request: FileMetadataUpdateRequest`)
 * is the whole payload, and Tauri expects it under its own name. That shape is
 * returned as-is instead of being split into the struct's fields, which the
 * guard does not parse.
 */
export function rustCommandParameters(sources) {
  const commands = new Map();
  for (const source of sources) {
    for (const match of source.matchAll(/#\[tauri::command\][\s\S]{0,400}?fn\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->|{)/g)) {
      const name = match[1];
      const params = splitTopLevel(match[2])
        .map(param => param.split(':').slice(0, 2).map(part => part.trim()))
        .filter(([param]) => param && !INJECTED_PARAMETERS.has(param))
        .map(([param, type]) => ({ name: param.replace(/^mut\s+/, ''), type }));

      // A single struct parameter is one named payload key, not a set of fields.
      const singleStruct = params.length === 1 && /^[A-Z]/.test(params[0].type ?? '');
      commands.set(name, singleStruct ? [camelCase(params[0].name)] : params.map(param => camelCase(param.name)));
    }
  }
  return commands;
}

/**
 * Frontend `invoke` calls with an inline object payload.
 *
 * Returns `{ command, keys, file }`. Calls with a variable payload are not
 * returned; `countVariablePayloads` reports how many were skipped so the guard
 * can print an honest coverage number.
 */
export function inlineInvokePayloads(sources) {
  const calls = [];
  for (const { file, source } of sources) {
    // The command name and the payload may sit on different lines, which is how
    // prettier formats a call with a long generic argument.
    for (const match of source.matchAll(/\binvoke(?:<[^>()]*>)?\(\s*'([a-z0-9_]+)'\s*,\s*\{([\s\S]{0,400}?)\}\s*,?\s*\)/g)) {
      const command = match[1];
      const keys = splitTopLevel(match[2])
        // `{ paths }` is shorthand for `{ paths: paths }`; both name a key.
        // A nested object or a call here would confuse the split, so only
        // entries that look like a key are kept.
        .map(part => part.split(':')[0].trim())
        .filter(key => /^[A-Za-z_$][\w$]*$/.test(key));
      calls.push({ command, keys, file });
    }
  }
  return calls;
}

/**
 * `invoke('cmd', somethingElse)` calls whose payload cannot be read.
 *
 * Counted as "every invoke with a second argument that is not an inline object
 * literal", which is the honest coverage number: the guard prints it rather
 * than implying it checked the whole surface.
 */
export function countVariablePayloads(sources) {
  let count = 0;
  for (const { source } of sources) {
    for (const match of source.matchAll(/\binvoke(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'\s*,\s*([\s\S]?)/g)) {
      if (!match[2] || match[2].trim() === ')') continue;
      if (match[2].trim() === '{') continue;
      count += 1;
    }
  }
  return count;
}

/**
 * Problems found by comparing the two sides.
 *
 * A command the frontend calls but no signature was parsed for is reported: the
 * guard cannot claim to have checked it.
 */
export function checkCommandArguments(sources, rustSources) {
  const problems = [];
  const expected = rustCommandParameters(rustSources);
  const calls = inlineInvokePayloads(sources);

  if (calls.length === 0) {
    problems.push('no inline invoke payloads were found: the scan is broken, not the app');
  }

  for (const { command, keys, file } of calls) {
    if (!expected.has(command)) {
      problems.push(`${file} sends a payload to \`${command}\`, whose Rust signature was not parsed`);
      continue;
    }
    const wants = expected.get(command);
    for (const key of keys) {
      if (!wants.includes(key)) {
        problems.push(`\`${command}\` receives \`${key}\`, which Rust does not declare (wants: ${wants.join(', ') || 'none'})`);
      }
    }
    for (const want of wants) {
      if (!keys.includes(want)) {
        problems.push(`\`${command}\` declares \`${want}\`, which ${file} does not send`);
      }
    }
  }

  return problems;
}
