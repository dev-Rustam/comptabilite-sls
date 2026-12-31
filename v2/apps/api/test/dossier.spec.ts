import type { Modification } from '@compta/engine';
import { Prisma } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { COLLECTIONS } from '../src/dossier/tables';
import { Appli, type Visiteur } from './appli';
import { copieJson, ecritureDe, envoyer as envoyerModifs, jeuComplet, range } from './jeux';

describe('données d’une société', () => {
  let appli: Appli;
  let admin: Visiteur;
  let a = '';

  const societe = async (nom: string): Promise<string> =>
    (await admin.post('/societes', { nom }).expect(200)).body.id as string;

  const envoyer = (societeId: string, modifs: Modification[]): Promise<void> =>
    envoyerModifs(admin, societeId, modifs);

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    a = await societe('Atelier Exemple');
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('une société neuve a un dossier vide', async () => {
    const r = await admin.get(`/societes/${a}/dossier`).expect(200);
    expect(r.body).toEqual({
      version: 0,
      ...Object.fromEntries(COLLECTIONS.map((c) => [c, []])),
      cfg: {},
      taux: {},
      ouv: {},
      soc: {},
      fiscal: {},
      modeles: {},
      situation: {},
    });
    expect((await admin.get(`/societes/${a}/version`)).body).toEqual({ version: 0 });
  });

  it('un dossier entier écrit puis relu est exactement le même', async () => {
    for (const graine of [3, 8, 14, 21]) {
      const id = await societe(`Jeu ${graine}`);
      const d = copieJson(jeuComplet(graine));
      await envoyer(id, ecritureDe(d));
      const { version, ...lu } = (await admin.get(`/societes/${id}/dossier`).expect(200)).body;
      expect(version).toBeGreaterThan(0);
      expect(lu).toEqual(range(d));
      // relu une seconde fois (depuis le cache) : toujours le même
      const encore = (await admin.get(`/societes/${id}/dossier`)).body;
      expect(encore).toEqual({ version, ...range(d) });
      // et chaque liste se lit aussi seule
      expect((await admin.get(`/societes/${id}/donnees/banque`)).body).toEqual(range(d).banque);
    }
  });

  it('les virements retirés d’une facture de vente sont gardés, comme ceux d’un achat', async () => {
    const id = await societe('Virements retirés');
    const facture = { numero: 'F-1', client: 'Client Exemple', date: '2026-02-03', taux: 20 };
    await envoyer(id, [
      { op: 'remplacer', collection: 'factures', id: 'f1', donnees: { ...facture, lignes: [] } },
      { op: 'modifier', collection: 'factures', id: 'f1', donnees: { ecartes: ['b1', 'b2'] } },
    ]);
    const lue = async () => (await admin.get(`/societes/${id}/dossier`)).body.factures[0];
    expect(await lue()).toMatchObject({ ...facture, ecartes: ['b1', 'b2'] });
    await envoyer(id, [
      { op: 'modifier', collection: 'factures', id: 'f1', donnees: { ecartes: [] } },
    ]);
    expect((await lue()).ecartes).toEqual([]);
  });

  it('un avoir et une note de frais gardent ce qui les relie', async () => {
    const id = await societe('Avoirs et notes');
    const avance = { genre: 'salarie', id: 's1', nom: 'Karim Blanc' };
    const achat = { type: 'france', date: '2026-02-03', fournisseur: 'Outillage Exemple' };
    const fiches = {
      achats: [
        { id: 'note', ...achat, ht: 50, tva: 0, tvaFacture: 4.55, avance },
        { id: 'avoir', ...achat, ht: -100, tva: -20, avoir: true, avoirDe: 'a1' },
      ],
      banque: [
        {
          id: 'b1',
          date: '2026-02-20',
          libelle: 'VIR KARIM BLANC',
          montant: -50,
          lien: { type: 'other', id: '4286' },
          frais: avance,
        },
      ],
      pieces: [
        { id: 'p1', status: 'lue', sens: 'avoir', annule: 'p2' },
        { id: 'p2', status: 'lue', sens: 'achat', pasAvoir: true },
      ],
    };
    await envoyer(
      id,
      Object.entries(fiches).flatMap(([collection, L]) =>
        L.map(({ id: fiche, ...donnees }) => ({
          op: 'remplacer' as const,
          collection: collection as keyof typeof fiches,
          id: fiche,
          donnees,
        })),
      ),
    );
    const lu = (await admin.get(`/societes/${id}/dossier`)).body;
    for (const [collection, L] of Object.entries(fiches))
      for (const x of L)
        expect(lu[collection].find((y: { id: string }) => y.id === x.id)).toMatchObject(x);
    // retirer le lien : le champ se vide
    await envoyer(id, [
      { op: 'modifier', collection: 'banque', id: 'b1', donnees: { lien: null, frais: null } },
    ]);
    const vide = (await admin.get(`/societes/${id}/dossier`)).body.banque[0];
    expect(vide.frais ?? null).toBeNull();
    expect(vide.lien ?? null).toBeNull();
  });

  it('les montants sont rangés en décimaux exacts dans leurs colonnes, pas en flottants', async () => {
    await admin
      .put(`/societes/${a}/donnees/factures/f-decimal`, {
        numero: 'F-2026-0001',
        client: 'Client Exemple',
        date: '2026-02-03',
        taux: 5.5,
        payee: false,
        lignes: [
          { desc: 'Sprinkler', qte: 3, pu: 0.1 + 0.2, pid: 'p1' },
          { desc: 'Pose', qte: 1.5, pu: 1234.565 },
        ],
      })
      .expect(200);
    const f = await appli.prisma.facture.findUniqueOrThrow({
      where: { societeId_id: { societeId: a, id: 'f-decimal' } },
      include: { lignes: { orderBy: { rang: 'asc' } } },
    });
    expect(f.extra).toBeNull();
    expect(f.payee).toBe(false);
    expect(f.importee).toBeNull();
    expect(Prisma.Decimal.isDecimal(f.taux)).toBe(true);
    expect(f.taux?.toString()).toBe('5.5');
    expect(f.lignes.map((l) => [l.desc, l.qte?.toString(), l.pu?.toString(), l.pid])).toEqual([
      ['Sprinkler', '3', '0.30000000000000004', 'p1'],
      ['Pose', '1.5', '1234.565', null],
    ]);
    // en base, la colonne est bien un décimal exact
    const types = await appli.prisma.$queryRaw<{ data_type: string; numeric_scale: number }[]>`
      SELECT data_type, numeric_scale FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'facture_lignes' AND column_name = 'pu'`;
    expect(types).toEqual([{ data_type: 'numeric', numeric_scale: 30 }]);
    expect((await admin.get(`/societes/${a}/donnees/factures/f-decimal`)).body.lignes[0].pu).toBe(
      0.1 + 0.2,
    );
  });

  it('créer, remplacer, modifier, supprimer une fiche', async () => {
    const base = `/societes/${a}/donnees/clients`;
    const cree = (
      await admin.post(base, { nom: 'Client Exemple', siret: '00000000000018' }).expect(200)
    ).body;
    expect(cree.ok).toBe(true);
    // identifiant dans le style de la v1
    expect(cree.id).toMatch(/^[0-9a-f]{32}$/);
    const v0 = cree.version as number;
    expect((await admin.get(`${base}/${cree.id}`).expect(200)).body).toEqual({
      id: cree.id,
      nom: 'Client Exemple',
      siret: '00000000000018',
    });

    // modifier : seuls les champs donnés changent, et chacun est remplacé en entier
    const banque = `/societes/${a}/donnees/banque/b1`;
    await admin.put(banque, {
      date: '2026-01-05',
      libelle: 'VIR CLIENT',
      montant: 120,
      lien: { type: 'other', id: '706', lab: 'Ventes', auto: true },
    });
    const modif = (
      await admin.patch(banque, { lien: { type: 'inv', id: 'f1' }, note: 'vu' }).expect(200)
    ).body;
    expect(modif.version).toBeGreaterThan(v0);
    expect((await admin.get(banque)).body).toEqual({
      id: 'b1',
      date: '2026-01-05',
      libelle: 'VIR CLIENT',
      montant: 120,
      lien: { type: 'inv', id: 'f1' },
      note: 'vu',
    });
    // un `null` écrit est gardé (la synchronisation Qonto de la v1 en pose)
    await admin.patch(banque, { lien: null }).expect(200);
    expect((await admin.get(banque)).body.lien).toBeNull();

    // remplacer : la fiche entière change, la date de création reste
    const avant = await appli.prisma.ligneBanque.findUniqueOrThrow({
      where: { societeId_id: { societeId: a, id: 'b1' } },
    });
    await admin.put(banque, { libelle: 'Remplacée' }).expect(200);
    const apres = await appli.prisma.ligneBanque.findUniqueOrThrow({
      where: { societeId_id: { societeId: a, id: 'b1' } },
    });
    expect((await admin.get(banque)).body).toEqual({ id: 'b1', libelle: 'Remplacée' });
    expect(apres.creeLe).toEqual(avant.creeLe);
    expect(apres.montant).toBeNull();

    await admin.delete(banque).expect(200);
    await admin.get(banque).expect(404);
    // supprimer une fiche absente ne fait pas d'erreur, comme en v1
    await admin.delete(banque).expect(200);
    await admin.delete(`${base}/${cree.id}`).expect(200);
    expect((await admin.get(`/societes/${a}/dossier`)).body.clients).toEqual([]);
  });

  it('remplacer une facture remplace aussi ses lignes', async () => {
    const f = `/societes/${a}/donnees/factures/f-lignes`;
    await admin.put(f, {
      numero: 'F1',
      lignes: [
        { desc: 'a', qte: 1, pu: 1 },
        { desc: 'b', qte: 2, pu: 2 },
        { desc: 'c', qte: 3, pu: 3 },
      ],
    });
    await admin.put(f, { numero: 'F1', lignes: [{ desc: 'seule', qte: 1, pu: 9 }] });
    expect(
      await appli.prisma.factureLigne.count({ where: { societeId: a, factureId: 'f-lignes' } }),
    ).toBe(1);
    await admin.patch(f, { payee: true });
    expect((await admin.get(f)).body).toEqual({
      id: 'f-lignes',
      numero: 'F1',
      payee: true,
      lignes: [{ desc: 'seule', qte: 1, pu: 9 }],
    });
    await admin.delete(f);
    expect(
      await appli.prisma.factureLigne.count({ where: { societeId: a, factureId: 'f-lignes' } }),
    ).toBe(0);
  });

  it('les réglages : fiche de société, taux, bilan d’ouverture, organismes', async () => {
    await admin
      .put(`/societes/${a}/reglages/societe`, {
        nom: 'Atelier Exemple SAS',
        siret: '00000000000018',
        next: 4,
        isPlafond: 42500,
        prevNc: [0.4, 0.6],
        couleurs: { carburant: 'fixe' },
        tvaCarburant: 100,
      })
      .expect(200);
    await admin
      .put(`/societes/${a}/reglages/taux`, { maj: '2026-06-01', smicH: 12.31 })
      .expect(200);
    await admin
      .put(`/societes/${a}/reglages/ouverture`, { annee: 2026, capital: 1000, reserves: '' })
      .expect(200);
    await admin
      .put(`/societes/${a}/reglages/social`, { retraite: 'Caisse Exemple', btp: 'oui' })
      .expect(200);
    const d = (await admin.get(`/societes/${a}/dossier`)).body;
    expect(d.cfg).toEqual({
      nom: 'Atelier Exemple SAS',
      siret: '00000000000018',
      next: 4,
      isPlafond: 42500,
      prevNc: [0.4, 0.6],
      couleurs: { carburant: 'fixe' },
      tvaCarburant: 100,
    });
    expect(d.taux).toEqual({ maj: '2026-06-01', smicH: 12.31 });
    expect(d.ouv).toEqual({ annee: 2026, capital: 1000, reserves: '' });
    expect(d.soc).toEqual({ retraite: 'Caisse Exemple', btp: 'oui' });
    // le sélecteur de sociétés montre le nom de la fiche
    expect((await admin.get('/societes')).body).toContainEqual({
      id: a,
      nom: 'Atelier Exemple SAS',
      siret: '00000000000018',
    });
    // un réglage remplace le précédent en entier
    await admin.put(`/societes/${a}/reglages/taux`, { pmss: 4005 });
    expect((await admin.get(`/societes/${a}/dossier`)).body.taux).toEqual({ pmss: 4005 });
    const ligne = await appli.prisma.tauxPaie.findUniqueOrThrow({ where: { societeId: a } });
    expect(ligne.smicH).toBeNull();
    expect(ligne.pmss?.toString()).toBe('4005');
  });

  it('refuse les demandes mal formées, comme la v1', async () => {
    const base = `/societes/${a}`;
    const cas = [
      await admin.put(`${base}/donnees/inconnue/x`, {}),
      await admin.put(`${base}/donnees/config/societe`, {}),
      await admin.put(`${base}/donnees/clients/${'x'.repeat(201)}`, {}),
      await admin.put(`${base}/donnees/clients/avec%20espace`, {}),
      await admin.put(`${base}/donnees/clients/c1`, [1, 2]),
      await admin.post(`${base}/donnees/clients`, [{ nom: 'x' }]),
      await admin.put(`${base}/reglages/qonto`, {}),
      await admin.post(`${base}/modifications`, {}),
      await admin.post(`${base}/modifications`, { modifications: [] }),
      await admin.post(`${base}/modifications`, {
        modifications: [{ op: 'vider', collection: 'clients' }],
      }),
      await admin.post(`${base}/modifications`, {
        modifications: [{ op: 'ajouter', collection: 'clients' }],
      }),
      await admin.post(`${base}/modifications`, {
        modifications: [{ op: 'remplacer', collection: 'clients', id: 'a/b', donnees: {} }],
      }),
    ];
    for (const [i, r] of cas.entries()) {
      expect(r.status, `cas ${i}`).toBe(400);
      expect(r.body, `cas ${i}`).toEqual({ error: 'invalid_argument' });
    }
    const absente = await admin.patch(`${base}/donnees/clients/n-existe-pas`, { nom: 'x' });
    expect([absente.status, absente.body]).toEqual([
      400,
      { error: 'invalid_argument', message: 'cet élément a été supprimé entre-temps' },
    ]);
    const proto = await admin
      .requete('put', `${base}/donnees/clients/c1`)
      .set('Content-Type', 'application/json')
      .send('{"nom":"x","__proto__":{"admin":true}}');
    expect(proto.status).toBe(400);
    const pasJson = await admin
      .requete('put', `${base}/donnees/clients/c1`)
      .set('Content-Type', 'application/json')
      .send('{pas du json');
    expect(pasJson.status).toBe(400);
    expect((await admin.get(`${base}/dossier`)).body.clients).toEqual([]);
  });

  it('un lot de modifications est enregistré en entier, ou pas du tout', async () => {
    const avant = (await admin.get(`/societes/${a}/dossier`)).body;
    const r = await admin.post(`/societes/${a}/modifications`, {
      modifications: [
        { op: 'ajouter', collection: 'clients', donnees: { nom: 'Ne doit pas rester' } },
        { op: 'remplacer', collection: 'produits', id: 'p1', donnees: { nom: 'Non plus' } },
        { op: 'modifier', collection: 'banque', id: 'absente', donnees: { note: 'x' } },
      ],
    });
    expect(r.status).toBe(400);
    expect((await admin.get(`/societes/${a}/dossier`)).body).toEqual(avant);

    const ok = (
      await admin
        .post(`/societes/${a}/modifications`, {
          modifications: [
            { op: 'ajouter', collection: 'clients', donnees: { nom: 'Lot' } },
            {
              op: 'remplacer',
              collection: 'produits',
              id: 'p1',
              donnees: { nom: 'Sprinkler', prixVente: 12.5 },
            },
            { op: 'modifier', collection: 'produits', id: 'p1', donnees: { seuil: 3 } },
            { op: 'regler', reglage: 'social', donnees: { btp: 'non' } },
            { op: 'supprimer', collection: 'produits', id: 'absent' },
          ],
        })
        .expect(200)
    ).body;
    expect(ok.version).toBe(avant.version + 1);
    expect(ok.ids).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/), 'p1', 'p1', null, 'absent']);
    const apres = (await admin.get(`/societes/${a}/dossier`)).body;
    expect(apres.produits).toEqual([{ id: 'p1', nom: 'Sprinkler', prixVente: 12.5, seuil: 3 }]);
    expect(apres.clients).toEqual([{ id: ok.ids[0], nom: 'Lot' }]);
    expect(apres.soc).toEqual({ btp: 'non' });
  });

  it('les fiches sortent dans l’ordre des identifiants de la v1 (majuscules avant minuscules)', async () => {
    const id = await societe('Ordre');
    const ids = ['b2', 'B1', 'a10', 'a2', 'Z', '_x', 'q1', '10', '9'];
    await envoyer(
      id,
      ids.map((i) => ({ op: 'remplacer', collection: 'banque', id: i, donnees: { libelle: i } })),
    );
    const lus = ((await admin.get(`/societes/${id}/dossier`)).body.banque as { id: string }[]).map(
      (b) => b.id,
    );
    expect(lus).toEqual([...ids].sort());
    expect(lus).toEqual(['10', '9', 'B1', 'Z', '_x', 'a10', 'a2', 'b2', 'q1']);
  });

  it('chaque écriture augmente la version, et le dossier relu est toujours le dernier', async () => {
    const id = await societe('Versions');
    const lire = async (): Promise<{ version: number; clients: unknown[] }> =>
      (await admin.get(`/societes/${id}/dossier`)).body;
    expect(await lire()).toMatchObject({ version: 0, clients: [] });
    await admin.put(`/societes/${id}/donnees/clients/c1`, { nom: 'Un' });
    expect(await lire()).toMatchObject({ version: 1, clients: [{ id: 'c1', nom: 'Un' }] });
    // le dossier lu est gardé dans Redis sous son numéro de version
    expect(await appli.redis.client.exists(`compta:dossier:4:${id}:1`)).toBe(1);
    await admin.patch(`/societes/${id}/donnees/clients/c1`, { nom: 'Deux' });
    expect(await lire()).toMatchObject({ version: 2, clients: [{ id: 'c1', nom: 'Deux' }] });
    // sans Redis pour le cache, la lecture reste juste
    await appli.redis.client.flushdb();
    expect(await lire()).toMatchObject({ version: 2, clients: [{ id: 'c1', nom: 'Deux' }] });
  });

  it('des écritures simultanées sur la même fiche passent l’une après l’autre, sans rien perdre', async () => {
    const id = await societe('Simultané');
    await admin.put(`/societes/${id}/donnees/salaries/s1`, { nom: 'Salarié Exemple' });
    const champs = Array.from({ length: 12 }, (_, i) => `champ${i}`);
    const reponses = await Promise.all(
      champs.map((c, i) => admin.patch(`/societes/${id}/donnees/salaries/s1`, { [c]: i })),
    );
    expect(reponses.map((r) => r.status)).toEqual(champs.map(() => 200));
    expect(new Set(reponses.map((r) => r.body.version)).size).toBe(12);
    const fiche = (await admin.get(`/societes/${id}/donnees/salaries/s1`)).body;
    expect(fiche).toEqual({
      id: 's1',
      nom: 'Salarié Exemple',
      ...Object.fromEntries(champs.map((c, i) => [c, i])),
    });
    expect((await admin.get(`/societes/${id}/version`)).body.version).toBe(13);
  });

  it('le caractère nul, que PostgreSQL ne garde pas, est retiré des textes', async () => {
    await admin
      .requete('put', `/societes/${a}/donnees/pieces/p-nul`)
      .set('Content-Type', 'application/json')
      .send(
        '{"texte":"TOTAL\\u0000 TTC 12,00","name":"scan.pdf","inconnu":{"x\\u0000":"y\\u0000"}}',
      )
      .expect(200);
    expect((await admin.get(`/societes/${a}/donnees/pieces/p-nul`)).body).toEqual({
      id: 'p-nul',
      texte: 'TOTAL TTC 12,00',
      name: 'scan.pdf',
      inconnu: { x: 'y' },
    });
  });

  it('un envoi de plus de 512 Ko est refusé', async () => {
    const r = await admin.put(`/societes/${a}/donnees/pieces/gros`, {
      texte: 'x'.repeat(520 * 1024),
    });
    expect(r.status).toBe(413);
    expect(r.body.error).toBe('too_large');
    await admin
      .put(`/societes/${a}/donnees/pieces/gros`, { texte: 'x'.repeat(500 * 1024) })
      .expect(200);
    await admin.delete(`/societes/${a}/donnees/pieces/gros`).expect(200);
  });
});
