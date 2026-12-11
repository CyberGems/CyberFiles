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
    if (char === '/' && source[index + 1] === '/') {
      index = skipLineComment(source, index);
      continue;
    }
    if (char === '/' && source[index + 1] === '*') {
      index = skipBlockComment(source, index);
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
    if (char === '/' && source[index + 1] === '/') {
      index = skipLineComment(source, index);
      continue;
    }
    if (char === '/' && source[index + 1] === '*') {
      index = skipBlockComment(source, index);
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
 * The body and the dependency array of `const name = useCallback(...)`.
 *
 * `body` starts at the callback's opening parenthesis and ends where the array
 * begins, so a reader that looks for `t.*` inside it cannot pick up the array's
 * own entries. `deps` is the array source, brackets included.
 */
export function useCallbackRegion(source, name) {
  const declaration = source.indexOf(`const ${name} = useCallback(`);
  if (declaration === -1) return null;

  const callOpen = source.indexOf('(', declaration + `const ${name} = useCallback`.length);
  if (callOpen === -1) return null;
  const callClose = matchingBracket(source, callOpen);
  if (callClose === null) return null;

  const arrayAt = lastArrayArgumentStart(source, callOpen + 1, callClose);
  if (arrayAt === null) return null;
  const arrayEnd = matchingBracket(source, arrayAt);
  if (arrayEnd === null) return null;

  return {
    body: source.slice(callOpen, arrayAt),
    deps: source.slice(arrayAt, arrayEnd + 1),
  };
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

/** `t.core.navigateTo.replace(...)` reads `t.core.navigateTo`. */
export function messagePaths(body) {
  const paths = new Set();
  for (const match of body.matchAll(/\bt\.[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g)) {
    const path = match[0];
    const after = body.slice(match.index + path.length, match.index + path.length + 1);
    paths.add(after === '(' ? path.slice(0, path.lastIndexOf('.')) : path);
  }
  return paths;
}

/**
 * Whether the array lists `name`, either as its own entry or as a longer path
 * that starts with it.
 *
 * This mirrors the rule the AST guard uses: depending on a narrower path
 * (`t.core.navigateTo`) covers the whole value (`t`), because the narrower
 * path changes whenever the value does. The reverse is not true: listing `t`
 * does not cover reading `t.core.navigateTo`, but listing `t` is what the
 * check asks for there, so the caller passes the path it reads.
 */
export function listsDependency(deps, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // An entry that is `name` or starts with `name.`, and is not itself the tail
  // of a longer identifier (`other.t` must not match `t`).
  return new RegExp(`(^|[^\\w$.])${escaped}(?:\\.\\w|[^\\w$]|$)`).test(deps);
}
