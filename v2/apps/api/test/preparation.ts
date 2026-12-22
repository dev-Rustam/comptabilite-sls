import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { TestProject } from 'vitest/node' with { 'resolution-mode': 'import' };

declare module 'vitest' {
  export interface ProvidedContext {
    /** Adresse de la base réservée à cette exécution des tests. */
    databaseUrl: string;
  }
}

const DOSSIER_API = join(__dirname, '..');

/** Lance la commande Prisma du dépôt (sans passer par `npx`). */
export function prisma(args: string[], databaseUrl: string): string {
  return execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), ...args], {
    cwd: DOSSIER_API,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

/**
 * Avant tous les tests : crée un schéma PostgreSQL vide rien que pour cette
 * exécution, y applique les migrations, puis le supprime à la fin. La base
 * indiquée par DATABASE_URL n'est donc jamais salie par les tests.
 */
export default function preparation(projet: TestProject): () => Promise<void> {
  const base = process.env.DATABASE_URL;
  if (!base) {
    throw new Error(
      'DATABASE_URL manque : les tests de l’API ont besoin de PostgreSQL et de Redis (voir v2/README.md).',
    );
  }
  if (!process.env.REDIS_URL) {
    throw new Error(
      'REDIS_URL manque : les tests de l’API ont besoin de Redis (voir v2/README.md).',
    );
  }
  const schema = `test_${randomBytes(6).toString('hex')}`;
  const url = new URL(base);
  url.searchParams.set('schema', schema);
  const databaseUrl = url.toString();

  prisma(['migrate', 'deploy'], databaseUrl);
  projet.provide('databaseUrl', databaseUrl);

  return async () => {
    const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
    try {
      await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await client.$disconnect();
    }
  };
}
