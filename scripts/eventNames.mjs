/**
 * Guards event names across the Tauri boundary.
 *
 * A command that is renamed fails loudly; an event that is renamed fails
 * silently: the window listening for `drives-changed` simply never hears it,
 * and the UI keeps showing stale state. Nothing at build time checks the
 * string.
 *
 * Three shapes exist in this app, and a naive scan gets two of them wrong:
 *
 * - `app.emit("name", payload)`: emitted to everyone.
 * - `app.emit_to(target, "name", payload)`: the event name is the *second*
 *   argument, not the first. Reading the first would report the window label as
 *   an event.
 * - `emit('name')` in the frontend: emitted by the app to itself. Those are
 *   valid and have no Rust counterpart.
 *
 * Listeners are read from `listen('name')` in the frontend.
 */

/** Event names Rust emits with `app.emit("name", ...)`. */
export function rustEmittedEvents(sources) {
  const names = [];
  for (const source of sources) {
    for (const match of source.matchAll(/\.emit\(\s*"([a-z0-9-]+)"/g)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
    // `emit_to(target, event, payload)`: the event is the second argument.
    for (const match of source.matchAll(/\.emit_to\(\s*"[^"]*"\s*,\s*"([a-z0-9-]+)"/g)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
  }
  return names;
}

/** Event names the frontend listens to. */
export function frontendListenedEvents(sources) {
  const names = [];
  for (const { source } of sources) {
    for (const match of source.matchAll(/\blisten(?:<[^>]*>)?\(\s*'([a-z0-9-]+)'/g)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
  }
  return names;
}

/**
 * Event names the frontend emits to itself.
 *
 * `emit('tray-quick-folders-updated')` in a component wakes another component's
 * listener. These look like backend events and are not, so a check that only
 * compared Rust emits with frontend listens would report them as missing.
 */
export function frontendEmittedEvents(sources) {
  const names = [];
  for (const { source } of sources) {
    for (const match of source.matchAll(/\bemit\(\s*'([a-z0-9-]+)'/g)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
  }
  return names;
}

/**
 * Events a frontend listens for that nothing emits, from either side.
 *
 * This is the failure that matters: a listener that never fires is dead code
 * pretending to work.
 */
export function checkEventNames(frontend, rust) {
  const problems = [];
  const listened = frontendListenedEvents(frontend);
  const emitted = new Set([...rustEmittedEvents(rust), ...frontendEmittedEvents(frontend)]);

  if (listened.length === 0) {
    problems.push('no listen calls were found: the scan is broken, not the app');
  }

  for (const name of listened) {
    if (!emitted.has(name)) {
      const listener = frontend.find(entry => entry.source.includes(`'${name}'`))?.file ?? 'the frontend';
      problems.push(`${listener} listens for \`${name}\`, which nothing emits`);
    }
  }

  return problems;
}

/**
 * Events emitted but never heard.
 *
 * Not an error: a Rust event may be consumed by a window that is not in `src`,
 * or be a leftover worth a look. Reported as a number so a reviewer can judge.
 */
export function unheardEvents(frontend, rust) {
  const listened = new Set(frontendListenedEvents(frontend));
  return [...rustEmittedEvents(rust), ...frontendEmittedEvents(frontend)].filter(name => !listened.has(name));
}
