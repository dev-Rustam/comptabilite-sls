import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: {
      '@': path.join(__dirname, 'src'),
      // garde-fou de Next, sans objet hors de son serveur
      'server-only': path.join(__dirname, 'test/outils/server-only.ts'),
    },
  },
  test: {
    // les tests d'écran demandent jsdom en tête de fichier (`@vitest-environment jsdom`)
    environment: 'node',
    include: ['test/**/*.spec.{ts,tsx}', 'src/**/*.spec.{ts,tsx}'],
    setupFiles: ['./test/outils/preparation.ts'],
  },
});
