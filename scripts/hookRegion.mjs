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
    if (char === '/' && isRegexStart(source, index)) {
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
 * What a `/` at `at` starts: `'comment'`, `'regex'`, `'divide'` or `'jsx'`.
 *
 * One function because the answer is one answer. It used to be two,
 * `isCommentStart` and `isRegexStart`, each looking at the previous character
 * and each slightly wrong, and the pair produced four separate bugs in the
 * bracket reader:
 *
 * - `/\\|\//` read as a comment toppled the `catch` that followed.
 * - `(a - b) / 2` read as a regex swallowed ` 2))`, losing a whole effect.
 * - `</li>` read as a regex swallowed a memo on any line holding a second `/`.
 * - `useMemo /* ( *\/ (` read as division: the `(` inside the comment opened a
 *   bracket that never closed and the hook disappeared.
 *
 * The first question has nothing to do with what came before: a `/` followed by
 * `/` or `*` is always a comment, because no operator starts with two slashes.
 * Only once that is settled does the previous character matter.
 */
export function slashKind(source, at) {
  const next = source[at + 1];
  if (next === '/' || next === '*') return 'comment';

  const index = previousSignificant(source, at);
  // Start of the line or of the file: an expression has not begun.
  if (index < 0 || source[index] === '\n') return 'regex';
  const previous = source[index];
  // `</div>` closes a tag; it is neither a regex nor a division.
  if (previous === '<') return 'jsx';
  // After a keyword the expression has not started yet, so a `/` opens a regex:
  // `return /\(/`, `typeof /x/`, `case /a/.test(s):`.
  if (/[\w$]/.test(previous)) {
    return KEYWORD_BEFORE_REGEX.has(wordEndingAt(source, index)) ? 'regex' : 'divide';
  }
  // After a value a `/` divides; after anything else it opens an expression.
  return /[\s(=,:;[!&|?{}+\-*%^~<>]/.test(previous) ? 'regex' : 'divide';
}

/**
 * Whether the `/` at `at` starts a comment.
 *
 * Kept as the narrow question the bracket readers ask. The kind is decided by
 * `slashKind`, so this and `isRegexStart` can never disagree: they are the same
 * answer asked about one case.
 */
export function isCommentStart(source, at) {
  return source[at] === '/' && slashKind(source, at) === 'comment';
}

/**
 * Whether the `/` at `at` starts a regex literal, as opposed to dividing.
 *
 * `slashKind` decides; see its comment for the four bugs the split answer
 * caused. A JSX closing tag is not a regex: `</div>` answers `'jsx'` here.
 */
export function isRegexStart(source, at) {
  return source[at] === '/' && slashKind(source, at) === 'regex';
}

/** Words after which a `/` opens a regex rather than dividing. */
const KEYWORD_BEFORE_REGEX = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'case', 'do', 'else', 'yield', 'await', 'throw',
]);

/** The identifier that ends at `index`, or '' when there is none. */
function wordEndingAt(source, index) {
  let start = index;
  while (start > 0 && /[\w$]/.test(source[start - 1])) start -= 1;
  return source.slice(start, index + 1);
}

/** Index of the last non-whitespace character before `at`, within this line. */
function previousSignificant(source, at) {
  let index = at - 1;
  // Look back only within this line. Crossing a newline reached the last
  // character of the previous statement (`...children are\r\n    // indexed by`)
  // and read it as a divisor, so an own-line comment looked like a regex and
  // swallowed the code that followed it.
  while (index >= 0 && source[index] !== '\n' && /\s/.test(source[index])) index -= 1;
  return index;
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
/**
 * Start of the last top-level argument between `from` and `to`, when that
 * argument is the dependency array. Commas nested in a callback, object or
 * array do not count.
 *
 * A trailing comma after the array is legal and common in this codebase:
 *
 * ```js
 * useMemo(
 *   () => new Set(drives.map(...)),
 *   [drives],
 * );
 * ```
 *
 * Read naively, the last top-level comma sits after the array and points at the
 * closing `)`, so the array looked absent and five real hooks in this tree were
 * skipped. When the text after the last comma is empty, the argument before it
 * is the one to return.
 */
export function lastArrayArgumentStart(source, from, to) {
  let depth = 0;
  let last = null;
  let previous = null;
  for (let index = from; index < to; index += 1) {
    const char = source[index];
    if (char === '/' && isCommentStart(source, index)) {
      index = source[index + 1] === '/'
        ? skipLineComment(source, index)
        : skipBlockComment(source, index);
      continue;
    }
    if (char === '/' && isRegexStart(source, index)) {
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
    if (char === ',' && depth === 0) {
      previous = last;
      last = index + 1;
    }
  }
  if (last === null) return null;
  let index = last;
  while (index < to && /\s/.test(source[index])) index += 1;
  if (source[index] === '[') return index;
  // A trailing comma: the array is the argument before it.
  if (index >= to || source[index] === ')') {
    if (previous === null) return null;
    let start = previous;
    while (start < to && /\s/.test(source[start])) start += 1;
    return source[start] === '[' ? start : null;
  }
  return null;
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
 * Index just past the construct that starts at `at`, whichever it is.
 *
 * The skip functions return the last character of the construct, or a boundary
 * that varies by kind: `skipLineComment` returns the newline, `skipString`
 * returns the closing quote, `skipRegex` the last flag. That is what the bracket
 * readers need, since each continues scanning from that index. Resuming at the
 * next code character needs one convention, and getting it wrong here cut the
 * last line of a file out of the scan entirely.
 */
function skipConstruct(source, at) {
  if (source[at] === '/') {
    if (isCommentStart(source, at)) {
      return source[at + 1] === '/' ? skipLineComment(source, at) + 1 : skipBlockComment(source, at) + 1;
    }
    if (isRegexStart(source, at)) return skipRegex(source, at) + 1;
    return at + 1;
  }
  return skipString(source, at) + 1;
}

/**
 * Ranges of `source` that are code, with strings, comments and regex bodies cut
 * out.
 *
 * A hook name written in prose or in a message (`// this used to be useEffect(`,
 * `"call useMemo(() => x, [y]) here"`) is not a call. The scanner used to read
 * both as sites, and a stale array in a comment could be reported as a missing
 * dependency in the wrong place. The tree has no such mention today, but the
 * check has to stay correct when one is added.
 */
function codeSpans(source) {
  const spans = [];
  let start = 0;
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const isComment = char === '/' && isCommentStart(source, index);
    const isRegex = !isComment && char === '/' && isRegexStart(source, index);
    const isString = char === '"' || char === "'" || char === '`';
    if (!isComment && !isRegex && !isString) {
      index += 1;
      continue;
    }
    if (index > start) spans.push({ start, end: index });
    index = skipConstruct(source, index);
    start = index;
  }
  if (start < source.length) spans.push({ start, end: source.length });
  return spans;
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
 * A TypeScript generic between the name and the parenthesis
 * (`useMemo<Record<string, string>>(...)`) hid five real sites from a plain
 * `useMemo(` search. It is skipped here, angle brackets balanced the same way.
 *
 * Only code is scanned: a hook name inside a string or a comment is text, not a
 * call. A hook call inside another hook's region is not revisited by the
 * caller, but there is none in this codebase (measured: 0), and nesting a hook
 * inside a hook body is not how a component is written.
 */
export function hookCallSites(source) {
  const sites = [];
  const spans = codeSpans(source);
  const inCode = at => spans.some(span => at >= span.start && at < span.end);
  const hooks = ['useCallback', 'useMemo', 'useEffect', 'useLayoutEffect', 'useImperativeHandle'];
  for (const hook of hooks) {
    let from = 0;
    while ((from = source.indexOf(hook, from)) !== -1) {
      if (!inCode(from)) {
        from += hook.length;
        continue;
      }
      // `React.useCallback` is the same hook; a `\w` before the name means this
      // is the tail of a longer identifier (`useMyCallback`), not this hook.
      const before = source[from - 1];
      const after = source[from + hook.length];
      if ((before && /[\w$]/.test(before)) || (after && /[\w$]/.test(after))) {
        from += hook.length;
        continue;
      }
      const open = callParenthesis(source, from + hook.length);
      if (open === -1) {
        from += hook.length;
        continue;
      }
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
 * Index of the `(` that opens the hook call, skipping a TypeScript generic and
 * any comment between the name and the parenthesis.
 *
 * `useMemo<T>(` hides the generic from a plain search, and
 * `useMemo /* keep this *\/ (` is legal: a comment there returned -1, and the
 * hook was dropped from the scan. Returns -1 when what follows is not a call at
 * all, so a mention of the hook name in text is not read as one.
 */
function callParenthesis(source, at) {
  let index = at;
  for (;;) {
    while (index < source.length && /\s/.test(source[index])) index += 1;
    if (source[index] === '/' && (source[index + 1] === '/' || source[index + 1] === '*')) {
      // `//` and `/*` are never division: no operator starts with two slashes.
      // `isCommentStart` asks the previous character, and after `useMemo` it
      // answers "divides", which is right for a lone `/` and wrong here.
      index = source[index + 1] === '/'
        ? skipLineComment(source, index) + 1
        : skipBlockComment(source, index) + 1;
      continue;
    }
    if (source[index] === '<') {
      // Balance the generic: nested generics, and object types with `>` inside.
      let depth = 0;
      for (; index < source.length; index += 1) {
        if (source[index] === '<') depth += 1;
        else if (source[index] === '>') {
          depth -= 1;
          if (depth === 0) { index += 1; break; }
        }
      }
      continue;
    }
    break;
  }
  return source[index] === '(' ? index : -1;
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
