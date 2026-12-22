import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC compile les décorateurs de NestJS avec leurs métadonnées, comme `tsc`
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    globalSetup: ['./test/preparation.ts'],
    setupFiles: ['./test/environnement.ts'],
    // les tests partagent une même base : un fichier à la fois
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
