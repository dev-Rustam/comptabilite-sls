import { describe, expect, it } from 'vitest';
import type { Configuration } from '../config/configuration';
import { Secrets } from '../securite/secrets';
import { Adresses, derniereAdresse } from './adresses';

describe('adresse de la personne', () => {
  it('signe l’adresse exactement comme le site', () => {
    // même exemple que `apps/web/test/securite.spec.ts` : les deux côtés doivent tomber d'accord
    const configuration = {
      env: { AUTH_SECRET: 'secret-invente-pour-les-tests-0123456789' },
    } as Configuration;
    const adresses = new Adresses(new Secrets(configuration));
    expect(adresses.entetes('203.0.113.7', 1767225600000)).toEqual({
      'x-compta-ip': '203.0.113.7|1767225600000',
      'x-compta-ip-signature': 'FFlT8L5zp8PC8zbm5ein3ln-AdtfgFBnVlHUaRmYO50',
    });
  });

  it('prend la dernière adresse de X-Forwarded-For : celle ajoutée par le proxy', () => {
    expect(derniereAdresse('10.0.0.1, 198.51.100.4,203.0.113.77')).toBe('203.0.113.77');
    expect(derniereAdresse(['10.0.0.1', '203.0.113.5'])).toBe('203.0.113.5');
    expect(derniereAdresse(undefined)).toBeUndefined();
    expect(derniereAdresse(' , ')).toBeUndefined();
  });
});
