import { describe, expect, it } from 'vitest';
import { COOKIE_PROTEGE, COOKIE_SESSION, DUREE_SESSION, configurationAuth } from '@/auth.config';
import {
  ENTETES_SECURITE,
  HSTS,
  POLITIQUE_DONNEES,
  enHttps,
  politiqueContenu,
} from '@/lib/securite/csp';
import { adresseClient, entetesAdresse } from '@/lib/serveur/api';
import { entetesDonnees, lireCorps, lireJson, refusEcriture } from '@/lib/serveur/reponses';

const directives = (csp: string): Map<string, string> =>
  new Map(
    csp.split(';').map((d) => {
      const [nom = '', ...valeurs] = d.trim().split(/\s+/);
      return [nom, valeurs.join(' ')] as const;
    }),
  );

describe('politique de sécurité du contenu', () => {
  const csp = directives(politiqueContenu('JETON123'));

  it('n’accepte que les scripts qui portent le jeton de la page, sans unsafe-inline', () => {
    expect(csp.get('script-src')).toBe("'self' 'nonce-JETON123' 'strict-dynamic'");
    expect(csp.get('script-src')).not.toContain('unsafe-inline');
    expect(csp.get('script-src')).not.toContain('unsafe-eval');
  });

  it('ne laisse la page parler qu’au site, et personne l’afficher dans un cadre', () => {
    expect(csp.get('default-src')).toBe("'self'");
    expect(csp.get('connect-src')).toBe("'self'");
    expect(csp.get('frame-ancestors')).toBe("'none'");
    expect(csp.get('frame-src')).toBe("'none'");
    expect(csp.get('object-src')).toBe("'none'");
    expect(csp.get('base-uri')).toBe("'none'");
    expect(csp.get('form-action')).toBe("'self'");
  });

  it('change de jeton à chaque page', () => {
    expect(politiqueContenu('A')).not.toBe(politiqueContenu('B'));
  });

  it('n’ouvre unsafe-eval et les WebSockets que pendant le développement', () => {
    const dev = directives(politiqueContenu('X', true));
    expect(dev.get('script-src')).toContain("'unsafe-eval'");
    expect(dev.get('connect-src')).toBe("'self' ws:");
  });

  it('rend les réponses JSON inertes', () => {
    expect(POLITIQUE_DONNEES).toBe("default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  });
});

describe('en-têtes de sécurité', () => {
  it('pose les mêmes protections que la v1 sur toutes les réponses', () => {
    expect(ENTETES_SECURITE).toMatchObject({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    expect(ENTETES_SECURITE['Permissions-Policy']).toContain('camera=()');
    expect(ENTETES_SECURITE['Permissions-Policy']).toContain('geolocation=()');
  });

  it('n’envoie HSTS qu’en HTTPS, d’après le proxy', () => {
    expect(HSTS).toBe('max-age=31536000; includeSubDomains');
    expect(enHttps(new Headers({ 'x-forwarded-proto': 'https' }))).toBe(true);
    expect(enHttps(new Headers({ 'x-forwarded-proto': 'https, http' }))).toBe(true);
    expect(enHttps(new Headers({ 'x-forwarded-proto': 'http' }))).toBe(false);
    expect(enHttps(new Headers())).toBe(false);
    const https = new Request('http://site.test/api', {
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(entetesDonnees(https)['Strict-Transport-Security']).toBe(HSTS);
    expect(entetesDonnees(new Request('http://site.test/api'))).not.toHaveProperty(
      'Strict-Transport-Security',
    );
  });

  it('interdit de garder les données en cache', () => {
    const e = entetesDonnees(new Request('http://site.test/api'));
    expect(e['Cache-Control']).toBe('no-store');
    expect(e['Content-Security-Policy']).toBe(POLITIQUE_DONNEES);
  });
});

describe('cookie de session', () => {
  it('est HttpOnly, Secure, SameSite=Strict, et lié au site par le préfixe __Host-', () => {
    expect(COOKIE_SESSION).toBe('__Host-compta.session');
    expect(COOKIE_PROTEGE).toEqual({ httpOnly: true, sameSite: 'strict', secure: true, path: '/' });
    expect(COOKIE_PROTEGE).not.toHaveProperty('domain');
  });

  it('protège de la même façon tous les cookies d’Auth.js', () => {
    for (const c of Object.values(configurationAuth.cookies)) {
      expect(c.name.startsWith('__Host-compta.')).toBe(true);
      expect(c.options).toBe(COOKIE_PROTEGE);
    }
  });

  it('dure 30 jours, comme la session de l’API', () => {
    expect(DUREE_SESSION).toBe(30 * 24 * 3600);
    expect(configurationAuth.session).toEqual({ strategy: 'jwt', maxAge: DUREE_SESSION });
  });
});

describe('protection des écritures (CSRF)', () => {
  const requete = (entetes: Record<string, string>): Request =>
    new Request('http://compta.test/api/compta/societes/main/modifications', {
      method: 'POST',
      headers: { host: 'compta.test', ...entetes },
    });

  it('refuse une écriture sans l’en-tête X-Compta', async () => {
    const refus = refusEcriture(requete({}));
    expect(refus?.status).toBe(403);
    expect(await refus?.json()).toEqual({ error: 'forbidden', message: 'Requête refusée' });
    expect(refusEcriture(requete({ 'x-compta': '0' }))?.status).toBe(403);
  });

  it('accepte une écriture venue des pages du site', () => {
    expect(refusEcriture(requete({ 'x-compta': '1' }))).toBeNull();
    expect(
      refusEcriture(
        requete({ 'x-compta': '1', 'sec-fetch-site': 'same-origin', origin: 'http://compta.test' }),
      ),
    ).toBeNull();
  });

  it('refuse une écriture lancée depuis un autre site, même avec l’en-tête', () => {
    expect(
      refusEcriture(requete({ 'x-compta': '1', 'sec-fetch-site': 'cross-site' }))?.status,
    ).toBe(403);
    expect(refusEcriture(requete({ 'x-compta': '1', 'sec-fetch-site': 'same-site' }))?.status).toBe(
      403,
    );
    expect(
      refusEcriture(requete({ 'x-compta': '1', origin: 'https://ailleurs.example' }))?.status,
    ).toBe(403);
    expect(refusEcriture(requete({ 'x-compta': '1', origin: 'null' }))?.status).toBe(403);
  });

  it('compare l’origine à l’adresse publique donnée par le proxy', () => {
    const derriereProxy = {
      'x-compta': '1',
      host: 'web:3000',
      'x-forwarded-host': 'compta.example.test',
    };
    expect(
      refusEcriture(requete({ ...derriereProxy, origin: 'https://compta.example.test' })),
    ).toBeNull();
    expect(refusEcriture(requete({ ...derriereProxy, origin: 'http://web:3000' }))?.status).toBe(
      403,
    );
  });
});

describe('lecture du corps des requêtes', () => {
  const avecCorps = (corps: BodyInit, entetes: Record<string, string> = {}): Request =>
    new Request('http://compta.test/api', { method: 'POST', body: corps, headers: entetes });

  it('rend les octets reçus', async () => {
    expect(await lireCorps(avecCorps('bonjour'), 100)).toEqual(new TextEncoder().encode('bonjour'));
    expect(await lireCorps(new Request('http://compta.test/api', { method: 'POST' }), 100)).toEqual(
      new Uint8Array(0),
    );
  });

  it('s’arrête dès que la taille annoncée ou reçue dépasse la limite', async () => {
    expect(await lireCorps(avecCorps('x', { 'content-length': '5000' }), 100)).toBeNull();
    expect(await lireCorps(avecCorps(new Uint8Array(101)), 100)).toBeNull();
    expect((await lireCorps(avecCorps(new Uint8Array(100)), 100))?.byteLength).toBe(100);
  });

  it('lit un petit formulaire JSON, et rien d’autre', async () => {
    expect(await lireJson(avecCorps('{"motDePasse":"abc"}'))).toEqual({ motDePasse: 'abc' });
    expect(await lireJson(avecCorps('pas du json'))).toBeNull();
    expect(await lireJson(avecCorps('"' + 'a'.repeat(9000) + '"'))).toBeNull();
  });
});

describe('adresse de la personne transmise à l’API', () => {
  it('prend la dernière adresse de X-Forwarded-For : celle ajoutée par le proxy', () => {
    const xff = (v: string): string => adresseClient(new Headers({ 'x-forwarded-for': v }));
    expect(xff('203.0.113.9')).toBe('203.0.113.9');
    // les premières peuvent être inventées par l'attaquant
    expect(xff('10.0.0.1, 198.51.100.4,203.0.113.77')).toBe('203.0.113.77');
    expect(xff('2001:db8::1, 2001:db8::beef')).toBe('2001:db8::beef');
  });

  it('ne garde que ce qu’une adresse peut contenir', () => {
    expect(adresseClient(new Headers({ 'x-forwarded-for': '203.0.113.9 <xyz> | 1' }))).toBe(
      '203.0.113.91',
    );
    expect(adresseClient(new Headers({ 'x-forwarded-for': '1'.repeat(200) }))).toHaveLength(64);
    expect(adresseClient(new Headers())).toBe('inconnue');
    expect(adresseClient(new Headers({ 'x-forwarded-for': '   ' }))).toBe('inconnue');
  });

  it('signe l’adresse exactement comme l’API l’attend', () => {
    // même exemple que `apps/api/src/commun/adresses.spec.ts` : les deux côtés doivent tomber d'accord
    process.env.AUTH_SECRET = 'secret-invente-pour-les-tests-0123456789';
    expect(entetesAdresse('203.0.113.7', 1767225600000)).toEqual({
      'x-compta-ip': '203.0.113.7|1767225600000',
      'x-compta-ip-signature': 'FFlT8L5zp8PC8zbm5ein3ln-AdtfgFBnVlHUaRmYO50',
    });
  });
});
