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
      // Keep the key and the expression that produces its value, so the caller
      // can check the shape of a literal without a second pass over the source.
      const entries = splitTopLevel(match[2])
        // `{ paths }` is shorthand for `{ paths: paths }`; both name a key, and
        // the value is the identifier itself.
        .map(part => {
          const colon = part.indexOf(':');
          if (colon < 0) return { key: part.trim(), value: part.trim() };
          return { key: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() };
        })
        // A nested object or a call here would confuse the split, so only
        // entries that look like a key are kept.
        .filter(entry => /^[A-Za-z_$][\w$]*$/.test(entry.key));
      calls.push({ command, keys: entries.map(entry => entry.key), entries, file });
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
 * The Rust type of each parameter, keyed by command and wire name.
 *
 * `String` and `Vec<String>` accept the same JSON key but not the same value: a
 * scalar where a list is expected deserializes to an error. Names alone cannot
 * tell them apart, so the type is kept for the shape check.
 */
export function rustCommandParameterTypes(sources) {
  const commands = new Map();
  for (const source of sources) {
    for (const match of source.matchAll(/#\[tauri::command\][\s\S]{0,400}?fn\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->|{)/g)) {
      const name = match[1];
      const params = new Map();
      for (const part of splitTopLevel(match[2])) {
        const colon = part.indexOf(':');
        if (colon < 0) continue;
        const param = part.slice(0, colon).trim().replace(/^mut\s+/, '');
        if (INJECTED_PARAMETERS.has(param)) continue;
        params.set(camelCase(param), part.slice(colon + 1).trim());
      }
      commands.set(name, params);
    }
  }
  return commands;
}

/**
 * The shape a frontend expression produces, or `null` when it cannot be told
 * from the source.
 *
 * Only expressions whose shape is unambiguous are classified. `paths` could be
 * a list or anything else, so it returns `null` and the caller skips it instead
 * of guessing.
 */
export function valueShape(expression) {
  const value = expression.trim();
  if (value.startsWith('[')) return 'list';
  if (value.startsWith("'") || value.startsWith('"') || value.startsWith('`')) return 'string';
  if (value === 'true' || value === 'false') return 'boolean';
  if (value === 'null') return 'null';
  if (value === 'undefined') return 'undefined';
  if (/^-?\d/.test(value)) return 'number';
  if (value.startsWith('{')) return 'object';
  // A call or an identifier: its shape depends on the callee's return value.
  return null;
}

/** The shape a Rust type requires, in the same vocabulary as `valueShape`. */
export function rustTypeShape(type) {
  const trimmed = type.trim();
  if (/^Vec<|^\[.*\]$|^&\[/.test(trimmed)) return 'list';
  if (/^(String|&str|&'[_a-z]*\s*str)$/.test(trimmed)) return 'string';
  if (/^bool$/.test(trimmed)) return 'boolean';
  if (/^(f32|f64|u8|u16|u32|u64|i8|i16|i32|i64|usize|isize)$/.test(trimmed)) return 'number';
  // `Option<T>` accepts null too, so it is compared against the inner shape.
  const option = trimmed.match(/^Option<(.+)>$/);
  if (option) return rustTypeShape(option[1]);
  return null;
}

/**
 * The shape a TypeScript annotation declares, in the vocabulary `valueShape`
 * uses. Returns `null` for a union, a generic or an interface, where the shape
 * is not something a regex can decide.
 */
export function tsTypeShape(type) {
  const trimmed = type.trim().replace(/\s+/g, '');
  if (/^[A-Za-z_$][\w$]*(\[\])+$/.test(trimmed)) return 'list';
  if (/^Array</.test(trimmed)) return 'list';
  if (trimmed === 'string') return 'string';
  if (trimmed === 'boolean') return 'boolean';
  if (trimmed === 'number') return 'number';
  if (trimmed === 'null') return 'null';
  return null;
}

/**
 * The parameter list of the function that encloses `index`, or `null`.
 *
 * The nearest signature before the call is the one the call lives in: the
 * module has small helpers, so "nearest" is unambiguous in practice.
 */
export function enclosingParameters(source, index) {
  const before = source.slice(0, index);
  const matches = [
    ...before.matchAll(
      /(?:function\s+[A-Za-z_$][\w$]*|(?:export\s+)?(?:const|let)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s*)?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?::[^{=]+)?(?:=>|\{)/g,
    ),
  ];
  return matches.length > 0 ? matches[matches.length - 1][1] : null;
}

/**
 * The declared type of `name` among a function's parameters, or `null`.
 *
 * Used for shorthand entries (`{ paths }`), whose value is the local variable:
 * the shape comes from the annotation, not from the call site.
 *
 * The type is read to the end of the parameter, tracking `<...>` depth: a
 * `Pick<A, 'x' | 'y'>` contains a comma that does not end the parameter.
 */
export function parameterType(parameters, name) {
  if (!parameters) return null;
  const escaped = name.replace(/[$]/g, '\\$');
  const start = parameters.match(new RegExp(`(?:^|,)\\s*${escaped}\\s*:`));
  if (!start) return null;

  let index = start.index + start[0].length;
  const rest = parameters.slice(index);
  let depth = 0;
  let type = '';
  for (const character of rest) {
    if (character === '<') depth += 1;
    else if (character === '>') depth = Math.max(0, depth - 1);
    else if (character === ',' && depth === 0) break;
    else if (character === ')' && depth === 0) break;
    type += character;
  }
  return type.trim();
}

/**
 * Payloads passed as a variable, resolved through the declaration that types
 * them.
 *
 * Three calls in the app pass something other than a literal. The audit that
 * closed this gap found the following, so there is nothing left to automate
 * here without a TypeScript parser:
 *
 * - `set_global_shortcut_settings` passes `settings`, annotated
 *   `Pick<GlobalShortcutSettingsState, 'enabled' | 'shortcut'>`. That names the
 *   keys exactly, and `variablePayloadKeys` resolves it.
 * - `show_shell_context_menu` and `build_shell_context_menu` pass
 *   `shellMenuInvocation(...)`, a helper in `nativeFsMapping.ts`. Its output is
 *   pinned by `nativeFsMapping.test.ts` (`{ paths, x, y }`), which is the same
 *   guarantee a static scan would give, and the keys match the Rust signature.
 *
 * A future helper-built payload whose keys are not covered by a unit test would
 * need either a `Pick` annotation or a test next to the helper.
 */
export function variablePayloadKeys(source, command) {
  const callIndex = source.indexOf(`'${command}'`);
  if (callIndex < 0) return null;
  const params = enclosingParameters(source, callIndex);
  if (!params) return null;

  // The identifier passed as the second argument.
  const after = source.slice(callIndex);
  const argument = after.match(/^'[a-z0-9_]+'\s*,\s*([A-Za-z_$][\w$]*)\s*\)/);
  if (!argument) return null;
  const variable = argument[1];

  const annotation = parameterType(params, variable);
  const pick = annotation?.match(/^Pick<\s*[\w.$]+\s*,\s*((?:'[^']+'\s*\|?\s*)+)>$/);
  if (!pick) return null;
  return [...pick[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
}

/**
 * How many payload values were compared by shape, and how many were skipped.
 *
 * Reported so the guard cannot imply it checked every value when most of them
 * are a variable whose type it cannot read.
 */
export function shapeCoverage(sources, rustSources) {
  const types = rustCommandParameterTypes(rustSources);
  let compared = 0;
  let skipped = 0;
  for (const { command, entries, file } of inlineInvokePayloads(sources)) {
    const source = sources.find(candidate => candidate.file === file)?.source ?? '';
    const callIndex = source.indexOf(`'${command}'`);
    for (const entry of entries ?? []) {
      const rustType = types.get(command)?.get(entry.key);
      if (!rustType || rustTypeShape(rustType) === null) continue;
      const annotation = entry.value === entry.key
        ? parameterType(enclosingParameters(source, callIndex), entry.key)
        : null;
      const sent = valueShape(entry.value) ?? (annotation ? tsTypeShape(annotation) : null);
      if (sent === null || sent === 'null' || sent === 'undefined') skipped += 1;
      else compared += 1;
    }
  }
  return { compared, skipped };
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
  const types = rustCommandParameterTypes(rustSources);
  const calls = inlineInvokePayloads(sources);

  if (calls.length === 0) {
    problems.push('no inline invoke payloads were found: the scan is broken, not the app');
  }

  // A payload passed as a variable is compared through its `Pick<...>`
  // annotation when it has one. `inlineInvokePayloads` cannot see these.
  for (const { file, source } of sources) {
    for (const match of source.matchAll(/\binvoke(?:<[^>]*>)?\(\s*'([a-z0-9_]+)'\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
      const command = match[1];
      const keys = variablePayloadKeys(source, command);
      if (!keys || !expected.has(command)) continue;
      const wants = expected.get(command);
      for (const key of keys) {
        if (!wants.includes(key)) {
          problems.push(`\`${command}\` receives \`${key}\` through its variable payload, which Rust does not declare`);
        }
      }
      for (const want of wants) {
        if (!keys.includes(want)) {
          problems.push(`\`${command}\` declares \`${want}\`, which ${file} does not send through its variable payload`);
        }
      }
    }
  }

  for (const { command, keys, entries, file } of calls) {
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

    // A parameter whose value shape contradicts its Rust type fails at runtime
    // with a deserialization error, and the name check above would pass.
    for (const entry of entries ?? []) {
      const rustType = types.get(command)?.get(entry.key);
      if (!rustType) continue;
      const wanted = rustTypeShape(rustType);
      if (wanted === null) continue;

      // A literal says its own shape; a shorthand entry (`{ paths }`) borrows
      // the shape of the local variable from the enclosing signature.
      const source = sources.find(candidate => candidate.file === file)?.source ?? '';
      const callIndex = source.indexOf(`'${command}'`);
      const annotation = entry.value === entry.key
        ? parameterType(enclosingParameters(source, callIndex), entry.key)
        : null;
      const sent = valueShape(entry.value) ?? (annotation ? tsTypeShape(annotation) : null);

      // `null` is how the frontend skips an optional argument on purpose.
      if (sent === null || sent === 'null' || sent === 'undefined') continue;
      if (sent !== wanted) {
        problems.push(
          `\`${command}\` sends \`${entry.key}\` as ${sent}, but Rust declares \`${rustType}\` (${wanted})`,
        );
      }
    }
  }

  return problems;
}
