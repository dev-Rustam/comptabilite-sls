import { inject } from 'vitest';

// chaque fichier de test parle à la base préparée pour cette exécution
process.env.DATABASE_URL = inject('databaseUrl');
process.env.NODE_ENV = 'test';

// Redis : les tests se servent d'une base à part (la n° 15), vidée à chaque fichier
const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
if (redis.pathname === '' || redis.pathname === '/') redis.pathname = '/15';
process.env.REDIS_URL = redis.toString();

// valeurs inventées pour les tests : ce ne sont pas des secrets
process.env.AUTH_SECRET = 'secret-invente-pour-les-tests-0123456789';
process.env.COMPTA_PASSWORD = 'administrateur-des-tests';
// rien de ce que règle la machine ne doit changer le résultat des tests
// (le kit d'Anthropic lit aussi ANTHROPIC_BASE_URL et ANTHROPIC_AUTH_TOKEN : tout ce qui commence ainsi est retiré)
for (const nom of Object.keys(process.env)) {
  if (
    /^(ANTHROPIC_|QONTO_|COMPTA_MAIL_)/.test(nom) ||
    ['COMPTA_INSCRIPTION', 'COMPTA_2FA', 'COMPTA_DATA'].includes(nom)
  )
    delete process.env[nom];
}
