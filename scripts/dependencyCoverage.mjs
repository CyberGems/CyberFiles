/**
 * Which dependency entries keep a value fresh.
 *
 * Two guards ask this, at different granularity:
 *
 * - `check-hook-dependencies.mjs` asks whether a *root* is listed. Any entry
 *   under `t` (`t.sidebar.desktop`) keeps the callback as fresh as listing `t`
 *   would, so the AST guard accepts it.
 * - the smoke check asks whether a *message* is listed. `t.about.copyFailed`
 *   does not keep `t.about.linkFailed` fresh: the array must name that message,
 *   list `language`, or list the whole catalog.
 *
 * Both live here because they are the same matching rule asked about different
 * paths. Two copies drifted once already: the smoke rejected `[tab.groupBy, t]`
 * while the AST guard accepted it, and the smoke's `[other.a]` matched `a` until
 * the boundary was fixed. A rule that changes in one copy and not the other is
 * invisible until a real stale value slips through.
 */

/** Values returned together by `useLanguage()`, so one covers the other. */
export const SAME_SOURCE = [['t', 'language']];

/**
 * Whether `text` names `path`, either as its own entry or as a narrower path
 * into it (`t.core.a` for `t.core`).
 *
 * The boundary matters on both sides. `other.a` must not match `a`, which is
 * why the left side excludes `.`: without it a property tail read as the value.
 * The right side accepts a dot (`t.core.a`) or a non-word character, and that
 * second case is what lets an entry that wraps the value in a call cover it:
 * in `JSON.stringify(snapshot)` the value sits between `(` and `)`. A special
 * case for calls would be dead code, and was.
 */
export function listsPath(text, path) {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w$.])${escaped}(?:\\.\\w|[^\\w$]|$)`).test(text);
}

/**
 * Whether `text` lists the object itself rather than a path into it.
 *
 * `[tab.groupBy, t]` lists the whole catalog, so it covers every message under
 * `t`: the object is rebuilt when the language changes, exactly like
 * `language`. `[t.about.copyFailed]` lists one message and must not cover its
 * sibling, so this is deliberately stricter than matching the root prefix.
 */
export function listsWholeObject(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\w$.])${escaped}\\s*(?=[,\\]])`).test(text);
}

/**
 * Whether a `t.*` message read by a hook is covered by its dependency array.
 *
 * The three accepted forms are the whole policy, and a new one is a change to
 * this function, not to a caller:
 *  - the message path itself (`t.core.navigateTo`),
 *  - a value from the same source (`language`), or
 *  - the whole catalog (`t`), which is rebuilt whenever the language is.
 */
export function listsMessage(depsText, message) {
  if (listsPath(depsText, message)) return true;
  if (listsPath(depsText, 'language')) return true;
  return listsWholeObject(depsText, 't');
}

/**
 * Whether one dependency entry covers a reference read by a callback.
 *
 * This is the AST guard's question, so the path asked about is the reference's
 * root: `[t.sidebar.desktop]` covers reading `t.core.conflict`, and a call that
 * wraps the value (`JSON.stringify(snapshot)`) covers it too.
 */
export function coversReference(entry, reference) {
  return listsPath(entry, reference.root);
}
