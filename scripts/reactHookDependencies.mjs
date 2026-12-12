/**
 * Reports hooks whose dependency array omits a value the callback reads.
 *
 * This is the second half of React's `react-hooks` rules, after the call-order
 * check in `reactHooks.mjs`. A `useEffect` that reads `pendingAuth` but lists
 * only `[isOpen]` keeps running the copy of `pendingAuth` from the render that
 * created it: the stale-closure bug, silent and very hard to reproduce.
 *
 * Scope: this is a reduced version of `exhaustive-deps`, tuned to this codebase
 * so it reports few enough findings to act on:
 *
 * - Only "the whole value is absent" counts. This app deliberately depends on
 *   narrow paths (`t.closeWindow.closeFailed`), which keeps callbacks stable
 *   until that one message changes. Demanding the whole `t` would undo that.
 * - `t` and `language` both come from `useLanguage()`, so listing either one
 *   covers the other.
 * - State setters, `useRef` results, `useCallback` results and plain local
 *   functions are stable enough that the original ESLint rule does not report
 *   them, and neither does this one.
 * - Bindings introduced inside the callback (params of nested functions, loop
 *   variables, `catch` params, local `const`) are not free references.
 *
 * Every finding is therefore a value from the component scope, read by the
 * callback and absent from the array.
 */

import { SAME_SOURCE as SAME_SOURCE_VALUES, coversReference } from './dependencyCoverage.mjs';

const DEPENDENCY_HOOKS = new Set(['useEffect', 'useLayoutEffect', 'useMemo', 'useCallback', 'useImperativeHandle']);

export { DEPENDENCY_HOOKS };

/** Hook names that produce a stable value, from `useState`, `useRef` and friends. */
const STABLE_HOOKS = new Set(['useState', 'useReducer', 'useRef', 'useCallback']);

/**
 * The hook a call names, or null when it is not one of the dependency hooks.
 *
 * `React.useMemo(...)` is the same hook as `useMemo(...)`. FilePane.tsx writes
 * 23 calls that way, and a check that only knew the bare name returned null for
 * all of them: a dependency dropped from one of those arrays went unreported.
 * Returned by `finding.hook`, so a report names the hook the file wrote.
 */
export function hookName(callee) {
  if (callee.type === 'Identifier') return callee.name;
  if (callee.type !== 'MemberExpression' || callee.computed) return null;
  if (callee.object.type !== 'Identifier' || callee.object.name !== 'React') return null;
  if (callee.property.type !== 'Identifier') return null;
  return callee.property.name;
}

/** Values returned together by `useLanguage()`, so one covers the other. */
const SAME_SOURCE = SAME_SOURCE_VALUES;

function childrenOf(node) {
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

/** Every name a pattern binds: `a`, `{ a, b: c }`, `[x]`, `...rest`. */
export function patternNames(pattern, out = []) {
  if (!pattern) return out;
  switch (pattern.type) {
    case 'Identifier':
      out.push(pattern.name);
      break;
    case 'ObjectPattern':
      for (const property of pattern.properties) {
        patternNames(property.type === 'RestElement' ? property.argument : property.value, out);
      }
      break;
    case 'ArrayPattern':
      for (const element of pattern.elements) patternNames(element, out);
      break;
    case 'RestElement':
      patternNames(pattern.argument, out);
      break;
    case 'AssignmentPattern':
      patternNames(pattern.left, out);
      break;
    case 'TSParameterProperty':
      patternNames(pattern.parameter, out);
      break;
    default:
      break;
  }
  return out;
}

/** Names bound anywhere in a function's own scope, without entering nested functions. */
function componentScope(fn) {
  const names = new Set();
  for (const param of fn.params ?? []) for (const name of patternNames(param)) names.add(name);

  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const isFunction = node.type === 'FunctionDeclaration'
      || node.type === 'FunctionExpression'
      || node.type === 'ArrowFunctionExpression';
    if (node !== fn && isFunction) {
      // A nested function name is visible outside it; its body is not.
      if (node.type === 'FunctionDeclaration' && node.id) names.add(node.id.name);
      return;
    }
    if (node.type === 'VariableDeclarator') for (const name of patternNames(node.id)) names.add(name);
    if (node.type === 'CatchClause' && node.param) for (const name of patternNames(node.param)) names.add(name);
    for (const child of childrenOf(node)) visit(child);
  };
  visit(fn.body);
  return names;
}

