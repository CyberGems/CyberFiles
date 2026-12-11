/**
 * Guards the order of React hooks in every component this app renders.
 *
 * React identifies hooks by call order. A component that calls a hook after a
 * branch that already returned, or inside a condition, changes its hook count
 * between renders, and React throws "Rendered fewer hooks than expected" at
 * runtime. Nothing else in this project catches it: `npm run lint` is
 * `tsc --noEmit`, and the project cannot adopt ESLint's `react-hooks` rules
 * because `typescript-eslint` does not support TypeScript 7 yet
 * (`docs/development.md` records that blocker).
 *
 * This walks the AST that Vite already ships (`parseAst`, an oxc parser) and
 * reports two shapes per component:
 *
 * 1. A hook that runs after a statement which can return or throw, so it is
 *    skipped on the renders that take that branch.
 * 2. A hook inside a condition, loop or ternary, for the same reason.
 *
 * Hooks in nested functions are attributed to that function, not to the
 * component that contains it: a `useState` inside a `map` callback runs per
 * item and is a bug in its own right, but it is not a component hook order bug.
 */

const HOOK_NAME = /^use[A-Z0-9]/;

/** Child nodes of an ESTree-shaped node, whatever its shape. */
export function children(node) {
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

/** `useState(...)`, `React.useState(...)` and `hooks.useState(...)`. */
export function hookCallName(node) {
  if (!node || node.type !== 'CallExpression') return null;
  const callee = node.callee;
  if (!callee) return null;
  if (callee.type === 'Identifier' && HOOK_NAME.test(callee.name)) return callee.name;
  if (
    callee.type === 'MemberExpression'
    && !callee.computed
    && callee.property?.type === 'Identifier'
    && HOOK_NAME.test(callee.property.name)
  ) {
    return callee.property.name;
  }
  return null;
}

/** Whether a function body produces JSX, which is what makes it a component. */
export function returnsJsx(node) {
  let found = false;
  const visit = current => {
    if (found || !current) return;
    if (current.type === 'JSXElement' || current.type === 'JSXFragment') {
      found = true;
      return;
    }
    for (const child of children(current)) visit(child);
  };
  visit(node);
  return found;
}

/** Every hook called anywhere inside a node, in source order. */
export function hooksIn(node) {
  const found = [];
  const visit = current => {
    if (!current) return;
    const name = hookCallName(current);
    if (name) found.push(name);
    for (const child of children(current)) visit(child);
  };
  visit(node);
  return found;
}

/** A statement that leaves the function on every path it takes. */
function exitsUnconditionally(statement) {
  return statement.type === 'ReturnStatement' || statement.type === 'ThrowStatement';
}

/** Whether a node contains a return or throw on any path. */
export function containsExit(node) {
  if (!node) return false;
  if (exitsUnconditionally(node)) return true;
  if (node.type === 'BlockStatement') return node.body.some(containsExit);
  if (node.type === 'IfStatement') {
    return containsExit(node.consequent) || (node.alternate ? containsExit(node.alternate) : false);
  }
  return false;
}

/**
 * Whether this statement may return before the statements that follow it run.
 *
 * `if (!isOpen) return null;` is the common shape. A plain call, an assignment
 * or a `useEffect` is not, and neither is an `if` whose branches all fall
 * through.
 */
export function mayExitEarly(statement) {
  if (exitsUnconditionally(statement)) return true;
  if (statement.type === 'IfStatement') {
    return containsExit(statement.consequent) || (statement.alternate ? containsExit(statement.alternate) : false);
  }
  return false;
}

/**
 * Problems in one component body: a hook after an early exit, or a hook inside
 * a branch that does not always run.
 *
 * The statements are walked in order, and `sawExit` latches: once a statement
 * can return, every later hook is unreachable on some render.
 */
export function checkComponentBody(body) {
  const problems = [];
  let sawExit = false;

  for (const statement of body) {
    if (sawExit) {
      const hooks = hooksIn(statement);
      if (hooks.length > 0) {
        problems.push({ kind: 'after-exit', hooks });
      }
    }
    if (mayExitEarly(statement)) sawExit = true;
  }

  // A hook is only a problem when the branch it sits in may not run. The left
  // side of `a || hook()` always runs, so it inherits the parent's state; the
  // right side is conditional. `hook() || a` is fine; `a && hook()` is not.
  for (const statement of body) {
    for (const problem of conditionalHooks(statement, false)) problems.push(problem);
  }

  return problems;
}

/** Hooks under a branch that may be skipped, relative to `node`. */
function conditionalHooks(node, conditional) {
  if (!node) return [];
  const name = hookCallName(node);
  if (name && conditional) return [{ kind: 'conditional', hooks: [name] }];
  // A nested function owns its hooks; a `useState` inside a `map` callback is
  // a bug of its own, but not this component's call order.
  if (
    node.type === 'FunctionDeclaration'
    || node.type === 'FunctionExpression'
    || node.type === 'ArrowFunctionExpression'
  ) {
    return [];
  }

  const problems = [];
  const guarded = (child, childConditional) => {
    problems.push(...conditionalHooks(child, conditional || childConditional));
  };

  switch (node.type) {
    case 'IfStatement':
      guarded(node.test, false);
      guarded(node.consequent, true);
      guarded(node.alternate, true);
      return problems;
    case 'ConditionalExpression':
      guarded(node.test, false);
      guarded(node.consequent, true);
      guarded(node.alternate, true);
      return problems;
    case 'LogicalExpression':
      // Only the right operand depends on the left one.
      guarded(node.left, false);
      guarded(node.right, true);
      return problems;
    case 'SwitchStatement':
      guarded(node.discriminant, false);
      for (const branch of node.cases ?? []) guarded(branch, true);
      return problems;
    case 'ForStatement':
      guarded(node.init, false);
      guarded(node.test, false);
      guarded(node.update, false);
      guarded(node.body, true);
      return problems;
    case 'ForOfStatement':
    case 'ForInStatement':
      guarded(node.right, false);
      guarded(node.body, true);
      return problems;
    case 'WhileStatement':
    case 'DoWhileStatement':
      guarded(node.test, false);
      guarded(node.body, true);
      return problems;
    case 'TryStatement':
      // The block always enters; a handler or a finalizer may not.
      guarded(node.block, false);
      guarded(node.handler, true);
      guarded(node.finalizer, true);
      return problems;
    default:
      for (const child of children(node)) guarded(child, false);
      return problems;
  }
}

/**
 * Components in a file: functions whose body produces JSX.
 *
 * A component that returns JSX from an expression body (`const A = () => <div/>`)
 * is counted but cannot break hook order, because it has no statement sequence
 * and therefore no early return. `analyzeHooks` reports the two counts
 * separately so the caller can say exactly what it checked.
 */
export function countComponents(source, { parse, file = 'source.tsx' } = {}) {
  return componentsIn(parse(source, { file })).length;
}

/** Components in a parsed file, each with its function node and parent. */
function componentsIn(ast) {
  const components = [];
  const visit = (node, parent) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, parent);
      return;
    }
    if (
      node.type === 'FunctionDeclaration'
      || node.type === 'FunctionExpression'
      || node.type === 'ArrowFunctionExpression'
    ) {
      if (returnsJsx(node.body)) components.push({ fn: node, parent });
    }
    for (const child of children(node)) visit(child, node);
  };
  visit(ast, null);
  return components;
}

