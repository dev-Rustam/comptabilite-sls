import { describe, expect, it } from 'vitest';
import { lireEnv } from './env';

const complet = {
  DATABASE_URL: 'postgresql://compta:secret@localhost:5432/compta',
  REDIS_URL: 'redis://localhost:6379',
};

describe('lecture de la configuration', () => {
  it('accepte un environnement complet et applique les valeurs par défaut', () => {
    const env = lireEnv(complet);
    expect(env.PORT).toBe(3001);
    expect(env.NODE_ENV).toBe('development');
    expect(env.DATABASE_URL).toBe(complet.DATABASE_URL);
  });

  it('lit le port comme un nombre', () => {
    expect(lireEnv({ ...complet, PORT: '4000' }).PORT).toBe(4000);
  });

  it('refuse de démarrer sans base ni Redis, en nommant ce qui manque', () => {
    expect(() => lireEnv({})).toThrowError(/DATABASE_URL/);
    expect(() => lireEnv({ DATABASE_URL: complet.DATABASE_URL })).toThrowError(/REDIS_URL/);
  });

  it('refuse une adresse de base mal écrite sans afficher sa valeur', () => {
    let message = '';
    try {
      lireEnv({ ...complet, DATABASE_URL: 'mysql://compta:motdepasse-secret@hote/base' });
    } catch (erreur) {
      message = (erreur as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('motdepasse-secret');
  });
});