/** Values a component may read without listing: setters, refs and local helpers. */
function stableValues(fn) {
  const stable = new Set();
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node.type === 'VariableDeclarator') {
      let hook = null;
      if (node.init?.type === 'CallExpression') {
        const callee = node.init.callee;
        if (callee.type === 'Identifier') hook = callee.name;
        else if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier') hook = callee.property.name;
      }
      if (hook && STABLE_HOOKS.has(hook)) {
        if (node.id.type === 'Identifier') {
          // `useRef` and `useCallback` results are the stable value itself.
          stable.add(node.id.name);
        } else if (node.id.type === 'ArrayPattern' && (hook === 'useState' || hook === 'useReducer')) {
          // Only the setter is stable; the state value is not.
          const setter = node.id.elements[1];
          if (setter?.type === 'Identifier') stable.add(setter.name);
        }
      }
      // A function declared inline is recreated every render, but listing it
      // would re-run the effect on every render. ESLint treats this as a
      // separate, performance-only finding; this check stays quiet on it.
      if (node.id.type === 'Identifier'
        && (node.init?.type === 'ArrowFunctionExpression' || node.init?.type === 'FunctionExpression')) {
        stable.add(node.id.name);
      }
      // A literal array or object is a fresh value each render, but its contents
      // are fixed: no dependency can make it older. HeaderBar declares the
      // overflow order that way, and asking for it in the array would only
      // re-run the callback on every render.
      if (node.id.type === 'Identifier'
        && (node.init?.type === 'ArrayExpression' || node.init?.type === 'ObjectExpression')) {
        stable.add(node.id.name);
      }
    }
    if (node.type === 'FunctionDeclaration' && node.id) stable.add(node.id.name);
    for (const child of childrenOf(node)) visit(child);
  };
  visit(fn.body);
  return stable;
}

/**
 * Free references in a callback, as `{ root, chain }`.
 *
 * `stack[0].gap` yields `{ root: 'stack', chain: 'stack[0].gap' }`. A member
 * expression contributes its root only: the property name is not a variable.
 */
export function freeReferences(callback, source) {
  const refs = [];
  const isBound = (name, scopes) => scopes.some(scope => scope.has(name));

  // The callback's own `const` and `catch` bindings. Without them, a local read
  // by a nested arrow (`local` below) would look like an outer value.
  const ownScope = new Set();
  for (const param of callback.params ?? []) for (const name of patternNames(param)) ownScope.add(name);
  ownScope.add('arguments');

  const visit = (node, scopes) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(child => visit(child, scopes));
      return;
    }
    // A local declaration binds its name for the whole block, and is not a
    // reference to anything outside. Still visit the initializer.
    if (node.type === 'VariableDeclarator') {
      for (const name of patternNames(node.id)) {
        (scopes[scopes.length - 1] ?? ownScope).add(name);
      }
      visit(node.init, scopes);
      return;
    }
    if (node.type === 'CatchClause') {
      const catchScope = new Set();
      if (node.param) for (const name of patternNames(node.param)) catchScope.add(name);
      visit(node.body, [...scopes, catchScope]);
      return;
    }
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const inner = new Set();
      for (const param of node.params ?? []) for (const name of patternNames(param)) inner.add(name);
      if (node.type === 'FunctionDeclaration' && node.id) inner.add(node.id.name);
      inner.add('arguments');
      // Names declared anywhere in the nested function shadow the outer ones.
      const collect = current => {
        if (!current || typeof current !== 'object') return;
        if (Array.isArray(current)) {
          current.forEach(collect);
          return;
        }
        if (current !== node && (current.type === 'FunctionDeclaration'
          || current.type === 'FunctionExpression'
          || current.type === 'ArrowFunctionExpression')) return;
        if (current.type === 'VariableDeclarator') for (const name of patternNames(current.id)) inner.add(name);
        if (current.type === 'CatchClause' && current.param) for (const name of patternNames(current.param)) inner.add(name);
        for (const child of childrenOf(current)) collect(child);
      };
      collect(node.body);
      visit(node.body, [...scopes, inner]);
      return;
    }
    if (node.type === 'ForOfStatement' || node.type === 'ForInStatement') {
      visit(node.right, scopes);
      const loopScope = new Set();
      if (node.left.type === 'VariableDeclaration') {
        for (const declaration of node.left.declarations) for (const name of patternNames(declaration.id)) loopScope.add(name);
      } else {
        for (const name of patternNames(node.left)) loopScope.add(name);
      }
      visit(node.body, [...scopes, loopScope]);
      return;
    }
    // A type literal member (`{ automatic?: boolean }`) is not a reference.
    if (node.type === 'TSPropertySignature' || node.type === 'TSMethodSignature') return;
    if (node.type === 'MemberExpression') {
      let base = node;
      while (base.type === 'MemberExpression') base = base.object;
      if (base.type === 'Identifier' && !isBound(base.name, scopes)) {
        refs.push({ root: base.name, chain: source.slice(node.start, node.end).replace(/\?\./g, '.') });
      }
      visit(node.object, scopes);
      if (node.computed) visit(node.property, scopes);
      return;
    }
    if (node.type === 'Property' && !node.computed && node.shorthand === false) {
      visit(node.value, scopes);
      return;
    }
    if (node.type === 'Identifier' && !isBound(node.name, scopes)) {
      refs.push({ root: node.name, chain: node.name });
      return;
    }
    for (const child of childrenOf(node)) visit(child, scopes);
  };

  visit(callback.body, [ownScope]);
  return refs;
}

