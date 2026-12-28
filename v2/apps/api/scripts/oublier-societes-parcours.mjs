// Supprime des sociétés créées par les parcours de bout en bout (Playwright), une fois ces
// parcours finis : un administrateur ne peut pas ajouter plus de 50 sociétés, et les parcours en
// créent davantage.
//
// Usage : node scripts/oublier-societes-parcours.mjs <identifiant> [<identifiant>…]
// Lancé par apps/web/e2e/outils/parcours.ts. Par sécurité, le script refuse de tourner ailleurs
// que dans le schéma PostgreSQL « parcours ».
import prismaClient from '@prisma/client';

const SCHEMA = 'parcours';
const base = new URL(process.env.DATABASE_URL ?? 'postgresql://manquante');
if (base.searchParams.get('schema') !== SCHEMA) {
  process.stderr.write(
    `oublier-societes-parcours : DATABASE_URL doit désigner le schéma « ${SCHEMA} ».\n`,
  );
  process.exit(1);
}

const client = new prismaClient.PrismaClient({ datasources: { db: { url: base.toString() } } });
try {
  await client.societe.deleteMany({ where: { id: { in: process.argv.slice(2) } } });
} finally {
  await client.$disconnect();
}
