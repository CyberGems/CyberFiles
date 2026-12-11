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

What it does not do: `exhaustive-deps` is not checked, and a hook inside a
callback is attributed to the callback rather than to the component.

Revisit the ESLint adoption when this project moves to a supported TypeScript
line, or when `typescript-eslint` adds TS 7 support. `npm run lint` (tsc) still
catches type errors; it does not catch hook-order mistakes.
