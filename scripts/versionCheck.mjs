/**
 * Version parsing shared by the release guard.
 *
 * A release is built from four numbers and they must agree before the tag
 * exists: `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`
 * and `src-tauri/Cargo.lock`. `release.yml` already refuses a tag that
 * disagrees, but nothing checked the copies against each other, so
 * `package-lock.json` sat four releases behind and `Cargo.lock` kept the
 * previous version in its local package entry.
 *
 * The parsers are pure so they can be tested against real file shapes: a
 * `Cargo.lock` that lists every crate, and a `Cargo.toml` whose `[package]`
 * block must be found before any dependency named like the app.
 */

/**
 * The `[package]` version of a `Cargo.toml`.
 *
 * The block is matched first so a dependency with the same name never wins,
 * and the key must start at column zero: an indented `version` belongs to a
 * nested section such as `[package.metadata]`. When `[package]` is not the
 * first section, the text before it is skipped rather than searched: a
 * `[dependencies.cyberfiles]` entry above it carries its own version.
 */
export function cargoTomlVersion(source) {
  const start = source.search(/^\[package\]$/m);
  if (start === -1) return null;
  const rest = source.slice(start);
  // Stop at the next top-level section, but not at a sub-section of `package`.
  const block = rest.match(/^\[package\][\s\S]*?(?=\n\[(?!package\.))/m)?.[0] ?? rest;
  const match = block.match(/^version\s*=\s*"([^"]+)"/m);
  return match?.[1] ?? null;
}

/**
 * The version of one package inside a `Cargo.lock`.
 *
 * `Cargo.lock` lists every crate, so the match has to stop at this one's
 * entry. Splitting on the separators and looking for the package whose `name`
 * is the argument is exact; a regex over the whole file also matched an
 * unrelated dependency entry (webview2-com) that happened to come first.
 */
export function cargoLockVersion(source, name) {
  for (const block of source.split(/\[\[package\]\]/).slice(1)) {
    const lines = block.split(/\r?\n/);
    const nameLine = lines.find(line => line.trimStart().startsWith('name = '));
    if (nameLine?.split('"')[1] !== name) continue;
    const versionLine = lines.find(line => line.trimStart().startsWith('version = '));
    return versionLine?.split('"')[1] ?? null;
  }
  return null;
}

/**
 * Compare every version with the first one.
 *
 * Returns the reference plus any file that is missing a version or disagrees,
 * so the caller decides how to report them.
 */
export function compareVersions(sources) {
  const reference = sources[0].version();
  const missing = [];
  const mismatched = [];
  for (const source of sources.slice(1)) {
    const value = source.version();
    if (!value) missing.push(source.file);
    else if (value !== reference) mismatched.push({ file: source.file, version: value });
  }
  return { reference, missing, mismatched };
}
