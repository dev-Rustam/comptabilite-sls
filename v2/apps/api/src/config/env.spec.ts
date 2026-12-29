import { describe, expect, it } from 'vitest';
import { lireEnv } from './env';

const complet = {
  DATABASE_URL: 'postgresql://compta:secret@localhost:5432/compta',
  REDIS_URL: 'redis://localhost:6379',
  AUTH_SECRET: 'secret-invente-pour-les-tests-0123456789',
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

  it('exige un secret de session assez long, sans afficher sa valeur', () => {
    const { AUTH_SECRET: _secret, ...sans } = complet;
    expect(() => lireEnv(sans)).toThrowError(/AUTH_SECRET est obligatoire/);
    let message = '';
    try {
      lireEnv({ ...complet, AUTH_SECRET: 'trop-court' });
    } catch (erreur) {
      message = (erreur as Error).message;
    }
    expect(message).toContain('32 caractères');
    expect(message).not.toContain('trop-court');
  });

  it('une variable facultative laissée vide compte comme absente', () => {
    const env = lireEnv({
      ...complet,
      QONTO_LOGIN: '',
      ANTHROPIC_API_KEY: '  ',
      COMPTA_2FA: ' 1 ',
    });
    expect(env.QONTO_LOGIN).toBeUndefined();
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.COMPTA_2FA).toBe('1');
  });

  it('la boîte mail : le port 465 par défaut, et un port mal écrit refusé', () => {
    expect(lireEnv({ ...complet, COMPTA_MAIL_PORT: '' }).COMPTA_MAIL_PORT).toBe(465);
    expect(lireEnv({ ...complet, COMPTA_MAIL_PORT: ' 587 ' }).COMPTA_MAIL_PORT).toBe(587);
    expect(() => lireEnv({ ...complet, COMPTA_MAIL_PORT: 'ssl' })).toThrow(/COMPTA_MAIL_PORT/);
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