/**
 * Whether a dependency array covers a reference.
 *
 * The matching rule is shared with the smoke check in `dependencyCoverage.mjs`.
 * Only the root matters here: this guard asks whether the value is listed at
 * all, and any entry under `t` (`t.sidebar.desktop`) keeps the callback as
 * fresh as listing `t` would. The smoke check asks the narrower question, per
 * message, and both now read the same matching function.
 *
 * A dependency that wraps the value in a call also covers it: this app keys an
 * effect on `JSON.stringify(snapshot)` on purpose, so it re-runs when the
 * contents change and not when a `useMemo` hands back a fresh identical object.
 */
export function covers(dependency, reference) {
  return coversReference(dependency, reference);
}

/** Whether the array lists something that travels with this value. */
function fromSameSource(name, dependency) {
  const group = SAME_SOURCE.find(values => values.includes(name));
  if (!group) return false;
  return group.some(value => dependency === value || dependency.startsWith(value + '.'));
}

/**
 * Findings for one component: dependency arrays that omit a value the callback
 * reads.
 *
 * `source` is the file text, needed to print each dependency the way it was
 * written (`t.sidebar.thisPc`, not a rebuilt chain).
 */
export function dependencyFindings(fn, source) {
  const findings = [];
  const scoped = componentScope(fn);
  const stable = stableValues(fn);

  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const hook = node.type === 'CallExpression' ? hookName(node.callee) : null;
    if (hook !== null && DEPENDENCY_HOOKS.has(hook)) {
      const callback = node.arguments[0];
      const deps = node.arguments[1];
      // No array means "run every render", which cannot go stale. A non-array
      // second argument is not something this check can reason about.
      if (callback?.body && deps?.type === 'ArrayExpression') {
        const dependencies = deps.elements
          .map(element => element && source.slice(element.start, element.end).replace(/\?\./g, '.'))
          .filter(Boolean);
        const missing = new Set();
        for (const reference of freeReferences(callback, source)) {
          if (!scoped.has(reference.root)) continue;
          if (stable.has(reference.root)) continue;
          if (dependencies.some(dependency => covers(dependency, reference))) continue;
          if (dependencies.some(dependency => fromSameSource(reference.root, dependency))) continue;
          missing.add(reference.root);
        }
        if (missing.size > 0) {
          findings.push({
            hook,
            line: source.slice(0, node.start).split('\n').length,
            missing: [...missing].sort(),
            dependencies,
          });
        }
      }
    }
    for (const child of childrenOf(node)) visit(child);
  };

  if (fn.body?.type === 'BlockStatement') visit(fn.body);
  return findings;
}
