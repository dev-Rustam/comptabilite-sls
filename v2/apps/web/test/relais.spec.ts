import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.fn<() => Promise<{ jeton?: string } | null>>();
const fermerSession = vi.fn<() => Promise<void>>();
vi.mock('@/auth', () => ({ auth: () => auth() }));
const lireVue = vi.fn<() => Promise<{ compte: string; jeton: string } | null>>();
const oublierVue = vi.fn<() => Promise<void>>();
vi.mock('@/lib/serveur/session', () => ({
  fermerSession: () => fermerSession(),
  lireVue: () => lireVue(),
  oublierVue: () => oublierVue(),
}));

const { GET, POST, DELETE } = await import('@/app/api/compta/[...chemin]/route');

type Relais = typeof GET;
const SITE = 'http://compta.test';

/** Appelle le relais comme le ferait Next pour `/api/compta/<chemin>`. */
const appeler = (
  relais: Relais,
  chemin: string,
  init: RequestInit & { segments?: string[] } = {},
): Promise<Response> => {
  const { segments, ...reste } = init;
  const [route = ''] = chemin.split('?');
  return relais(new Request(`${SITE}/api/compta/${chemin}`, reste), {
    params: Promise.resolve({ chemin: segments ?? route.split('/') }),
  });
};

describe('relais entre le navigateur et l’API', () => {
  const versApi = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.AUTH_SECRET = 'secret-invente-pour-les-tests-0123456789';
    process.env.API_URL = 'http://api.test:3001/';
    auth.mockResolvedValue({ jeton: 'JETON-DE-SESSION' });
    fermerSession.mockResolvedValue();
    lireVue.mockResolvedValue(null);
    oublierVue.mockResolvedValue();
    versApi.mockResolvedValue(
      new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', versApi);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  /** La requête que le site a envoyée à l'API. */
  const envoye = (): { adresse: string; init: RequestInit; entetes: Record<string, string> } => {
    const [adresse, init] = versApi.mock.calls[0] ?? [];
    return {
      adresse: typeof adresse === 'string' ? adresse : '',
      init: init ?? {},
      entetes: (init?.headers ?? {}) as Record<string, string>,
    };
  };

  it('ne relaie que les routes prévues : le reste n’existe pas', async () => {
    for (const chemin of ['auth/connexion', 'health', 'metrics', 'interne/quelque-chose']) {
      const r = await appeler(GET, chemin);
      expect(r.status, chemin).toBe(404);
      expect(await r.json()).toEqual({ error: 'not_found', message: 'Introuvable' });
    }
    expect(versApi).not.toHaveBeenCalled();
  });

  it('refuse les chemins qui remontent ou qui ont un segment vide', async () => {
    for (const segments of [
      ['societes', '..', 'auth', 'connexion'],
      ['fichiers', '.', 'x'],
      ['societes', '', 'dossier'],
    ]) {
      expect((await appeler(GET, 'societes', { segments })).status).toBe(404);
    }
    expect(versApi).not.toHaveBeenCalled();
  });

  it('demande de se reconnecter quand il n’y a pas de session', async () => {
    auth.mockResolvedValue(null);
    const r = await appeler(GET, 'societes/main/dossier');
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({
      error: 'login',
      message: 'Ta session a expiré : reconnecte-toi.',
    });
    expect(versApi).not.toHaveBeenCalled();
  });

  it('refuse une écriture sans l’en-tête X-Compta, avant même de regarder la session', async () => {
    const r = await appeler(POST, 'societes/main/modifications', { method: 'POST', body: '{}' });
    expect(r.status).toBe(403);
    expect(auth).not.toHaveBeenCalled();
    expect(versApi).not.toHaveBeenCalled();
  });

  it('refuse une écriture venue d’un autre site', async () => {
    const r = await appeler(DELETE, 'comptes/quelquun', {
      method: 'DELETE',
      headers: { 'x-compta': '1', 'sec-fetch-site': 'cross-site' },
    });
    expect(r.status).toBe(403);
    expect(versApi).not.toHaveBeenCalled();
  });

  it('coupe un flux avec l’API quand la page part, ou quand le site s’arrête', async () => {
    const page = new AbortController();
    const flux = (): Promise<Response> =>
      appeler(GET, 'support/direct', {
        headers: { accept: 'text/event-stream' },
        signal: page.signal,
      });
    const r = await flux();
    // le proxy de Coolify ne le compresse pas : il le garderait en réserve
    expect(r.headers.get('content-encoding')).toBe('identity');
    expect(envoye().init.signal?.aborted).toBe(false);
    page.abort();
    expect(envoye().init.signal?.aborted).toBe(true);

    versApi.mockClear();
    await appeler(GET, 'support/direct', { headers: { accept: 'text/event-stream' } });
    expect(envoye().init.signal?.aborted).toBe(false);
    process.emit('SIGTERM');
    expect(envoye().init.signal?.aborted).toBe(true);

    // une demande ordinaire va au bout, même si la page est partie
    versApi.mockClear();
    const ordinaire = await appeler(GET, 'support');
    expect(envoye().init.signal).toBeUndefined();
    expect(ordinaire.headers.get('content-encoding')).toBeNull();
  });

  it('ajoute le jeton de la session et l’adresse signée de la personne', async () => {
    const r = await appeler(GET, 'societes/main/exports/journal?format=csv&annee=2026', {
      headers: {
        'x-forwarded-for': '10.0.0.1, 203.0.113.50',
        'user-agent': 'Navigateur de test',
        cookie: '__Host-compta.session=secret-du-navigateur',
        authorization: 'Bearer jeton-invente-par-le-navigateur',
      },
    });
    expect(r.status).toBe(200);
    const { adresse, init, entetes } = envoye();
    expect(adresse).toBe(
      'http://api.test:3001/societes/main/exports/journal?format=csv&annee=2026',
    );
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('manual');
    expect(init.cache).toBe('no-store');
    expect(entetes.authorization).toBe('Bearer JETON-DE-SESSION');
    expect(entetes['x-compta-ip']).toMatch(/^203\.0\.113\.50\|\d{13}$/);
    expect(entetes['x-compta-ip-signature']).toMatch(/^[\w-]{43}$/);
    expect(entetes['user-agent']).toBe('Navigateur de test');
    // le cookie du navigateur ne part jamais vers l'API
    expect(Object.keys(entetes).map((k) => k.toLowerCase())).not.toContain('cookie');
  });

  it('encode chaque segment : un nom de fichier ne peut pas changer de route', async () => {
    await appeler(GET, 'fichiers', { segments: ['fichiers', 'a/b?c#d.pdf'] });
    expect(envoye().adresse).toBe('http://api.test:3001/fichiers/a%2Fb%3Fc%23d.pdf');
  });

  it('transmet le corps, son type et le nom du fichier d’une écriture', async () => {
    const r = await appeler(POST, 'societes/main/fichiers', {
      method: 'POST',
      headers: {
        'x-compta': '1',
        'content-type': 'application/pdf',
        'x-filename': 'facture%20mai.pdf',
        origin: SITE,
        host: 'compta.test',
      },
      body: '%PDF-1.4 essai',
    });
    expect(r.status).toBe(200);
    const { init, entetes } = envoye();
    expect(init.method).toBe('POST');
    expect(new TextDecoder().decode(init.body as Uint8Array)).toBe('%PDF-1.4 essai');
    expect(entetes['content-type']).toBe('application/pdf');
    expect(entetes['x-filename']).toBe('facture%20mai.pdf');
    expect(entetes['x-compta']).toBe('1');
  });

  it('refuse un envoi de plus de 20 Mo sans le lire en entier', async () => {
    const r = await appeler(POST, 'societes/main/fichiers', {
      method: 'POST',
      headers: { 'x-compta': '1', 'content-length': String(21 * 1024 * 1024) },
      body: 'x',
    });
    expect(r.status).toBe(413);
    expect(await r.json()).toEqual({
      error: 'too_large',
      message: 'Fichier trop lourd (20 Mo maximum).',
    });
    expect(versApi).not.toHaveBeenCalled();
  });

  it('rend la réponse de l’API avec les en-têtes de sécurité, sans ses autres en-têtes', async () => {
    versApi.mockResolvedValue(
      new Response('a;b', {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': 'attachment; filename="journal.csv"',
          'content-security-policy': 'sandbox',
          'set-cookie': 'piege=1',
          'x-powered-by': 'Express',
          server: 'interne',
        },
      }),
    );
    const r = await appeler(GET, 'societes/main/exports/journal');
    expect(await r.text()).toBe('a;b');
    expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="journal.csv"');
    // la CSP « sandbox » de l'API (images, XML) arrive jusqu'au navigateur
    expect(r.headers.get('content-security-policy')).toBe('sandbox');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(r.headers.get('x-powered-by')).toBeNull();
    expect(r.headers.get('server')).toBeNull();
  });

  it('laisse l’API décider : son refus arrive tel quel', async () => {
    versApi.mockResolvedValue(
      new Response('{"error":"forbidden","message":"Tu n\'as pas accès à cette société"}', {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const r = await appeler(GET, 'societes/autresociete/dossier');
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({
      error: 'forbidden',
      message: "Tu n'as pas accès à cette société",
    });
    expect(fermerSession).not.toHaveBeenCalled();
  });

  it('efface le cookie quand l’API ne reconnaît plus la session', async () => {
    versApi.mockResolvedValue(new Response('{"error":"login"}', { status: 401 }));
    const r = await appeler(GET, 'moi');
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({
      error: 'login',
      message: 'Ta session a expiré : reconnecte-toi.',
    });
    expect(fermerSession).toHaveBeenCalledOnce();
  });

  it('dit que le serveur ne répond pas quand l’API est injoignable', async () => {
    versApi.mockRejectedValue(new TypeError('fetch failed'));
    const r = await appeler(GET, 'moi');
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({
      error: 'api',
      message: 'Le serveur ne répond pas. Réessaie dans un instant.',
    });
  });

  describe('pendant « Voir comme »', () => {
    const vue = { compte: 'compte-regarde', jeton: 'JETON-DE-LA-VUE' };
    const pour = (ecran?: string): Promise<Response> =>
      appeler(GET, 'moi', { headers: ecran ? { 'X-Compta-Vue': ecran } : {} });
    const REFERME = {
      error: 'vue',
      message: 'Cet écran s’est refermé : tu es de retour sur ton propre compte.',
    };

    it('la page de l’écran regardé part avec le jeton de la vue, les autres avec le sien', async () => {
      lireVue.mockResolvedValue(vue);
      await pour('compte-regarde');
      expect(envoye().entetes.authorization).toBe('Bearer JETON-DE-LA-VUE');
      versApi.mockClear();
      await pour('-');
      expect(envoye().entetes.authorization).toBe('Bearer JETON-DE-SESSION');
      versApi.mockClear();
      // un fichier ouvert dans un onglet ne dit rien : il suit la vue en cours
      await pour();
      expect(envoye().entetes.authorization).toBe('Bearer JETON-DE-LA-VUE');
    });

    it('une page restée ouverte sur un écran refermé n’agit pas avec un autre compte', async () => {
      for (const ouverte of [null, { ...vue, compte: 'un-autre' }]) {
        lireVue.mockResolvedValue(ouverte);
        const r = await pour('compte-regarde');
        expect(r.status).toBe(401);
        expect(await r.json()).toEqual(REFERME);
      }
      expect(versApi).not.toHaveBeenCalled();
      expect(fermerSession).not.toHaveBeenCalled();
    });

    it('la vue expirée est oubliée, sans déconnecter la personne', async () => {
      lireVue.mockResolvedValue(vue);
      versApi.mockResolvedValue(new Response('{"error":"login"}', { status: 401 }));
      const r = await pour('compte-regarde');
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual(REFERME);
      expect(oublierVue).toHaveBeenCalledOnce();
      expect(fermerSession).not.toHaveBeenCalled();
    });
  });
});