/** Component names from a name node, including `React.memo(function X() {})`. */
function functionName(fn, parent) {
  if (fn.id?.name) return fn.id.name;
  if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name;
  if (
    parent?.type === 'CallExpression'
    && parent.callee?.type === 'Identifier'
    && (parent.callee.name === 'memo' || parent.callee.name === 'forwardRef')
  ) {
    const inner = (parent.arguments ?? []).find(argument => argument?.id?.name);
    if (inner) return inner.id.name;
  }
  return '(anonymous)';
}

/**
 * Line of a node, from the offsets the parser reports.
 *
 * `parseAst` returns `start`/`end` offsets and no `loc`, so the lines are
 * computed once per file from the source it came from.
 */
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
 * Problems in one source file, with the line of each component.
 *
 * `parse` is injected so a test can reuse the same walk with a stub, but the
 * real caller passes Vite's `parseAst`.
 */
export function checkHooks(source, { parse, file = 'source.tsx' } = {}) {
  const { problems } = analyzeHooks(source, { parse, file });
  return problems;
}

/**
 * Problems plus the number of components inspected, in one parse.
 *
 * The second number is what the CLI prints and what its test asserts: a scan
 * that inspects nothing must not report success.
 */
export function analyzeHooks(source, { parse, file = 'source.tsx' } = {}) {
  const problems = [];
  let ast;
  try {
    ast = parse(source, { file });
  } catch (error) {
    return { problems: [{ file, line: 0, kind: 'parse', hooks: [], message: error.message }], inspected: 0 };
  }
  const lineStarts = computeLineStarts(source);
  let inspected = 0;

  for (const { fn, parent } of componentsIn(ast)) {
    // An expression body has no statement sequence, so no early return.
    if (fn.body?.type !== 'BlockStatement') continue;
    inspected += 1;
    const name = functionName(fn, parent);
    for (const problem of checkComponentBody(fn.body.body)) {
      problems.push({ file, line: lineOf(fn.start, lineStarts), component: name, ...problem });
    }
  }

  return { problems, inspected };
}
