import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Appli, type Visiteur } from './appli';
import { enJson } from './jeux';
import { chargerV1 } from './v1-serveur';

/** Réponses de l'annuaire (données inventées), par numéro cherché. */
const ANNUAIRE: Record<string, unknown> = {
  '123456782': {
    results: [
      {
        siren: '123456782',
        nom_raison_sociale: 'ATELIER EXEMPLE',
        nom_complet: 'atelier exemple (AE)',
        nature_juridique: '5710',
        activite_principale: '43.22A',
        date_creation: '2019-03-04',
        etat_administratif: 'A',
        dirigeants: [
          { nom: '[NON-DIFFUSIBLE]', prenoms: '[NON-DIFFUSIBLE]' },
          { nom: 'MARTIN', prenoms: 'Camille Dominique', qualite: 'Président' },
          { nom: 'AUTRE', prenoms: 'Second' },
        ],
        siege: {
          siret: '12345678200017',
          adresse: '12 RUE DES EXEMPLES 60000 BEAUVAIS',
          code_postal: '60000',
          libelle_commune: 'BEAUVAIS',
          activite_principale: '43.22A',
          liste_idcc: ['1596', '1597'],
          etat_administratif: 'A',
        },
        matching_etablissements: [
          {
            siret: '12345678200025',
            adresse: 'ZONE ARTISANALE 3 ALLEE TEST 80000 AMIENS',
            code_postal: '80000',
            libelle_commune: 'AMIENS',
            activite_principale: '46.74B',
            liste_idcc: ['0573'],
            etat_administratif: 'F',
          },
        ],
        complements: { liste_idcc: ['1597', '2609'] },
      },
    ],
  },
  '987654321': {
    results: [
      {
        siren: '987654321',
        nom_complet: 'DUPONT ALEX',
        nature_juridique: '1000',
        activite_principale: '47.91B',
        date_creation: '2022-11-30',
        etat_administratif: 'C',
        tva: { tva_intracommunautaire: 'FR00987654321' },
        dirigeants: [{ nom: 'DUPONT', prenoms: '' }],
        siege: { siret: '98765432100011', adresse: '1 PLACE INVENTEE', libelle_commune: 'LILLE' },
      },
    ],
  },
  // l'annuaire répond pour une autre entreprise : rien n'est trouvé
  '111111118': { results: [{ siren: '222222226', nom_complet: 'AUTRE' }] },
  '333333334': { results: [] },
  '444444442': {
    results: [{ siren: '444444442', nature_juridique: '9999', tva: 'texte', dirigeants: [] }],
  },
};
ANNUAIRE['12345678200025'] = ANNUAIRE['123456782'];
ANNUAIRE['12345678200017'] = ANNUAIRE['123456782'];
ANNUAIRE['12345678299999'] = ANNUAIRE['123456782'];

type Faux = (adresse: string) => { status: number; corps?: unknown } | Error;

