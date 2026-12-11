/**
 * One pass over the Tauri boundary.
 *
 * Three guards grew separately: command names, payload keys and payload value
 * shapes. Each opened the same files and walked the same tree, and a reviewer
 * read three lines to learn one thing. This collects the sources once and runs
 * every check against them.
 *
 * The checks themselves stay where they are (`commandNames.mjs`,
 * `commandArguments.mjs`, `recoveryCommands.mjs`): this module only decides
 * what is read and how the result reads.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  allInvokedCommands,
  checkCommandNames,
  registeredCommands,
  uninvokedCommands,
} from './commandNames.mjs';
import {
  checkCommandArguments,
  countVariablePayloads,
  inlineInvokePayloads,
  shapeCoverage,
} from './commandArguments.mjs';
import { RECOVERY_COMMANDS, checkRecoveryCommands } from './recoveryCommands.mjs';
import { checkEventNames, frontendListenedEvents, rustEmittedEvents, unheardEvents } from './eventNames.mjs';
import { RESPONSE_STRUCTS, checkResponseFields } from './responseFields.mjs';

/** Every frontend source the guards look at, tests excluded. */
export function readFrontendSources(root, readFile = readFileSync, readDirectory = readdirSync, stat = statSync) {
  const walk = (directory, collected = []) => {
    for (const entry of readDirectory(directory)) {
      const full = path.join(directory, entry);
      if (stat(full).isDirectory()) walk(full, collected);
      else if (/\.(ts|tsx)$/.test(full) && !/\.test\./.test(full)) collected.push(full);
    }
    return collected;
  };

  return walk(path.join(root, 'src')).map(file => ({
    file: path.relative(root, file).split(path.sep).join('/'),
    source: readFile(file, 'utf8'),
  }));
}

/** Every Rust source, which is where the handler and the signatures live. */
export function readRustSources(root, readFile = readFileSync, readDirectory = readdirSync) {
  return readDirectory(path.join(root, 'src-tauri/src'))
    .filter(file => file.endsWith('.rs'))
    .map(file => readFile(path.join(root, 'src-tauri/src', file), 'utf8'));
}

/**
 * Runs every Tauri check over the sources and returns the problems plus the
 * numbers a reviewer needs to judge the coverage.
 *
 * The sources are parameters so the whole thing can be tested with strings,
 * which is how the individual checks are tested already.
 */
export function checkTauriContract({ frontend, rust, recovery }) {
  // `rust` is the list of Rust sources. The individual checks take that list,
  // except `checkRecoveryCommands`, which was written against the concatenated
  // text because it only looks at the handler block.
  const rustText = rust.join('\n');
  const problems = [
    ...checkCommandNames(frontend, rustText),
    ...checkCommandArguments(frontend, rust),
    ...checkEventNames(frontend, rust),
    ...checkResponseFields(frontend, rust),
  ];
  // The recovery check takes the module that owns the calls, because it reads
  // the exact invoke sites rather than the whole tree.
  if (recovery !== undefined) {
    const moduleSource = recovery
      || frontend.find(entry => entry.file === 'src/utils/recoverySnapshot.ts')?.source
      || '';
    problems.push(...checkRecoveryCommands(moduleSource, rustText));
  }

  const registered = registeredCommands(rustText) ?? [];
  const invoked = allInvokedCommands(frontend);
  const shapes = shapeCoverage(frontend, rust);

  return {
    problems,
    summary: {
      invoked: invoked.size,
      registered: registered.length,
      uninvoked: uninvokedCommands(registered, frontend),
      inlinePayloads: inlineInvokePayloads(frontend).length,
      unreadablePayloads: countVariablePayloads(frontend),
      shapesCompared: shapes.compared,
      shapesSkipped: shapes.skipped,
      recoveryCommands: RECOVERY_COMMANDS.length,
      eventsEmitted: rustEmittedEvents(rust).length,
      eventsListened: frontendListenedEvents(frontend).length,
      eventsUnheard: unheardEvents(frontend, rust),
      responseStructs: RESPONSE_STRUCTS.length,
    },
  };
}
