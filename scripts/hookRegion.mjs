/**
 * Reads one hook call out of a source file.
 *
 * The smoke check needs the body and the dependency array of a specific
 * `useCallback`/`useEffect`, and getting that wrong is silent: the check passes
 * while the value it was meant to guard is missing. The failure mode that
 * motivated this module is real and was measured here:
 *
 * ```js
 * const a = useCallback((x) => doSomething(x), [x]);
 * const b = useCallback(() => { toast(t.core.name); }, [t.core.name]);
 * ```
 *
 * A reader that searches for the next `}, [` finds `b`'s array for `a`, because
 * an expression-bodied callback closes with `], [` and never produces `}, [`.
 * `a` then looks like it lists `t.core.name` when it does not.
 *
 * This module finds the array by balancing brackets from the call itself, so
 * the array it returns is the one that closes that call or none at all.
 */

import { listsPath } from './dependencyCoverage.mjs';

/**
 * Index of the bracket that closes `open`, or null.
 *
 * String literals and comments are skipped. The comment case is not academic:
 * `don't hijack keys` inside a `//` comment opened a string that swallowed the
 * rest of the file, and every bracket after it balanced against nothing.
 */
export function matchingBracket(source, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const expected = pairs[source[open]];
  if (!expected) return null;
  const stack = [expected];
  for (let index = open + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === '/' && isCommentStart(source, index)) {
      index = source[index + 1] === '/'
        ? skipLineComment(source, index)
        : skipBlockComment(source, index);
      continue;
    }
    if (char === '/') {
      index = skipRegex(source, index);
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      index = skipString(source, index);
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      stack.push(pairs[char]);
      continue;
    }
    if (char === ')' || char === ']' || char === '}') {
      if (char !== stack[stack.length - 1]) return null;
      stack.pop();
      if (stack.length === 0) return index;
    }
  }
  return null;
}

/** Index of the newline ending the `//` comment that starts at `at`. */
export function skipLineComment(source, at) {
  const newline = source.indexOf('\n', at);
  return newline === -1 ? source.length : newline;
}

/**
 * Whether the `/` at `at` starts a comment rather than a regex literal.
 *
 * The distinction has to be made from the previous significant character: after
 * a value (`)`, `]`, an identifier, a number, a quote) a `/` divides, while
 * after an operator or an opening bracket it starts an expression, which can be
 * a regex. Treating `/\\|\//` as a comment skipped to the end of the line and
 * toppled the bracket balance of the whole `catch` that followed.
 */
export function isCommentStart(source, at) {
  const next = source[at + 1];
  if (next !== '/' && next !== '*') return false;
  let index = at - 1;
  // Look back only within this line. Crossing a newline reached the last
  // character of the previous statement (`...children are\r\n    // indexed by`)
  // and read it as a divisor, so an own-line comment looked like a regex and
  // swallowed the code that followed it.
  while (index >= 0 && source[index] !== '\n' && /\s/.test(source[index])) index -= 1;
  if (index < 0 || source[index] === '\n') return true;
  const previous = source[index];
  // These end a value, so a following `/` divides.
  if (/[\w$)\]}"'`]/.test(previous)) return false;
  return true;
}

/** Index just past the regex literal that starts at `at`, flags included. */
export function skipRegex(source, at) {
  let inClass = false;
  for (let index = at + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '\n') return index - 1;
    if (char === '[') inClass = true;
    else if (char === ']') inClass = false;
    else if (char === '/' && !inClass) {
      // Skip flags and return the last character of the literal.
      let end = index + 1;
      while (end < source.length && /[a-z]/.test(source[end])) end += 1;
      return end - 1;
    }
  }
  return source.length - 1;
}

/** Index of the terminator that closes the block comment starting at `at`. */
export function skipBlockComment(source, at) {
  const close = source.indexOf('*/', at + 2);
  return close === -1 ? source.length : close + 1;
}

/** Index of the string literal that opens at `at`. */
export function skipString(source, at) {
  const quote = source[at];
  for (let index = at + 1; index < source.length; index += 1) {
    if (source[index] === '\\') {
      index += 1;
      continue;
    }
    if (source[index] === quote) return index;
  }
  return source.length;
}

/**
 * Start of the last top-level argument between `from` and `to`, when that
 * argument is the dependency array. Commas nested in a callback, object or
 * array do not count.
 */
export function lastArrayArgumentStart(source, from, to) {
  let depth = 0;
  let last = null;
  for (let index = from; index < to; index += 1) {
    const char = source[index];
    if (char === '/' && isCommentStart(source, index)) {
      index = source[index + 1] === '/'
        ? skipLineComment(source, index)
        : skipBlockComment(source, index);
      continue;
    }
    if (char === '/') {
      index = skipRegex(source, index);
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      index = skipString(source, index);
      continue;
    }
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
      continue;
    }
    if (char === ')' || char === ']' || char === '}') {
      depth -= 1;
      continue;
    }
    if (char === ',' && depth === 0) last = index + 1;
  }
  if (last === null) return null;
  let index = last;
  while (index < to && /\s/.test(source[index])) index += 1;
  return source[index] === '[' ? index : null;
}

