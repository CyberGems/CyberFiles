/**
 * Decides how the unit test runner starts tsx.
 *
 * Kept out of `run-unit-tests.mjs` so the parts that matter are testable:
 * the runner must execute from the checkout's physical path, because tsx
 * matches imported files against the tsconfig include patterns. When a
 * repository is opened through a junction, Node resolves imports to the
 * physical path while tsx finds the tsconfig on the junction path, so the
 * config looks inapplicable and the classic JSX transform is used instead of
 * the configured `react-jsx` one.
 */

/** The spawn arguments for the unit test run. */
export function unitTestSpawnPlan(realRoot, execPath = process.execPath) {
  return {
    command: execPath,
    args: [
      `${realRoot}/node_modules/tsx/dist/cli.mjs`,
      '--test',
      'src/**/*.test.ts',
    ],
    options: {
      cwd: realRoot,
      stdio: 'inherit',
      shell: false,
    },
  };
}
