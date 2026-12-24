import './build-ar-core.mjs';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// A separate bundle also works without the React chapter and reward UI.
await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['src/ar-raccoon.ts'],
  outfile: 'public/demo/ar-raccoon.js',
  bundle: true, minify: true, format: 'iife', globalName: 'ParkRaccoon',
  target: 'es2020', legalComments: 'inline',
});
