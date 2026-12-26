# Development notes

## React hook lint guard

Status: **ESLint and Biome cannot replace the project guards yet; `npm run lint` runs the guards.**

The suite standard is ESLint with the classic `react-hooks` rules
(`rules-of-hooks` as an error, `exhaustive-deps` as a warning). This project
cannot adopt it yet:

- The project depends on TypeScript 7, the native port.
- `typescript-eslint` currently requires TypeScript `<6.1` as a peer.
- Installing with `--legacy-peer-deps` succeeds, but the parser refuses to run
  with TS 7, so the guard cannot execute.
- Biome's `useExhaustiveDependencies` parses the tree but rejects the
  field-level dependency lists this app relies on (for example `item?.id`
  covering reads of `item`), reporting 131 errors on the current code.

Because nothing else caught the class of bug, `scripts/check-react-hooks.mjs`
now covers the ordering half of `rules-of-hooks` with the parser Vite already
ships. It fails when a component calls a hook after a statement that can return
early, or inside a branch that may not run. It runs in `smoke.mjs`, in CI as its
own step, in `npm test` (`scripts/reactHooks.test.mjs`) and in `npm run lint`.

## Hook dependency arrays

`scripts/check-hook-dependencies.mjs` covers a reduced version of
`exhaustive-deps`: it fails when a hook reads a component value its callback's
array does not list.

It is a ratchet. `DEPENDENCY_EXCEPTIONS` in the script is the current baseline,
one entry with its reason; a new finding fails the build, and fixing one means
deleting its entry. The list shrank from nine to one that way, and a test pins
the set so neither direction drifts silently.

The single remaining exception is the boot recovery check in `App.tsx`. It
compares a recovered snapshot against the session the first render would have
restored, on purpose: re-running it when the session changes would compare
against a newer baseline and could clear a recovery.

The eight that were fixed in the same round:

- The two search callbacks in `App.tsx` read `t` without listing it.
- The global keyboard handler read `activeTabIndex`, `pendingNetworkAuth` and
  `pendingMapNetworkDrive` without listing them, so it could fire while a modal
  was open.
- The recovery snapshot writer read the live tabs for `filterQuery`, which the
  serialized key does not carry.
- The breadcrumb effect read two location booleans derived from the path.
- The folder list scroll effect read `rowStride`.
- Two `FindFilesModal` and `FilePane` reads now go through refs, because
  listing the value would re-run the effect per keystroke or per render.

The check is deliberately narrower than ESLint's rule:

- A dependency on a narrower path (`t.closeWindow.closeFailed`) covers `t`.
- `t` and `language` come from the same hook, so either covers the other.
- A call that wraps the value covers it: `JSON.stringify(snapshot)` is how this
  app keys an effect on content rather than on object identity.
- State setters, `useRef` and `useCallback` results, and plain local functions
  are treated as stable.
- Only values declared in the component count; module imports never do.

What it does not do: a hook inside a callback is attributed to the callback
rather than to the component, and it does not check that every listed
dependency is used (the other half of `exhaustive-deps`).

Revisit the ESLint adoption when this project moves to a supported TypeScript
line, or when `typescript-eslint` adds TS 7 support. `npm run lint` runs
`tsc --noEmit` together with the hook-order, dependency and explicit-`any`
guards, so a hook mistake fails the same command as a type error.

## Explicit `any` guard

`tsconfig.json` enables `strict`, `noUnusedLocals` and `noUnusedParameters`,
but none of those reject an explicit `any`: a parameter annotation, cast or
generic argument written as `any` still compiles and turns off checking for
every value that flows through it. `tsc` has no flag to ban it, and ESLint
remains blocked on TypeScript 7.

`scripts/check-explicit-any.mjs` walks the AST that Vite already ships and
fails on every `any` type keyword under `src/`. Comments, strings and property
or member names such as `.any` are not types and do not trigger it. The rule
lives in `scripts/explicitAny.mjs`, with tests in `scripts/explicitAny.test.mjs`.

Run it with `npm run check:any`. It also runs as part of `npm run lint`,
`npm run check`, the CI validate job and `scripts/smoke.mjs`. Prefer a concrete type, a generic
parameter, or `unknown` plus a narrowing guard instead of an explicit `any`.

## TypeScript unused checks

`tsconfig.json` enables `noUnusedLocals` and `noUnusedParameters`, so
`npm run lint` rejects unused imports, locals and parameters. A leading
underscore marks a parameter that is intentionally unused. These checks run in
the same `npm run lint` command as the type check and the hook rules above.
