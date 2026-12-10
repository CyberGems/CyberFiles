import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPortState, isCyberFilesVitePage, viteLaunchCommand } from './viteDev.mjs';

const ourPage = [
  '<meta name="application-name" content="CyberFiles" />',
  '<script type="module" src="/@vite/client"></script>',
].join('\n');

test('recognises the CyberFiles Vite page', () => {
  assert.equal(isCyberFilesVitePage(ourPage, true), true);
});

test('an unrelated page on the port is not ours', () => {
  assert.equal(isCyberFilesVitePage('<html><body>Another app</body></html>', true), false);
  // A page with one marker but not the other is not enough.
  assert.equal(isCyberFilesVitePage('<meta name="application-name" content="CyberFiles" />', true), false);
  assert.equal(isCyberFilesVitePage('<script src="/@vite/client"></script>', true), false);
});

test('a non-200 answer is never ours even if the body matches', () => {
  assert.equal(isCyberFilesVitePage(ourPage, false), false);
});

test('a non-string body is not ours', () => {
  assert.equal(isCyberFilesVitePage(undefined, true), false);
});

test('classifies a free port, our server and a stranger', () => {
  assert.equal(classifyPortState({ inUse: false, pageLooksLikeCyberFiles: false }), 'free');
  assert.equal(classifyPortState({ inUse: true, pageLooksLikeCyberFiles: true }), 'ours');
  assert.equal(classifyPortState({ inUse: true, pageLooksLikeCyberFiles: false }), 'foreign');
  // A page that looks like ours cannot make a free port busy.
  assert.equal(classifyPortState({ inUse: false, pageLooksLikeCyberFiles: true }), 'free');
});

test('launches Vite through node when npm provided the CLI path', () => {
  const launch = viteLaunchCommand({
    npmExecpath: 'C:\\npm\\bin\\npm-cli.js',
    execPath: 'C:\\node\\node.exe',
    platform: 'win32',
  });
  assert.equal(launch.command, 'C:\\node\\node.exe');
  assert.deepEqual(launch.args, ['C:\\npm\\bin\\npm-cli.js', 'run', 'dev:vite-internal']);
});

test('falls back to cmd on Windows without an npm CLI path', () => {
  const launch = viteLaunchCommand({
    npmExecpath: undefined,
    platform: 'win32',
    comSpec: 'C:\\WINDOWS\\system32\\cmd.exe',
  });
  assert.equal(launch.command, 'C:\\WINDOWS\\system32\\cmd.exe');
  assert.deepEqual(launch.args, ['/d', '/c', 'npm.cmd run dev:vite-internal']);
});

test('falls back to npm directly on other platforms', () => {
  const launch = viteLaunchCommand({ npmExecpath: undefined, platform: 'linux' });
  assert.equal(launch.command, 'npm');
  assert.deepEqual(launch.args, ['run', 'dev:vite-internal']);
});

test('an omitted key reads the environment instead of meaning "absent"', () => {
  const previous = process.env.npm_execpath;
  try {
    process.env.npm_execpath = 'C:\\npm\\bin\\npm-cli.js';
    const launch = viteLaunchCommand({ execPath: 'C:\\node\\node.exe', platform: 'win32' });
    assert.equal(launch.command, 'C:\\node\\node.exe');
    assert.deepEqual(launch.args, ['C:\\npm\\bin\\npm-cli.js', 'run', 'dev:vite-internal']);
  } finally {
    if (previous === undefined) delete process.env.npm_execpath;
    else process.env.npm_execpath = previous;
  }
});
