// Remet à zéro ce qui sert aux parcours de bout en bout (Playwright), et rien
// d'autre : le schéma PostgreSQL « parcours », la base Redis n° 13 et le
// dossier des fichiers des parcours. Chaque passage repart ainsi d'une base
// vide (l'application limite par exemple le nombre de sociétés et de créations
// de compte : sans cela, les passages finiraient par se gêner).
//
// Lancé par Playwright juste avant l'API des parcours (apps/web/playwright.config.ts).
// Par sécurité, le script refuse de tourner si les adresses reçues ne sont pas
// celles des parcours : il ne peut donc vider ni une base de développement ni
// une installation.
import { rm } from 'node:fs/promises';
import path from 'node:path';
import prismaClient from '@prisma/client';
import Redis from 'ioredis';

const SCHEMA = 'parcours';
const BASE_REDIS = '/13';
const DOSSIER = 'ma-compta-parcours';

const dire = (texte) => process.stdout.write(texte + '\n');

function refuser(message) {
  process.stderr.write(`table-rase-parcours : ${message}\n`);
  process.exit(1);
}

const base = new URL(process.env.DATABASE_URL ?? 'postgresql://manquante');
const redis = new URL(process.env.REDIS_URL ?? 'redis://manquante');
const dossier = process.env.COMPTA_DATA ?? '';

if (base.searchParams.get('schema') !== SCHEMA) {
  refuser(`DATABASE_URL doit désigner le schéma « ${SCHEMA} » (…?schema=${SCHEMA}).`);
}
if (redis.pathname !== BASE_REDIS) {
  refuser(`REDIS_URL doit désigner la base n° ${BASE_REDIS.slice(1)} (…${BASE_REDIS}).`);
}
if (path.basename(dossier) !== DOSSIER) {
  refuser(`COMPTA_DATA doit être un dossier nommé « ${DOSSIER} ».`);
}

const client = new prismaClient.PrismaClient({ datasources: { db: { url: base.toString() } } });
try {
  await client.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
} finally {
  await client.$disconnect();
}

const memoire = new Redis(redis.toString(), { maxRetriesPerRequest: 2 });
try {
  await memoire.flushdb();
} finally {
  memoire.disconnect();
}

await rm(dossier, { recursive: true, force: true });

dire('Parcours : base, mémoire et fichiers remis à zéro.');
