import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import {
  ADRESSE_API,
  ADRESSE_SITE,
  ENVIRONNEMENT_API,
  ENVIRONNEMENT_SITE,
} from './e2e/outils/environnement';

/**
 * Parcours de bout en bout : un vrai navigateur ouvre le site, qui parle à
 * l'API, qui parle à PostgreSQL et à Redis. Playwright lance lui-même l'API et
 * le site construits (`npm run build`), sur des ports à part.
 *
 * Il faut PostgreSQL et Redis (variables DATABASE_URL et REDIS_URL, voir
 * v2/README.md). Depuis le dossier v2 :  npm run e2e
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  // un seul navigateur à la fois : les parcours partagent le compte de l'administrateur
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: ADRESSE_SITE,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // un navigateur en français : les champs de date s'affichent jj/mm/aaaa, comme chez toi
        launchOptions: { env: { ...process.env, LANGUAGE: 'fr_FR' } },
      },
    },
  ],
  webServer: [
    {
      name: 'API',
      // chaque passage repart d'une base vide, créée avant le démarrage de l'API
      command:
        'node scripts/table-rase-parcours.mjs && npx prisma migrate deploy && node dist/main.js',
      cwd: path.join(__dirname, '..', 'api'),
      url: `${ADRESSE_API}/health`,
      env: ENVIRONNEMENT_API,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      name: 'Site',
      // le serveur autonome de Next, celui de l'image Docker
      command: 'node e2e/outils/site.mjs',
      cwd: __dirname,
      url: `${ADRESSE_SITE}/health`,
      env: ENVIRONNEMENT_SITE,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
