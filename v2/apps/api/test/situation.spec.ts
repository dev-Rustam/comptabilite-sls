import {
  type Dossier,
  type LigneBis,
  type Modification,
  REFUS_DROITS,
  REFUS_SITUATION_SEULE,
  ajouter,
  dossierSituation,
  exportFec,
  modifier,
  regler,
  remplacer,
  supprimer,
} from '@compta/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MESSAGES_ADMINISTRATION } from '../src/administration/administration.service';
import type { EtatClient } from '../src/cabinet/cabinet.service';
import { Appli, type Visiteur } from './appli';

// cabinet, sociétés, libellés et montants inventés
type Mode = 'plus' | 'seule' | null;

describe('l’onglet Situation', () => {
  let appli: Appli;
  let admin: Visiteur;
  let martin: Visiteur;
  let durand: Visiteur;
  let idMartin = '';
  let s = '';
  let n = 0;

  const ouvrir = (mode: Mode, id = idMartin, par = admin) =>
    par.put(`/administration/comptes/${id}/situation`, { mode });
  const envoyer = (modifications: Modification[], par = martin, societe = s) =>
    par.post(`/societes/${societe}/modifications`, { modifications });
  const dossier = async (par = martin, societe = s): Promise<Dossier> =>
    (await par.get(`/societes/${societe}/dossier`).expect(200)).body as Dossier;
  const lignes = async (): Promise<LigneBis[]> => (await dossier()).banqueBis;
  const numeros = async (): Promise<Record<string, string | undefined>> =>
    Object.fromEntries((await lignes()).map((l) => [l.libelle ?? '', l.numero]));
  const bis = (
    date: string,
    libelle: string,
    montant: number,
    plus: Partial<LigneBis> = {},
  ): Modification => ajouter('banqueBis', { date, libelle, montant, journal: 'banque', ...plus });
  const refus = async (r: PromiseLike<{ status: number; body: unknown }>): Promise<unknown> => {
    const { status, body } = await r;
    return { statut: status, ...(body as object) };
  };
  const ferme = (message: string): unknown => ({ statut: 403, error: 'droits', message });

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    martin = await appli.compte({ identifiant: 'martin@cabinet.test', role: 'comptable' });
    durand = await appli.compte({ identifiant: 'durand@cabinet.test', role: 'comptable' });
    idMartin = (
      await appli.prisma.utilisateur.findUniqueOrThrow({
        where: { identifiant: 'martin@cabinet.test' },
      })
    ).id;
  }, 60_000);
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    n++;
    s = (
      (await martin.post('/cabinet/clients', { nom: `Client ${n}` }).expect(200)).body as {
        id: string;
      }
    ).id;
    await ouvrir('plus').expect(200);
  });

  describe('qui l’ouvre', () => {
    it('le super administrateur l’ouvre à un comptable, tout de suite et pour tous ses dossiers', async () => {
      await ouvrir(null).expect(200);
      expect((await martin.get('/moi').expect(200)).body).not.toHaveProperty('situation');
      expect(await refus(envoyer([bis('2026-01-02', 'A', -1)]))).toEqual(
        ferme(REFUS_DROITS.situation),
      );
      expect(await refus(envoyer([regler('situation', {})]))).toEqual(
        ferme(REFUS_DROITS.situation),
      );

      for (const mode of ['plus', 'seule'] as const) {
        await ouvrir(mode).expect(200);
        expect((await martin.get('/moi').expect(200)).body).toMatchObject({ situation: mode });
        await envoyer([bis('2026-01-02', 'A', -1)]).expect(200);
        const fiche = (await admin.get(`/administration/comptes/${idMartin}`).expect(200)).body;
        expect(fiche).toMatchObject({ situation: mode });
      }
      // l'autre comptable n'a rien
      expect((await durand.get('/moi').expect(200)).body).not.toHaveProperty('situation');
      const { journal } = (await admin.get(`/administration/comptes/${idMartin}`).expect(200))
        .body as { journal: { motif: string }[] };
      expect(journal.map((j) => j.motif)).toEqual(
        expect.arrayContaining([
          'onglet Situation : fermée',
          'onglet Situation : situation en plus',
          'onglet Situation : situation seule',
        ]),
      );
    });

    it('elle ne s’ouvre qu’à un comptable, par le super administrateur seul', async () => {
      await appli.compte({
        identifiant: `client-${n}@exemple.test`,
        role: 'client',
        societes: [s],
      });
      const client = await appli.prisma.utilisateur.findUniqueOrThrow({
        where: { identifiant: `client-${n}@exemple.test` },
      });
      expect(await refus(ouvrir('plus', client.id))).toMatchObject({
        statut: 400,
        message: MESSAGES_ADMINISTRATION.pasComptable,
      });
      await ouvrir('plus', 'inconnu').expect(404);
      await admin
        .put(`/administration/comptes/${idMartin}/situation`, { mode: 'tout' })
        .expect(400);
      await ouvrir('plus', idMartin, martin).expect(403);
    });

    it('un client du dossier ne voit pas Banque bis, et n’y écrit pas', async () => {
      await envoyer([bis('2026-01-02', 'SECRET BIS', -1)]).expect(200);
      const client = await appli.compte({
        identifiant: `client-b-${n}@exemple.test`,
        role: 'client',
        societes: [s],
      });
      expect(JSON.stringify(await dossier(client))).not.toContain('SECRET BIS');
      expect((await client.get(`/societes/${s}/donnees/banqueBis`).expect(200)).body).toEqual([]);
      const [l] = await lignes();
      await client.get(`/societes/${s}/donnees/banqueBis/${l?.id}`).expect(404);
      expect(await refus(envoyer([bis('2026-01-02', 'B', -1)], client))).toEqual(
        ferme(REFUS_DROITS.situation),
      );
      expect(await refus(client.post(`/societes/${s}/situation/reprise`))).toEqual(
        ferme(REFUS_DROITS.situation),
      );
    });

    it('fermé puis rouvert : les lignes sont toujours là', async () => {
      await envoyer([bis('2026-01-02', 'A', -1)]).expect(200);
      await ouvrir(null).expect(200);
      expect(await lignes()).toEqual([]);
      await ouvrir('plus').expect(200);
      expect(await lignes()).toHaveLength(1);
    });
  });

  describe('les numéros de pièce', () => {
    it('sont donnés dans l’ordre des dates, une suite par journal et par année', async () => {
      await envoyer([
        bis('2026-03-02', 'troisième', -3),
        bis('2026-01-02', 'premier', -1),
        bis('2026-01-02', 'deuxième', -2),
        bis('2025-12-31', 'avant', -4),
        bis('2026-02-01', 'espèces', -5, { journal: 'caisse' }),
      ]).expect(200);
      expect(await numeros()).toEqual({
        premier: 'BQ-2026-0001',
        deuxième: 'BQ-2026-0002',
        troisième: 'BQ-2026-0003',
        avant: 'BQ-2025-0001',
        espèces: 'CA-2026-0001',
      });
      // une ligne plus ancienne arrivée après prend la suite : un numéro déjà recopié ne bouge pas
      await envoyer([bis('2026-01-01', 'oubliée', -6)]).expect(200);
      expect((await numeros()).oubliée).toBe('BQ-2026-0004');
    });

    it('ne changent pas, et ne sont jamais redonnés', async () => {
      await envoyer([bis('2026-01-02', 'A', -1), bis('2026-01-03', 'B', -2)]).expect(200);
      const b = (await lignes()).find((l) => l.libelle === 'B') as LigneBis;
      await envoyer([
        modifier('banqueBis', b.id, { date: '2026-06-03', libelle: 'B modifiée', numero: '' }),
      ]).expect(200);
      expect((await numeros())['B modifiée']).toBe('BQ-2026-0002');
      // remplacée sans son numéro (envoi répété) : elle le garde
      await envoyer([
        remplacer('banqueBis', b.id, { date: '2026-06-03', libelle: 'B', montant: -2 }),
      ]).expect(200);
      expect((await numeros()).B).toBe('BQ-2026-0002');
      await envoyer([supprimer('banqueBis', b.id)]).expect(200);
      await envoyer([bis('2026-01-04', 'C', -3)]).expect(200);
      expect((await numeros()).C).toBe('BQ-2026-0003');
    });

    it('laissent le comptable taper le sien, et sautent ceux qui sont pris', async () => {
      await envoyer([
        bis('2026-01-02', 'à lui', -1, { numero: 'bq-2026-0001' }),
        bis('2026-01-03', 'suite', -2),
        bis('2026-01-04', 'encore', -3, { numero: 'F 12' }),
      ]).expect(200);
      expect(await numeros()).toEqual({
        'à lui': 'bq-2026-0001',
        suite: 'BQ-2026-0002',
        encore: 'F 12',
      });
    });

    it('restent uniques quand deux envois partent en même temps', async () => {
      await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          envoyer([bis('2026-01-02', `a${i}`, -1), bis('2026-01-02', `b${i}`, -1)]).expect(200),
        ),
      );
      const N = Object.values(await numeros());
      expect(new Set(N).size).toBe(12);
      expect([...N].sort().at(-1)).toBe('BQ-2026-0012');
    });
  });

  it('refuse une ligne fausse, et n’enregistre rien du lot', async () => {
    const V = [{ compte: '6063', ttc: 100, taux: 20, tva: 16.67, recup: 'oui' }];
    for (const [m, message] of [
      [bis('2026-01-02', 'A', -120, { ventilation: V }), 'Il reste 20,00'],
      [bis('hier', 'A', -120), 'date'],
      [bis('2026-01-02', '', -120), 'nom'],
      [bis('2026-01-02', 'A', -0.001), 'montant'],
    ] as const) {
      const r = await envoyer([bis('2026-01-01', 'bonne', -1), m]);
      expect(r.status).toBe(400);
      expect((r.body as { error: string }).error).toBe('banque_bis');
      expect((r.body as { message: string }).message).toContain(message);
    }
    expect(await lignes()).toEqual([]);
    // et le compteur n'a pas avancé
    await envoyer([bis('2026-01-02', 'A', -1)]).expect(200);
    expect(await numeros()).toEqual({ A: 'BQ-2026-0001' });
  });

  it('reprend les opérations de Banque une seule fois, sans rien y changer', async () => {
    const banque = [
      remplacer('banque', 'b1', {
        date: '2026-02-02',
        libelle: 'CB BRICOMAN',
        montant: -120,
        lien: { type: 'other', id: 'fourn' },
      }),
      remplacer('banque', 'b2', { date: '2026-01-02', libelle: 'VIR X', montant: 50, lien: null }),
    ];
    await envoyer(banque).expect(200);
    const avant = (await dossier()).banque;
    const reprendre = async (): Promise<unknown> =>
      (await martin.post(`/societes/${s}/situation/reprise`).expect(200)).body;
    expect(await reprendre()).toEqual({ ajoutees: 2 });
    expect(await reprendre()).toEqual({ ajoutees: 0 });
    expect(await numeros()).toEqual({ 'VIR X': 'BQ-2026-0001', 'CB BRICOMAN': 'BQ-2026-0002' });
    const [l] = await lignes();
    await envoyer([modifier('banqueBis', l?.id ?? '', { libelle: 'corrigée ici' })]).expect(200);
    expect((await dossier()).banque).toEqual(avant);
    // une opération changée dans Banque ne change pas sa ligne, une nouvelle s'ajoute à la demande
    await envoyer([
      modifier('banque', 'b2', { libelle: 'autre' }),
      remplacer('banque', 'b3', { date: '2026-01-05', libelle: 'Y', montant: -3, lien: null }),
    ]).expect(200);
    expect(await reprendre()).toEqual({ ajoutees: 1 });
    expect(Object.keys(await numeros())).not.toContain('autre');
  });

  it('sort les mêmes documents que Comptabilité, faits avec Banque bis', async () => {
    await envoyer([
      regler('societe', { nom: 'Atelier du Lac', siret: '12345678900011' }),
      regler('ouverture', { annee: 2026, nouvelle: 'oui' }),
      bis('2026-01-10', 'VIR CLIENT', 1200, {
        validee: true,
        ventilation: [{ compte: '707', ttc: 1200, taux: 20, tva: 200, recup: 'oui' }],
      }),
      bis('2026-01-12', 'CB BRICOMAN', -120),
      ajouter('factures', { numero: 'F1', date: '2026-01-02', lignes: [{ qte: 1, pu: 999 }] }),
    ]).expect(200);
    const telecharger = (chemin: string) => martin.octets(`/societes/${s}/${chemin}`);

    const fec = await telecharger('situation/exports/fec?annee=2026').expect(200);
    expect(fec.headers['content-disposition']).toContain('123456789FEC20261231.txt');
    const texte = (fec.body as Buffer).toString('utf8');
    expect(texte).toBe(exportFec(dossierSituation(await dossier()), 2026).contenu);
    expect(texte).toContain('BQ-2026-0002');
    expect(texte).not.toContain('999');

    for (const document of ['bilan', 'liasse', 'balance', 'journal', 'tva', 'ventes', 'achats']) {
      for (const [format, debut] of [
        ['csv', ''],
        ['pdf', '%PDF'],
      ] as const) {
        const r = await telecharger(
          `situation/exports/${document}?annee=2026&format=${format}`,
        ).expect(200);
        expect(r.headers['content-disposition'], document).toContain('situation-');
        expect((r.body as Buffer).subarray(0, 4).toString('latin1')).toContain(debut);
      }
    }
    for (const document of ['comptes', 'plaquette'])
      await telecharger(`situation/exports/${document}?annee=2026`).expect(200);
    await martin.get(`/societes/${s}/situation/exports/inconnu`).expect(404);

    const liste = await telecharger('situation/liste?mois=2026-01').expect(200);
    expect(liste.headers['content-disposition']).toContain('pieces-2026-01.pdf');
    await martin.get(`/societes/${s}/situation/liste?mois=2026-13`).expect(400);

    // les documents de Comptabilité, eux, ne comptent pas Banque bis
    const autre = await telecharger('exports/journal?annee=2026').expect(200);
    expect((autre.body as Buffer).toString('utf8')).not.toContain('BRICOMAN');
  });

  describe('« Situation seule »', () => {
    beforeEach(async () => {
      await admin
        .post(`/societes/${s}/modifications`, {
          modifications: [
            remplacer('factures', 'f1', {
              numero: 'F1',
              client: 'CLIENT CACHÉ',
              date: '2026-01-02',
              lignes: [{ desc: 'LIGNE CACHÉE', qte: 1, pu: 10 }],
            }),
            remplacer('banque', 'b1', {
              date: '2026-01-02',
              libelle: 'BANQUE CACHÉE',
              montant: -1,
              lien: null,
            }),
          ],
        })
        .expect(200);
      await ouvrir('seule').expect(200);
    });

    it('ne laisse sortir ni les factures, ni la banque, et n’y écrit pas', async () => {
      expect(JSON.stringify(await dossier())).not.toContain('CACHÉE');
      expect(JSON.stringify(await dossier())).not.toContain('CLIENT CACHÉ');
      for (const liste of ['factures', 'banque', 'pieces', 'clients'])
        expect((await martin.get(`/societes/${s}/donnees/${liste}`).expect(200)).body).toEqual([]);
      await martin.get(`/societes/${s}/donnees/factures/f1`).expect(404);
      for (const m of [
        modifier('factures', 'f1', { payee: true }),
        supprimer('banque', 'b1'),
        ajouter('achats', { date: '2026-01-02', ht: 1 }),
        regler('modeles', {}),
      ])
        expect(await refus(envoyer([m]))).toEqual(ferme(REFUS_SITUATION_SEULE));
      for (const chemin of [
        'exports/fec',
        'calculs/tva',
        'factures/f1/pdf',
        'historique/banque/b1',
      ])
        expect(await refus(martin.get(`/societes/${s}/${chemin}`))).toEqual(
          ferme(REFUS_SITUATION_SEULE),
        );
    });

    it('garde la société, le bilan de départ, les immobilisations et la fin d’année', async () => {
      await envoyer([
        regler('societe', { nom: 'Atelier du Lac' }),
        regler('ouverture', { annee: 2026, nouvelle: 'oui' }),
        regler('situation', { stocks: [{ annee: 2026, montant: 700.5 }] }),
        ajouter('immos', { libelle: 'Machine', compte: '2154', valeur: 1000 }),
        ajouter('odinv', { annee: 2026, type: 'fnp', montant: 10 }),
        bis('2026-01-02', 'A', -1),
      ]).expect(200);
      const d = await dossier();
      expect(d.situation).toEqual({ stocks: [{ annee: 2026, montant: 700.5 }] });
      expect([d.immos.length, d.odinv.length, d.banqueBis.length]).toEqual([1, 1, 1]);
      await martin.get(`/societes/${s}/situation/exports/fec?annee=2026`).expect(200);
      await martin.get(`/societes/${s}/qonto`).expect(200);
    });

    it('reprend quand même les opérations arrivées par Qonto', async () => {
      const r = await martin.post(`/societes/${s}/situation/reprise`).expect(200);
      expect(r.body).toEqual({ ajoutees: 1 });
      expect(await numeros()).toEqual({ 'BANQUE CACHÉE': 'BQ-2026-0001' });
    });

    it('n’ouvre que les fichiers joints ici, ou envoyés par lui', async () => {
      const deposer = async (par: Visiteur, contenu: string): Promise<string> =>
        (
          (
            await par
              .deposer(s, 'papier.pdf', Buffer.from(`%PDF-1.4 ${contenu}`), 'application/pdf')
              .expect(200)
          ).body as { id: string }
        ).id;
      const cache = await deposer(admin, 'facture cachée');
      const sien = await deposer(martin, 'le sien');
      await martin.get(`/fichiers/${cache}`).expect(404);
      await martin.get(`/fichiers/${sien}`).expect(200);
      // citer un fichier caché ne l'ouvre pas
      await envoyer([bis('2026-01-02', 'A', -1, { justif: { id: cache, name: 'x.pdf' } })]).expect(
        404,
      );
      await envoyer([
        bis('2026-01-02', 'A', -1, { justif: { id: sien, name: 'papier.pdf' } }),
      ]).expect(200);
      await admin
        .post(`/societes/${s}/modifications`, {
          modifications: [bis('2026-01-03', 'B', -1, { justif: { id: cache, name: 'y.pdf' } })],
        })
        .expect(200);
      await martin.get(`/fichiers/${cache}`).expect(200);
    });

    it('sa liste de clients dit ce qu’il reste à faire dans Banque bis', async () => {
      const annee = appli.horloge.aujourdhui().slice(0, 4);
      await envoyer([
        bis(`${annee}-01-02`, 'CB BRICOMAN', -120),
        bis(`${annee}-01-03`, 'XYLOPHONE ZED', -5, { papierManquant: true }),
      ]).expect(200);
      const etat = (await martin.get(`/cabinet/clients/${s}/etat`).expect(200)).body as EtatClient;
      expect(etat.points).toEqual([
        { lvl: 'bad', n: 1, go: 'situation', txt: '1 ligne de Banque bis sans compte' },
        { lvl: 'warn', n: 1, go: 'situation', txt: '1 ligne de Banque bis à valider' },
        { lvl: 'warn', n: 1, go: 'situation', txt: '1 papier manquant' },
      ]);
    });
  });
});
