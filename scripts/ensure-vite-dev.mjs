#!/usr/bin/env node
/**
 * Start the Vite server Tauri expects, or reuse the one already running.
 *
 * Tauri runs this as its before-dev command. The port is fixed, so a leftover
 * server from an earlier session is normal and should be reused; a different
 * application on the same port must not be borrowed.
 *
 * The classification lives in `viteDev.mjs` so it can be tested; this file
 * talks to the network and spawns the process.
 */
import net from 'node:net';
import { spawn } from 'node:child_process';
import { classifyPortState, isCyberFilesVitePage, viteLaunchCommand } from './viteDev.mjs';

const host = '127.0.0.1';
const port = 1421;
const devUrl = `http://${host}:${port}`;

function isPortInUse() {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function isCyberFilesViteServer() {
  try {
    const response = await fetch(devUrl, { signal: AbortSignal.timeout(2_000) });
    const html = await response.text();
    return isCyberFilesVitePage(html, response.ok);
  } catch {
    return false;
  }
}

const inUse = await isPortInUse();
const state = classifyPortState({
  inUse,
  pageLooksLikeCyberFiles: inUse ? await isCyberFilesViteServer() : false,
});

if (state === 'foreign') {
  console.error(`Port ${port} is already in use by another application. CyberFiles will not reuse that server.`);
  process.exit(1);
}

if (state === 'ours') {
  console.log(`CyberFiles Vite is already available on ${devUrl}; reusing it for Tauri.`);
  // Tauri owns this helper process, not the pre-existing Vite process. Keep the
  // helper alive until Tauri closes so it can cleanly manage the desktop session.
  setInterval(() => {}, 60_000);
} else {
  const { command, args } = viteLaunchCommand({});
  const vite = spawn(command, args, {
    cwd: process.cwd(),
    stdio: 'inherit',
  });

  vite.once('error', error => {
    console.error('Unable to start the Vite development server:', error.message);
    process.exitCode = 1;
  });

  const stop = () => vite.kill();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  vite.once('exit', code => process.exit(code ?? 0));
}
