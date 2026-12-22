import { inject } from 'vitest';

// chaque fichier de test parle à la base préparée pour cette exécution
process.env.DATABASE_URL = inject('databaseUrl');
process.env.NODE_ENV = 'test';
