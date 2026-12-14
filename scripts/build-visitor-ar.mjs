import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Bundle both AR interactions together. The offline guide loads React only once.
await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['src/ar-visitor.tsx'],
  outfile: 'public/demo/ar-facts-motion.js',
  bundle: true, minify: true, format: 'iife', globalName: 'ParkFactsMotion',
  target: 'es2020', jsx: 'automatic', legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
});
