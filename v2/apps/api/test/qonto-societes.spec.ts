import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Configuration } from '../src/config/configuration';
import { MESSAGES_QONTO } from '../src/qonto/qonto';
import { MESSAGES_CLE } from '../src/qonto/qonto.cles';
import { QontoService } from '../src/qonto/qonto.service';
import { Appli, type Visiteur } from './appli';

// ───────────── tout est inventé : organisations, clés, IBAN ─────────────

const SERVEUR = {
  QONTO_LOGIN: 'organisation-principale',
  QONTO_SECRET_KEY: 'cle-du-serveur-0123456',
};
const CLE_A = { login: 'atelier-a-1234', secret: 'cle-inventee-atelier-a' };
const CLE_B = { login: 'atelier-b-5678', secret: 'cle-inventee-atelier-b' };

/** Un faux Qonto : chaque clé acceptée ouvre un seul compte, avec une seule opération. */
function fauxQonto(statuts: Record<string, number> = {}): {
  recuperer: typeof fetch;
  appels: string[];
} {
  const appels: string[] = [];
  const connues = [
    `${SERVEUR.QONTO_LOGIN}:${SERVEUR.QONTO_SECRET_KEY}`,
    `${CLE_A.login}:${CLE_A.secret}`,
    `${CLE_B.login}:${CLE_B.secret}`,
  ];
  const json = (corps: unknown, status = 200): Response =>
    new Response(JSON.stringify(corps), { status });
  const recuperer = (adresse: string | URL | Request, options?: RequestInit): Promise<Response> => {
    const url = new URL(String(adresse instanceof Request ? adresse.url : adresse));
    const cle = new Headers(options?.headers).get('authorization') ?? '';
    appels.push(`${cle.split(':')[0]} ${url.pathname}`);
    const org = cle.split(':')[0] ?? '';
    if (statuts[org]) return Promise.resolve(json({}, statuts[org]));
    if (!connues.includes(cle)) return Promise.resolve(json({}, 401));
    if (url.pathname === '/v2/bank_accounts')
      return Promise.resolve(
        json({
          bank_accounts: [
            {
              id: 'compte-' + org,
              name: 'Compte ' + org,
              iban: 'FR7600000000000000000001234',
              balance: 1500.5,
              status: 'active',
            },
          ],
        }),
      );
    if (url.pathname === '/v2/transactions')
      return Promise.resolve(
        json({
          transactions: [
            {
              id: 'op-' + org,
              side: 'debit',
              amount: 12.34,
              settled_at: '2026-03-10T09:00:00.000Z',
              label: 'ACHAT ' + org,
            },
          ],
          meta: { next_page: null },
        }),
      );
    return Promise.resolve(json({ supplier_invoices: [], meta: { next_page: null } }));
  };
  return { recuperer: recuperer, appels };
}

