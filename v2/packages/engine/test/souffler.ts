import { afterEach } from 'vitest';

/**
 * Les comparaisons avec la v1 calculent sans s'arrêter : à la suite, elles
 * peuvent occuper le fil plus de 60 secondes, et vitest croit alors le test
 * perdu (« Timeout calling "onTaskUpdate" »). Une pause entre deux tests lui
 * laisse le temps de noter le résultat.
 */
afterEach(() => new Promise<void>((suite) => setImmediate(suite)));
