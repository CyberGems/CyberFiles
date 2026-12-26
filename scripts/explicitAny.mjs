/**
 * Guards the source tree against explicit `any` types.
 *
 * `strict` and `noImplicitAny` reject inferred any, but an explicit `any`
 * annotation, cast or generic argument is always accepted and turns off
 * type checking for every value that flows through it. `tsc` has no flag to
 * ban it, and ESLint cannot run on TypeScript 7 yet (`docs/development.md`),
 * so this AST walk reports every `TSAnyKeyword` node with the parser Vite
 * already ships.
 *
 * Comments, strings, and property or member names such as `.any` are not type
 * keywords and are never reported.
 */

/** Child nodes of an ESTree-shaped node, whatever its shape. */
function children(node) {
  const out = [];
  if (!node || typeof node !== 'object') return out;
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'parent') continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry && typeof entry === 'object' && typeof entry.type === 'string') out.push(entry);
      }
    } else if (value && typeof value === 'object' && typeof value.type === 'string') {
      out.push(value);
    }
  }
  return out;
}

/** Line of a node, computed from the offsets the parser reports. */
function lineOf(offset, lineStarts) {
  if (typeof offset !== 'number') return 0;
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function computeLineStarts(source) {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

/**
 * Explicit `any` sites in one source file, as `{ file, line, kind }` entries.
 * A parse error is returned as a problem instead of passing the file clean.
 */
export function checkExplicitAny(source, { parse, file = 'source.ts' } = {}) {
  let ast;
  try {
    ast = parse(source, { file });
  } catch (error) {
    return [{ file, line: 0, kind: 'parse', message: error.message }];
  }
  const lineStarts = computeLineStarts(source);
  const problems = [];
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'TSAnyKeyword') {
      problems.push({ file, line: lineOf(node.start, lineStarts), kind: 'explicit-any' });
    }
    for (const child of children(node)) visit(child);
  };
  visit(ast);
  return problems;
}
