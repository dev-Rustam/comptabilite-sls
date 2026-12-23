import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts'],
    setupFiles: ['test/souffler.ts'],
    // la v1 lit la date du jour à l'heure locale : on fixe le fuseau de l'utilisateur
    env: { TZ: 'Europe/Paris' },
    testTimeout: 60_000,
    // charger les scripts de la v1 dans une page simulée peut être lent sur une machine chargée
    hookTimeout: 60_000,
  },
});
