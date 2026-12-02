import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {defineConfig} from 'vite';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig(() => {
  return {
    define: { __APP_VERSION__: JSON.stringify(packageVersion) },
    plugins: [react(), tailwindcss()],
    build: {
      rolldownOptions: {
        input: {
          main: path.resolve(projectRoot, 'index.html'),
          tray: path.resolve(projectRoot, 'tray.html'),
          trayPin: path.resolve(projectRoot, 'tray-pin.html'),
        },
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'react-vendor',
                test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(projectRoot, '.'),
      },
    },
    server: {
      host: '127.0.0.1',
      port: 1421,
      strictPort: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify: file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true'
        ? null
        : {
            // Rust locks the development executable while Tauri recompiles it.
            // It is an output directory, not frontend source code.
            ignored: ['**/src-tauri/target/**'],
          },
    },
  };
});
