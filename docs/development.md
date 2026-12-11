# Development notes

## React hook lint guard

Status: **ESLint still blocked upstream, covered by a project guard instead.**

The suite standard is ESLint with the classic `react-hooks` rules
(`rules-of-hooks` as an error, `exhaustive-deps` as a warning). This project
cannot adopt it yet:

- The project depends on TypeScript 7, the native port.
- `typescript-eslint` currently requires TypeScript `<6.1` as a peer.
- Installing with `--legacy-peer-deps` succeeds, but the parser refuses to run
  with TS 7, so the guard cannot execute.

Because nothing else caught the class of bug, `scripts/check-react-hooks.mjs`
now covers the ordering half of `rules-of-hooks` with the parser Vite already
ships. It fails when a component calls a hook after a statement that can return
early, or inside a branch that may not run. It runs in `smoke.mjs`, in CI as its
own step and in `npm test` (`scripts/reactHooks.test.mjs`).

## Hook dependency arrays

`scripts/check-hook-dependencies.mjs` covers a reduced version of
`exhaustive-deps`: it reports a hook whose callback reads a component value the
array does not list. It runs in report mode and never fails the build, because
fixing a stale closure changes when an effect re-runs, which is behavior, and
each site needs its own review.

The known sites, 9 of 499 arrays, are pinned in
`scripts/reactHookDependencies.test.mjs`:

| Site | Kind | Reads |
| --- | --- | --- |
| `App.tsx:2486` | state | `initialSessionSnapshot` |
| `App.tsx:2501` | state | tabs, pane and session snapshot |
| `App.tsx:3807` | derived | `childrenByParent` |
| `App.tsx:4811`, `4826` | state | `t` |
| `App.tsx:7628` | state | `activeTabIndex`, two pending modals |
| `FilePane.tsx:2247` | derived | `focusedVirtualOffset`, `rowStride` |
| `FilePane.tsx:2842` | derived | `isNetworkLocation`, `isRecentLocation` |
| `FindFilesModal.tsx:233` | state | `isRealFolder`, `query` |

`state` means the callback reads something that changes and can act on a stale
copy; the global keyboard handler at `App.tsx:7628` is the clearest case, since
it can fire while a modal flag it read is out of date. `derived` means a local
computed from other values, where the fix is to list its inputs.

The check is deliberately narrower than ESLint's rule:

- A dependency on a narrower path (`t.closeWindow.closeFailed`) covers `t`.
- `t` and `language` come from the same hook, so either covers the other.
- State setters, `useRef` and `useCallback` results, and plain local functions
  are treated as stable.
- Only values declared in the component count; module imports never do.

What it does not do: a hook inside a callback is attributed to the callback
rather than to the component, and it does not check that every listed
dependency is used (the other half of `exhaustive-deps`).

Revisit the ESLint adoption when this project moves to a supported TypeScript
line, or when `typescript-eslint` adds TS 7 support. `npm run lint` (tsc) still
catches type errors; it does not catch hook-order or dependency mistakes.