const fauxFetch =
  (repondre: Faux, appels: string[] = []) =>
  (adresse: string | URL | Request): Promise<Response> => {
    const url = String(adresse instanceof Request ? adresse.url : adresse);
    appels.push(url);
    const r = repondre(url);
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(
      new Response(JSON.stringify(r.corps ?? {}), {
        status: r.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };

const annuaire: Faux = (url) => {
  const q = new URL(url).searchParams.get('q') ?? '';
  return { status: 200, corps: ANNUAIRE[q] ?? { results: [] } };
};

/** Ce que répond la v1 (`entreprise` de server.js) avec le même faux annuaire. */
async function reponseV1(q: unknown, repondre: Faux): Promise<{ statut: number; corps: unknown }> {
  let rendu: { statut: number; corps: unknown } | undefined;
  const v1 = chargerV1<{ entreprise: (res: object, q: unknown) => Promise<void> }>(
    ['FORMES', 'tvaFr', 'entreprise'],
    {
      fetch: fauxFetch(repondre),
      AbortSignal,
      send: (_res: object, statut: number, corps: unknown) => {
        rendu = { statut, corps: enJson(corps) };
      },
    },
  );
  await v1.entreprise({}, q);
  if (!rendu) throw new Error('La v1 n’a rien répondu');
  return rendu;
}

describe('recherche d’une entreprise par SIREN ou SIRET', () => {
  let appli: Appli;
  let admin: Visiteur;
  const appels: string[] = [];

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('répond comme la v1, numéro par numéro', async () => {
    const saisies = [
      '123456782',
      '123 456 782',
      '12345678200025',
      '123 456 782 00017',
      '12345678299999',
      '987654321',
      'FR 987.654.321',
      '111111118',
      '333333334',
      '444444442',
      '',
      '12345',
      '1234567890',
      'abc',
      '123456782000250',
    ];
    for (const saisie of saisies) {
      await appli.redis.client.flushdb();
      const session = await appli.admin();
      appli.reseau.recuperer = fauxFetch(annuaire, appels);
      const v1 = await reponseV1(saisie, annuaire);
      const r = await session.get(`/entreprise?q=${encodeURIComponent(saisie)}`);
      expect({ statut: r.status, corps: r.body }, `« ${saisie} »`).toEqual(v1);
    }
    expect(
      appels.every((u) =>
        u.startsWith('https://recherche-entreprises.api.gouv.fr/search?per_page=1&q='),
      ),
    ).toBe(true);
  });

  it('remplit la fiche : adresse, forme, RCS, TVA, APE, conventions, création, dirigeant', async () => {
    await appli.redis.client.flushdb();
    admin = await appli.admin();
    appli.reseau.recuperer = fauxFetch(annuaire);
    expect((await admin.get('/entreprise?q=12345678200025').expect(200)).body).toEqual({
      nom: 'ATELIER EXEMPLE',
      siren: '123456782',
      siret: '12345678200025',
      adresse: 'ZONE ARTISANALE 3 ALLEE TEST',
      ville: '80000 AMIENS',
      // calculée d'après le SIREN quand l'annuaire ne la donne pas : FR + clé + SIREN
      tva: `FR${String((12 + 3 * (123456782 % 97)) % 97).padStart(2, '0')}123456782`,
      forme: 'SAS',
      rcs: 'AMIENS',
      naf: '46.74B',
      idcc: ['0573', '1597', '2609'],
      creation: '2019-03-04',
      dirigeant: 'Camille Dominique MARTIN',
      ferme: true,
    });
    const ei = (await admin.get('/entreprise?q=987654321').expect(200)).body;
    expect(ei).toMatchObject({
      nom: 'DUPONT ALEX',
      forme: 'Entrepreneur individuel',
      tva: 'FR00987654321',
      dirigeant: 'DUPONT',
      ferme: true,
      rcs: 'LILLE',
      ville: 'LILLE',
    });
  });

  it('les pannes de l’annuaire donnent les messages de la v1', async () => {
    await appli.redis.client.flushdb();
    admin = await appli.admin();
    const cas: [Faux, number, object][] = [
      [
        () => ({ status: 429 }),
        429,
        {
          error: 'busy',
          message: "Trop de recherches d'un coup, réessaie dans quelques secondes.",
        },
      ],
      [
        () => ({ status: 503 }),
        502,
        {
          error: 'upstream',
          message: "L'annuaire des entreprises ne répond pas, réessaie plus tard.",
        },
      ],
      [
        () => new Error('réseau coupé'),
        502,
        {
          error: 'upstream',
          message: "L'annuaire des entreprises ne répond pas, réessaie plus tard.",
        },
      ],
    ];
    for (const [repondre, statut, corps] of cas) {
      appli.reseau.recuperer = fauxFetch(repondre);
      const r = await admin.get('/entreprise?q=123456782');
      expect({ statut: r.status, corps: r.body }).toEqual({ statut, corps });
      expect(await reponseV1('123456782', repondre)).toEqual({ statut, corps });
    }
    // une panne n'est pas gardée en mémoire : la recherche suivante aboutit
    appli.reseau.recuperer = fauxFetch(annuaire);
    expect((await admin.get('/entreprise?q=123456782')).status).toBe(200);
  });

  it('une fiche trouvée est gardée un jour, un numéro inconnu dix minutes', async () => {
    await appli.redis.client.flushdb();
    admin = await appli.admin();
    const vus: string[] = [];
    appli.reseau.recuperer = fauxFetch(annuaire, vus);
    const premiere = (await admin.get('/entreprise?q=123456782').expect(200)).body;
    expect((await admin.get('/entreprise?q=123 456 782').expect(200)).body).toEqual(premiere);
    expect((await admin.get('/entreprise?q=333333334')).status).toBe(404);
    expect((await admin.get('/entreprise?q=333333334')).body).toEqual({
      error: 'not_found',
      message:
        'Aucune entreprise trouvée avec ce numéro (ou ses informations ne sont pas publiques).',
    });
    expect(vus).toHaveLength(2);
    expect(await appli.redis.client.ttl('compta:annuaire:123456782')).toBeGreaterThan(86_000);
    const inconnu = await appli.redis.client.ttl('compta:annuaire:333333334');
    expect(inconnu).toBeGreaterThan(500);
    expect(inconnu).toBeLessThanOrEqual(600);
  });

  it('il faut être connecté', async () => {
    appli.reseau.recuperer = fauxFetch(annuaire);
    expect((await appli.visiteur().get('/entreprise?q=123456782')).status).toBe(401);
  });
});
