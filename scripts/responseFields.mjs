/**
 * Guards the field names a frontend reads out of a Rust response.
 *
 * The command guards cover what goes *in*. Nothing covers what comes back: if
 * Rust renames a field of a `Serialize` struct, the frontend receives
 * `undefined` and renders an empty column or a broken layout, with no error
 * anywhere. TypeScript cannot see it either, because the frontend declares the
 * shape it expects as an interface and the JSON is untyped at the boundary.
 *
 * The mapping is mechanical: a struct with `#[serde(rename_all = "camelCase")]`
 * sends `has_more` as `hasMore`. This reads the structs, applies that mapping,
 * and compares them with the interfaces the frontend declares for them.
 */

/**
 * Structs whose frontend interface is compared.
 *
 * The names differ on purpose: the Rust struct is named after the file it
 * describes, and the frontend interface after the factory that loads it. The
 * table is the mapping, and it is the reason a rename on either side is caught.
 */
export const RESPONSE_STRUCTS = [
  { rust: 'DirectoryListing', frontend: 'LoadedNativeFolder' },
  { rust: 'FlatDirectoryListing', frontend: 'LoadedNativeFlatFolder' },
  { rust: 'DirectoryCounts', frontend: 'NativeDirectoryCounts' },
  { rust: 'LoadedRecycleBin', frontend: 'LoadedRecycleBin' },
  { rust: 'RecycleBinRestoreResult', frontend: 'RecycleBinRestoreResult' },
  { rust: 'FolderSizeCalculation', frontend: 'NativeFolderSizeCalculation' },
  { rust: 'ArchivePreview', frontend: 'NativeArchivePreview' },
  { rust: 'ArchivePreviewEntry', frontend: 'NativeArchivePreviewEntry' },
  { rust: 'NativeOperationResult', frontend: 'NativeOperationResult' },
];

/** `has_more` becomes `hasMore` when the struct asks for camelCase. */
export function camelCaseField(name) {
  return name.replace(/_([a-z0-9])/g, (_, letter) => letter.toUpperCase());
}

/**
 * The wire field names of a Rust struct, or `null` when the struct is not
 * found.
 *
 * Only the fields are read, not nested types: a `Vec<RecycleBinEntry>` is one
 * field, and its elements are checked through their own struct when it is in
 * `RESPONSE_STRUCTS`.
 */
export function rustStructFields(sources, structName) {
  for (const source of sources) {
    const match = source.match(new RegExp(`struct\\s+${structName}\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!match) continue;

    // Look back from the struct over its attribute block: every `#[...]` line
    // directly above it, and no further. `#[serde(rename_all = ...)]` can be
    // separated from the struct by other attributes, so slicing from the last
    // `#[derive` alone misses it.
    const before = source.slice(0, match.index ?? 0);
    const lastBlank = Math.max(before.lastIndexOf('\n\n'), before.lastIndexOf(';\n'));
    const attributes = before.slice(lastBlank + 1);
    const camelCase = /rename_all\s*=\s*"camelCase"/.test(attributes);

    const fields = [];
    for (const line of match[1].split('\n')) {
      // `pub name: Type,` or `name: Type,`; skip attributes and comments.
      const field = line.match(/^\s*(?:pub\s+)?([a-z_][a-z0-9_]*)\s*:/);
      if (field) fields.push(camelCase ? camelCaseField(field[1]) : field[1]);
    }
    return fields;
  }
  return null;
}

/** The field names a TypeScript interface declares, or `null`. */
export function frontendInterfaceFields(sources, interfaceName) {
  for (const { source } of sources) {
    const match = source.match(new RegExp(`interface\\s+${interfaceName}\\s*\\{([\\s\\S]*?)\\n\\}`));
    if (!match) continue;
    const fields = [];
    for (const line of match[1].split('\n')) {
      const field = line.match(/^\s*([a-zA-Z_$][\w$]*)\??\s*:/);
      if (field) fields.push(field[1]);
    }
    return fields;
  }
  return null;
}

/**
 * Problems found by comparing every pair in `RESPONSE_STRUCTS`.
 *
 * A field the frontend reads but Rust does not send is the dangerous one: it
 * becomes `undefined` silently. A field Rust sends and the frontend ignores is
 * reported too, because it usually means the interface is stale.
 */
export function checkResponseFields(frontend, rust) {
  const problems = [];
  let compared = 0;

  for (const pair of RESPONSE_STRUCTS) {
    const rustFields = rustStructFields(rust, pair.rust);
    const frontendFields = frontendInterfaceFields(frontend, pair.frontend);

    if (rustFields === null) {
      problems.push(`Rust no longer has a \`${pair.rust}\` struct, which the frontend declares`);
      continue;
    }
    if (frontendFields === null) {
      problems.push(`the frontend no longer declares \`${pair.frontend}\`, which Rust serializes`);
      continue;
    }
    compared += 1;

    for (const field of frontendFields) {
      if (!rustFields.includes(field)) {
        problems.push(`the frontend reads \`${field}\` from ${pair.rust}, which Rust does not send`);
      }
    }
    for (const field of rustFields) {
      if (!frontendFields.includes(field)) {
        problems.push(`${pair.rust} sends \`${field}\`, which ${pair.frontend} does not declare`);
      }
    }
  }

  if (compared === 0) {
    problems.push('no response struct pairs were compared: the scan is broken, not the app');
  }

  return problems;
}
