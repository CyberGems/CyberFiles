# Development notes

## React hook lint guard

Status: **pending, blocked upstream.**

The suite standard is ESLint with the classic `react-hooks` rules
(`rules-of-hooks` as an error, `exhaustive-deps` as a warning). This project
cannot adopt it yet:

- The project depends on TypeScript 7, the native port.
- `typescript-eslint` currently requires TypeScript `<6.1` as a peer.
- Installing with `--legacy-peer-deps` succeeds, but the parser refuses to run
  with TS 7, so the guard cannot execute.

Revisit when this project moves to a supported TypeScript line, or when
`typescript-eslint` adds TS 7 support. Until then, keep hook order correct by
review: hooks must run unconditionally at the top of a component, before any
early return.

`npm run lint` (tsc) still catches type errors, but it does not catch
hook-order mistakes.