/**
 * The body and the dependency array of `const name = useMemo(...)` or
 * `const name = useCallback(...)`.
 *
 * `body` starts at the callback's opening parenthesis and ends where the array
 * begins, so a reader that looks for `t.*` inside it cannot pick up the array's
 * own entries. `deps` is the array source, brackets included.
 *
 * Both hook names are accepted because the file mixes them: a `useMemo` that
 * builds a label list reads `t.*` exactly like a `useCallback` that shows a
 * toast, and a reader that only knew one name returned null for half of them.
 *
 * The `React.` prefix is accepted for the same reason: `React.useCallback` is
 * the same hook, and `FilePane.tsx` alone writes 23 calls that way, one of them
 * reading `t.*`. A reader that only knew the bare name skipped them silently.
 */
export function useCallbackRegion(source, name) {
  for (const hook of ['useCallback', 'useMemo']) {
    for (const prefix of ['', 'React.']) {
      const head = `const ${name} = ${prefix}${hook}`;
      const declaration = source.indexOf(`${head}(`);
      if (declaration === -1) continue;

      const callOpen = source.indexOf('(', declaration + head.length);
      if (callOpen === -1) continue;
      const callClose = matchingBracket(source, callOpen);
      if (callClose === null) continue;

      const arrayAt = lastArrayArgumentStart(source, callOpen + 1, callClose);
      if (arrayAt === null) continue;
      const arrayEnd = matchingBracket(source, arrayAt);
      if (arrayEnd === null) continue;

      return {
        body: source.slice(callOpen, arrayAt),
        deps: source.slice(arrayAt, arrayEnd + 1),
      };
    }
  }
  return null;
}

/**
 * An anonymous hook call, located by the comment that introduces it.
 *
 * The keyboard handler is a `useEffect` this file cannot name. Its region runs
 * from `start` to `end` and the dependency array is the last top-level argument
 * of the `useEffect(...)` call inside it, found the same way as a named one.
 */
export function hookEffectRegion(source, start, end) {
  const from = source.indexOf(start);
  if (from === -1) return null;
  const to = source.indexOf(end, from);
  if (to === -1) return null;
  const region = source.slice(from, to);

  const callAt = region.indexOf('useEffect(');
  if (callAt === -1) return null;
  const callOpen = callAt + 'useEffect'.length;
  const callClose = matchingBracket(region, callOpen);
  if (callClose === null) return null;

  const arrayAt = lastArrayArgumentStart(region, callOpen + 1, callClose);
  if (arrayAt === null) return null;
  const arrayEnd = matchingBracket(region, arrayAt);
  if (arrayEnd === null) return null;

  return {
    body: region.slice(callOpen, arrayAt),
    deps: region.slice(arrayAt, arrayEnd + 1),
  };
}

/**
 * `t.core.navigateTo.replace(...)` reads `t.core.navigateTo`.
 *
 * `actions.t.core.x`, read from a ref, is not this component's `t`: keeping it
 * out matters because the ref pattern exists precisely so the effect does not
 * need those paths in its array, and counting them reported 26 false misses.
 */
export function messagePaths(body) {
  const paths = new Set();
  for (const match of body.matchAll(/(^|[^\w$.])t\.[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)) {
    const path = match[0].replace(/^[^\w$]*/, '');
    const after = body.slice(match.index + match[0].length, match.index + match[0].length + 1);
    paths.add(after === '(' ? path.slice(0, path.lastIndexOf('.')) : path);
  }
  return paths;
}

/**
 * Every hook call with a dependency array in `source`, named or not.
 *
 * The smoke check used to read named declarations and anonymous effects with
 * two separate loops, so an inline `useCallback` (written straight into a prop,
 * or destructured into several names) was checked by neither. This scan finds
 * them all from the call itself, which also makes the `React.` prefix and
 * `useLayoutEffect` free: they are the same hooks written differently.
 *
 * A hook call inside another hook's region is not revisited by the caller, but
 * there is none in this codebase (measured: 0), and nesting a hook inside a hook
 * body is not how a component is written.
 */
export function hookCallSites(source) {
  const sites = [];
  const hooks = ['useCallback', 'useMemo', 'useEffect', 'useLayoutEffect', 'useImperativeHandle'];
  for (const hook of hooks) {
    let from = 0;
    while ((from = source.indexOf(`${hook}(`, from)) !== -1) {
      // `React.useCallback` is the same hook; a `\w` before the name means this
      // is the tail of a longer identifier (`useMyCallback(`), not this hook.
      const before = source[from - 1];
      if (before && /[\w$]/.test(before)) {
        from += hook.length;
        continue;
      }
      const open = from + hook.length;
      const close = matchingBracket(source, open);
      if (close === null) {
        from = open + 1;
        continue;
      }
      sites.push({ hook, at: from, open, close, line: source.slice(0, from).split('\n').length });
      from = close;
    }
  }
  return sites;
}

/**
 * Whether the array lists `name`, either as its own entry or as a longer path
 * that starts with it.
 *
 * Kept as a thin alias so callers in this module keep working. The matching
 * rule lives in `dependencyCoverage.mjs`, shared with the AST guard: two copies
 * drifted once already, and a rule that changes in one copy and not the other
 * is invisible until a stale value slips through.
 */
export function listsDependency(deps, name) {
  return listsPath(deps, name);
}

/**
 * Whether the array lists the object itself rather than a path into it.
 *
 * `[tab.groupBy, t]` lists the whole catalog, so it covers every message under
 * `t`: the object is rebuilt when the language changes, exactly like
 * `language`, and the callback is recreated with it. `[t.about.copyFailed]`
 * lists one message and must not cover its sibling, so this is deliberately
 * stricter than matching the root prefix.
 *
 * Re-exported from `dependencyCoverage.mjs` for the same reason as above.
 */
export { listsWholeObject, listsMessage } from './dependencyCoverage.mjs';