describe('Qonto, une clé par société', () => {
  let appli: Appli;
  let admin: Visiteur;
  let clientA: Visiteur;
  let lecteurA: Visiteur;
  let service: QontoService;
  let a = '';
  let b = '';

  beforeAll(async () => {
    appli = await Appli.demarrer(SERVEUR);
    admin = await appli.admin();
    a = (await admin.post('/societes', { nom: 'Atelier A' }).expect(200)).body.id as string;
    b = (await admin.post('/societes', { nom: 'Atelier B' }).expect(200)).body.id as string;
    clientA = await appli.compte({
      identifiant: 'client-a@exemple.test',
      role: 'client',
      societes: [a],
    });
    lecteurA = await appli.compte({
      identifiant: 'lecteur-a@exemple.test',
      role: 'comptable',
      societes: [a],
      lecture: true,
    });
    service = appli.app.get(QontoService);
  });
  beforeEach(async () => {
    appli.reseau.recuperer = fauxQonto().recuperer;
    for (const cle of await appli.redis.client.keys('compta:limite:qonto:*'))
      await appli.redis.client.del(cle);
  });
  afterAll(async () => {
    await appli.fermer();
  });

  const libelles = async (id: string): Promise<string[]> =>
    Object.values(
      (await admin.get(`/societes/${id}/donnees/banque`).expect(200)).body as Record<
        string,
        { libelle: string }
      >,
    ).map((l) => l.libelle);

  it('une clé refusée n’est pas enregistrée, et la raison est claire', async () => {
    const essayer = async (cle: object, statuts?: Record<string, number>): Promise<unknown> => {
      appli.reseau.recuperer = fauxQonto(statuts).recuperer;
      return (await clientA.put(`/societes/${a}/qonto/cle`, cle).expect(200)).body as unknown;
    };
    expect(await essayer({ ...CLE_A, secret: 'fausse' })).toEqual({
      ok: false,
      error: MESSAGES_CLE.refusee,
    });
    expect(await essayer(CLE_A, { [CLE_A.login]: 403 })).toEqual({
      ok: false,
      error: MESSAGES_CLE.sansAcces,
    });
    expect(await essayer(CLE_A, { [CLE_A.login]: 500 })).toEqual({
      ok: false,
      error: MESSAGES_CLE.injoignable,
    });
    // un identifiant avec un deux-points ou un retour à la ligne casserait l'en-tête
    for (const faux of [{}, { ...CLE_A, login: 'a:b' }, { ...CLE_A, secret: 'x\r\nHost: y' }])
      expect((await clientA.put(`/societes/${a}/qonto/cle`, faux)).status).toBe(400);
    expect(await appli.prisma.qontoCle.count()).toBe(0);
    expect((await clientA.get(`/societes/${a}/qonto`)).body).toEqual({
      configure: false,
      enCours: false,
    });
    expect((await clientA.post(`/societes/${a}/qonto/tester`).expect(200)).body).toEqual({
      ok: false,
      error: MESSAGES_CLE.rienATester,
    });
  });

  it('une clé acceptée est chiffrée, jamais rendue, et sert à sa société seulement', async () => {
    const r = await clientA
      .put(`/societes/${a}/qonto/cle`, { login: ` ${CLE_A.login} `, secret: CLE_A.secret })
      .expect(200);
    expect(r.body).toEqual({
      ok: true,
      comptes: [{ nom: 'Compte ' + CLE_A.login, iban: 'FR76…1234', solde: 1500.5 }],
    });
    const enBase = await appli.prisma.qontoCle.findUniqueOrThrow({ where: { societeId: a } });
    expect(enBase.login).toBe(CLE_A.login);
    expect(enBase.secret).toMatch(/^v1\./);
    expect(enBase.secret).not.toContain(CLE_A.secret);

    const etat = (await clientA.get(`/societes/${a}/qonto`).expect(200)).body as object;
    expect(etat).toMatchObject({ configure: true, source: 'societe', login: CLE_A.login });
    const partout = JSON.stringify([
      etat,
      (await clientA.get(`/societes/${a}/dossier`)).body,
      (await admin.get('/securite/journal')).body,
    ]);
    expect(partout).not.toContain(CLE_A.secret);
    expect(partout).not.toContain(enBase.secret);

    // chacune synchronise son compte : rien ne se mélange
    const faux = fauxQonto();
    appli.reseau.recuperer = faux.recuperer;
    expect(
      (await clientA.post(`/societes/${a}/qonto/synchroniser`).expect(200)).body,
    ).toMatchObject({ ok: true, nouvelles: 1 });
    expect(faux.appels.every((x) => x.startsWith(CLE_A.login + ' '))).toBe(true);
    expect(await libelles(a)).toEqual(['ACHAT ' + CLE_A.login]);
    expect(await libelles('main')).toEqual([]);
    expect((await clientA.post(`/societes/${a}/qonto/tester`).expect(200)).body).toMatchObject({
      ok: true,
    });
  });

  it('un lecteur ou une autre société ne touche pas à la clé', async () => {
    const adresse = `/societes/${a}/qonto`;
    for (const r of [
      await lecteurA.put(adresse + '/cle', CLE_A),
      await lecteurA.delete(adresse + '/cle'),
      await lecteurA.post(adresse + '/tester'),
      await clientA.put(`/societes/${b}/qonto/cle`, CLE_B),
      await clientA.delete(`/societes/${b}/qonto/cle`),
    ])
      expect(r.status).toBe(403);
    expect(await appli.prisma.qontoCle.count()).toBe(1);
  });

  it('une organisation Qonto n’est reliée qu’à une société', async () => {
    expect((await admin.put(`/societes/${b}/qonto/cle`, CLE_A).expect(200)).body).toEqual({
      ok: false,
      error: MESSAGES_CLE.dejaReliee,
    });
    const principale = { login: SERVEUR.QONTO_LOGIN, secret: SERVEUR.QONTO_SECRET_KEY };
    expect((await admin.put(`/societes/${b}/qonto/cle`, principale).expect(200)).body).toEqual({
      ok: false,
      error: MESSAGES_CLE.dejaReliee,
    });
    expect((await admin.put(`/societes/${b}/qonto/cle`, CLE_B).expect(200)).body).toMatchObject({
      ok: true,
    });
  });

  it('le passage des 30 minutes fait toutes les sociétés, même si l’une échoue', async () => {
    const faux = fauxQonto({ [CLE_A.login]: 401 });
    appli.reseau.recuperer = faux.recuperer;
    await service.synchroniserTout(false);
    expect([...new Set(faux.appels.map((x) => x.split(' ')[0]))]).toEqual([
      SERVEUR.QONTO_LOGIN,
      CLE_A.login,
      CLE_B.login,
    ]);
    expect(await libelles('main')).toEqual(['ACHAT ' + SERVEUR.QONTO_LOGIN]);
    expect(await libelles(b)).toEqual(['ACHAT ' + CLE_B.login]);
    expect((await clientA.get(`/societes/${a}/qonto`)).body).toMatchObject({
      error: MESSAGES_QONTO.cleSocieteRefusee,
    });
    expect((await admin.get('/societes/main/qonto')).body).toMatchObject({
      source: 'serveur',
      error: '',
    });
  });

  it('si le secret du serveur change, la clé est à remettre : rien n’est envoyé à Qonto', async () => {
    const avant = await appli.prisma.qontoCle.findUniqueOrThrow({ where: { societeId: a } });
    const deB = await appli.prisma.qontoCle.findUniqueOrThrow({ where: { societeId: b } });
    // le texte chiffré d'une autre société ne se déchiffre pas non plus
    await appli.prisma.qontoCle.update({ where: { societeId: a }, data: { secret: deB.secret } });
    const faux = fauxQonto();
    appli.reseau.recuperer = faux.recuperer;
    expect((await clientA.get(`/societes/${a}/qonto`)).body).toMatchObject({
      configure: true,
      error: MESSAGES_QONTO.cleIllisible,
    });
    expect(await service.synchroniser(a, false)).toEqual({
      ok: false,
      error: MESSAGES_QONTO.cleIllisible,
    });
    expect(faux.appels).toEqual([]);
    await appli.prisma.qontoCle.update({ where: { societeId: a }, data: { secret: avant.secret } });
  });

  it('trop d’essais : la suite attend', async () => {
    for (let i = 0; i < 10; i++)
      await clientA.put(`/societes/${a}/qonto/cle`, { ...CLE_A, secret: 'essai-' + i }).expect(200);
    const r = await clientA.put(`/societes/${a}/qonto/cle`, CLE_A);
    expect({ statut: r.status, message: r.body.message as string }).toEqual({
      statut: 429,
      message: MESSAGES_CLE.tropDEssais,
    });
  });

  it('retirer la clé garde les opérations ; la principale peut avoir sa propre clé', async () => {
    await clientA.delete(`/societes/${a}/qonto/cle`).expect(200);
    expect((await clientA.get(`/societes/${a}/qonto`)).body).toEqual({
      configure: false,
      enCours: false,
    });
    expect(await libelles(a)).toEqual(['ACHAT ' + CLE_A.login]);

    await admin.put('/societes/main/qonto/cle', CLE_A).expect(200);
    expect((await admin.get('/societes/main/qonto')).body).toMatchObject({
      source: 'societe',
      login: CLE_A.login,
    });
    await admin.delete('/societes/main/qonto/cle').expect(200);
    expect((await admin.get('/societes/main/qonto')).body).toMatchObject({ source: 'serveur' });
    expect(appli.app.get(Configuration).env.QONTO_LOGIN).toBe(SERVEUR.QONTO_LOGIN);

    const motifs = (await appli.prisma.journalSecurite.findMany({ where: { type: 'qonto' } })).map(
      (l) => l.motif,
    );
    expect(new Set(motifs)).toEqual(
      new Set(['clé refusée', 'clé enregistrée', 'organisation déjà reliée', 'clé retirée']),
    );
  });

  it('ajouter une clé lance la première synchronisation et prend le rendez-vous ; tout retirer le rend', async () => {
    const file = appli.taches.file('qonto');
    appli.taches.automatique = true;
    try {
      await clientA.put(`/societes/${a}/qonto/cle`, CLE_A).expect(200);
      expect((await file.getJobSchedulers()).map((r) => r.key)).toEqual(['synchro']);
      for (let i = 0; i < 200; i++) {
        const e = await service.etat(a);
        if (e.lastSync && !e.enCours) break;
        await new Promise((ok) => setTimeout(ok, 25));
      }
      expect(await service.etat(a)).toMatchObject({ error: '', comptes: [{ solde: 1500.5 }] });
    } finally {
      appli.taches.automatique = false;
      await file.removeJobScheduler('synchro');
    }
  });
});
