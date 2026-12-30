import { describe, expect, it } from 'vitest';
import {
  type Dossier,
  type Ecriture,
  type LigneBis,
  type PartSaisie,
  type VentilationBis,
  avantEnvoi,
  balance,
  bilanData,
  depuisBanque,
  dossierPourMode,
  dossierSituation,
  dossierVide,
  ecranBalance,
  ecranBis,
  ecranFinAnnee,
  ecranImmos,
  enregistrerBis,
  enregistrerStockCompte,
  enseigneDe,
  entries,
  exportFec,
  exportTableau,
  EXPORTS,
  importerBis,
  liasseB,
  liasseComplete,
  lireBis,
  listeBis,
  memeEnseigne,
  memoireBis,
  modifier,
  ajouter,
  apercuBis,
  nomSituation,
  numeroBis,
  numeroPris,
  partBis,
  proposerBis,
  refusLigneBis,
  refusModification,
  refusSituation,
  regler,
  retirerBis,
  tvaDe,
  tvaMonth,
  tvaSituation,
  validerBis,
  validerComme,
  versBanque,
} from '../src';
import { appliquer } from './appliquer';

// société, enseignes et montants inventés (les noms connus servent seulement à lire un libellé)
let n = 0;
const ligne = (
  date: string,
  libelle: string,
  montant: number,
  plus: Partial<LigneBis> = {},
): LigneBis => {
  n++;
  return {
    id: 'l' + String(n).padStart(3, '0'),
    date,
    libelle,
    montant,
    journal: 'banque',
    numero: numeroBis('banque', +date.slice(0, 4), n),
    ...plus,
  };
};
const part = (compte: string, ttc: number, taux = 0, plus: Partial<VentilationBis> = {}) => ({
  compte,
  ttc,
  taux,
  tva: tvaDe(ttc, taux),
  recup: 'oui',
  ...plus,
});
const validee = (
  date: string,
  libelle: string,
  montant: number,
  V: VentilationBis[],
  plus: Partial<LigneBis> = {},
): LigneBis => ligne(date, libelle, montant, { ventilation: V, validee: true, ...plus });
const dossier = (banqueBis: LigneBis[], plus: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  cfg: { nom: 'Atelier du Lac', siret: '12345678900011' },
  banqueBis,
  ...plus,
});
const proposition = (libelle: string, montant: number, plus: Partial<Dossier> = {}) => {
  const l = ligne('2026-03-04', libelle, montant);
  const d = dossier([l], plus);
  const p = proposerBis(l, memoireBis(d));
  const [v] = p.parts as [PartSaisie];
  return { ...p, compte: v.compte, taux: v.taux, tva: v.tva, recup: v.recup };
};
const journal = (d: Dossier): Ecriture[] => entries(dossierSituation(d), () => true);
const comptes = (E: Ecriture[]) => E.map((e) => [e.j, e.p, e.c, e.de, e.cr]);

describe('ce que le logiciel propose d’après le nom', () => {
  it('propose 20 % récupérables pour un magasin de matériel', () => {
    expect(proposition('CB BRICOMAN MASSY 03/03', -120)).toMatchObject({
      compte: '6063',
      taux: 20,
      tva: 20,
      recup: 'oui',
      etat: 'sur',
    });
  });

  it('ne récupère pas la TVA des trains, des taxis et des hôtels', () => {
    for (const nom of ['SNCF VOYAGEURS', 'UBER TRIP', 'TAXI G7', 'HOTEL DU LAC']) {
      expect(proposition(nom, -110)).toMatchObject({
        compte: '6251',
        taux: 10,
        tva: 10,
        recup: 'non',
        etat: 'sur',
      });
    }
  });

  it('demande de vérifier un restaurant, du carburant, une location de voiture', () => {
    expect(proposition('RESTAURANT LE COQ', -55)).toMatchObject({
      compte: '6256',
      taux: 10,
      tva: 5,
      recup: 'oui',
      etat: 'verifier',
    });
    expect(proposition('TOTALENERGIES STATION 12', -60)).toMatchObject({
      compte: '6061',
      taux: 20,
      recup: '80',
      etat: 'verifier',
    });
    expect(proposition('LLD AUTO MARS', -360)).toMatchObject({ compte: '6135', recup: 'non' });
    // le même compte sert à l'électricité, dont la TVA se récupère en entier
    expect(proposition('EDF CLIENTS PRO', -60)).toMatchObject({ compte: '6061', recup: 'oui' });
  });

  it('ne met pas de TVA sur une assurance, un impôt, un prêt ou un frais de banque', () => {
    for (const nom of ['MAAF ASSURANCES', 'DGFIP IMPOT', 'ECHEANCE PRET 4', 'COMMISSION CARTE'])
      expect(proposition(nom, -50)).toMatchObject({ taux: 0, tva: 0 });
  });

  it('met en attente un nom inconnu, et propose une vente pour un encaissement', () => {
    expect(proposition('XYLOPHONE ZED', -50)).toMatchObject({
      compte: '471',
      taux: 0,
      etat: 'inconnu',
    });
    expect(proposition('VIR CLIENT MARTIN', 1200)).toMatchObject({
      compte: '707',
      taux: 20,
      tva: 200,
      etat: 'verifier',
    });
  });

  it('compte un salaire en charge seulement s’il n’y a pas de bulletins', () => {
    expect(proposition('VIR SALAIRE MARS', -1500)).toMatchObject({ compte: '6411' });
    expect(proposition('URSSAF ILE DE FRANCE', -700)).toMatchObject({ compte: '6451' });
    const paie = [{ id: 'p1', mois: '2026-03', brut: 2000, net: 1500 }];
    expect(proposition('VIR SALAIRE MARS', -1500, { paie })).toMatchObject({ compte: '421' });
    expect(proposition('URSSAF ILE DE FRANCE', -700, { paie })).toMatchObject({ compte: '431' });
  });

  it('suit d’abord une règle écrite dans Banque', () => {
    const cfg = { regles: [{ mot: 'xylophone', compte: '6231' }] };
    expect(proposition('XYLOPHONE ZED', -120, { cfg })).toMatchObject({
      compte: '6231',
      taux: 20,
      etat: 'sur',
    });
  });

  it('reconnaît une enseigne malgré la ville, la carte et la date', () => {
    expect(enseigneDe('CB BRICOMAN MASSY 03/03')).toBe('BRICOMAN');
    expect(enseigneDe('PAIEMENT CARTE BRICOMAN ORLY')).toBe('BRICOMAN');
    expect(enseigneDe('RESTAURANT LE COQ')).toBe('RESTAURANT COQ');
    expect(enseigneDe('123 45')).toBe('');
  });
});

describe('ce que le comptable a choisi sert pour la suite', () => {
  const passe = validee('2026-01-10', 'CB TOTAL ORLY', -120, [
    part('6061', 120, 20, { recup: 'oui' }),
  ]);

  it('reprend le compte, le taux et la récupération de la dernière fois', () => {
    const l = ligne('2026-02-10', 'CB TOTAL MASSY', -60);
    expect(proposerBis(l, memoireBis(dossier([passe, l])))).toEqual({
      parts: [{ compte: '6061', libelle: '', ttc: 60, taux: 20, tva: 10, recup: 'oui' }],
      etat: 'sur',
      raison: 'comme la dernière fois',
    });
  });

  it('ne range pas un remboursement comme un achat', () => {
    const l = ligne('2026-02-10', 'TOTAL REMBOURSEMENT', 60);
    expect(proposerBis(l, memoireBis(dossier([passe, l]))).etat).toBe('verifier');
  });

  it('garde les proportions d’une ligne partagée, au centime', () => {
    const repas = validee('2026-01-12', 'BISTROT ZINC', -100, [
      part('6256', 70, 10),
      part('6256', 30, 20, { libelle: 'Alcool' }),
    ]);
    const l = ligne('2026-02-12', 'BISTROT ZINC', -33.33);
    const p = proposerBis(l, memoireBis(dossier([repas, l])));
    expect(p.etat).toBe('verifier');
    expect(p.parts.map((x) => x.ttc)).toEqual([23.33, 10]);
    expect(p.parts.map((x) => x.tva)).toEqual([2.12, 1.67]);
  });

  it('propose les ventes comme la dernière vente validée', () => {
    const vente = validee('2026-01-15', 'VIR DURAND', 1100, [part('706', 1100, 10)]);
    const l = ligne('2026-02-15', 'VIR LEFEBVRE', 220);
    expect(proposerBis(l, memoireBis(dossier([vente, l])))).toMatchObject({
      parts: [{ compte: '706', ttc: 220, taux: 10, tva: 20 }],
      etat: 'verifier',
    });
  });

  it('valide en une fois les lignes choisies, sauf celles sans compte', () => {
    const a = ligne('2026-02-01', 'CB BRICOMAN', -24);
    const b = ligne('2026-02-02', 'XYLOPHONE ZED', -10);
    const d = dossier([a, b]);
    const M = validerBis(d, [a.id, b.id]);
    expect(M).toEqual([
      modifier('banqueBis', a.id, {
        ventilation: [{ compte: '6063', ttc: 24, taux: 20, tva: 4, recup: 'oui' }],
        validee: true,
      }),
    ]);
  });

  it('range toutes les lignes d’une enseigne comme celle qu’on vient de valider', () => {
    const a = ligne('2026-02-01', 'CB ZANZIBAR LILLE', -12);
    const b = ligne('2026-02-02', 'CB ZANZIBAR LYON', -24);
    const c = ligne('2026-02-03', 'ZANZIBAR AVOIR', 24);
    const d = dossier([a, b, c]);
    expect(memeEnseigne(d, a).map((l) => l.id)).toEqual([b.id]);
    const suite = appliquer(
      d,
      validerComme(
        [{ compte: '6063', libelle: '', ttc: 12, taux: 20, tva: 2, recup: 'oui' }],
        memeEnseigne(d, a),
      ),
    );
    expect(suite.banqueBis.find((l) => l.id === b.id)).toMatchObject({
      validee: true,
      ventilation: [{ compte: '6063', ttc: 24, tva: 4 }],
    });
  });
});

describe('ce qu’on peut enregistrer', () => {
  const l = { date: '2026-03-04', libelle: 'CB ZED', montant: -120 };
  const refus = (V: VentilationBis[], montant = -120): string =>
    refusLigneBis({ ...l, montant, ventilation: V });

  it('demande une date, un nom et un montant', () => {
    expect(refusLigneBis({ ...l, date: '2026-13-01' })).toContain('date');
    expect(refusLigneBis({ ...l, libelle: ' ' })).toContain('nom');
    expect(refusLigneBis({ ...l, montant: 0 })).toContain('montant');
    expect(refusLigneBis(l)).toBe('');
  });

  it('demande que la répartition tombe juste, dans des comptes connus', () => {
    expect(refus([part('6063', 100, 20)])).toContain('Il reste 20,00');
    expect(refus([part('6063', 130, 20)])).toContain('de trop');
    expect(refus([part('9999', 120, 20)])).toContain('compte');
    expect(refus([part('6063', 100, 20), part('6256', 20, 10)])).toBe('');
  });

  it('refuse une TVA impossible', () => {
    expect(refus([part('6063', 120, 20, { tva: 40 })])).toContain('20 %');
    expect(refus([part('616', 120, 20)])).toBe('');
    expect(refus([part('421', 120, 20)])).toContain('421');
    expect(refus([part('6063', 120, 19)])).toContain('taux');
    // une vente doit coller à son taux : la déclaration de TVA se fait taux par taux
    expect(refus([part('707', 120, 10, { tva: 20 })], 120)).toContain('une ligne par taux');
    expect(refus([part('707', 60, 20), part('707', 60, 5.5)], 120)).toBe('');
  });

  it('enregistre une saisie, validée d’office', () => {
    const r = enregistrerBis(null, {
      date: '2026-03-04',
      libelle: ' Quincaillerie Zed ',
      montant: -12,
      journal: 'caisse',
      parts: [{ compte: '6063', libelle: '', ttc: 12, taux: 20, tva: 2, recup: 'oui' }],
    });
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.modifications).toEqual([
      ajouter('banqueBis', {
        date: '2026-03-04',
        libelle: 'Quincaillerie Zed',
        montant: -12,
        journal: 'caisse',
        ventilation: [{ compte: '6063', ttc: 12, taux: 20, tva: 2, recup: 'oui' }],
        validee: true,
      }),
    ]);
  });

  it('retrouve la pièce qui porte déjà un numéro', () => {
    const a = ligne('2026-01-01', 'A', -1, { numero: 'BQ-2026-0042' });
    const d = dossier([a]);
    expect(numeroPris(d, 'bq-2026-0042')?.id).toBe(a.id);
    expect(numeroPris(d, 'BQ-2026-0042', a.id)).toBeUndefined();
    expect(numeroPris(d, '')).toBeUndefined();
  });
});

describe('la comptabilité faite avec Banque bis', () => {
  /** Une petite année inventée : ventes à deux taux, achats, caisse, machine, prêt, remboursement. */
  const annee = (): Dossier =>
    dossier(
      [
        validee('2026-01-05', 'APPORT ASSOCIE', 5000, [part('455', 5000)], {
          numero: 'BQ-2026-0001',
        }),
        validee(
          '2026-01-10',
          'VIR CLIENT A',
          2300,
          [part('707', 1200, 20), part('706', 1100, 10)],
          { numero: 'BQ-2026-0002' },
        ),
        validee('2026-02-01', 'BRICOMAN', -120, [part('6063', 120, 20)], {
          numero: 'BQ-2026-0003',
        }),
        validee('2026-02-02', 'STATION ZED', -60, [part('6061', 60, 20, { recup: '80' })], {
          numero: 'BQ-2026-0004',
        }),
        validee('2026-02-03', 'SNCF', -110, [part('6251', 110, 10, { recup: 'non' })], {
          numero: 'BQ-2026-0005',
          papierManquant: true,
        }),
        validee('2026-02-04', 'MACHINES ZED', -1200, [part('2154', 1200, 20)], {
          numero: 'BQ-2026-0006',
        }),
        validee(
          '2026-02-05',
          'LOGICIEL ZED',
          -100,
          [part('651', 100, 20, { recup: 'auto', tva: 20 })],
          { numero: 'BQ-2026-0007' },
        ),
        validee('2026-02-06', 'BRICOMAN AVOIR', 24, [part('6063', 24, 20)], {
          numero: 'BQ-2026-0008',
        }),
        validee('2026-02-07', 'RETRAIT DAB', -200, [part('580', 200)], { numero: 'BQ-2026-0009' }),
        validee('2026-02-07', 'Retrait de la banque', 200, [part('580', 200)], {
          numero: 'CA-2026-0001',
          journal: 'caisse',
        }),
        validee('2026-02-08', 'Café du coin', -11, [part('6256', 11, 10)], {
          numero: 'CA-2026-0002',
          journal: 'caisse',
        }),
        ligne('2026-02-09', 'XYLOPHONE ZED', -40, { numero: 'BQ-2026-0010' }),
      ],
      { ouv: { annee: 2026, nouvelle: 'oui' } },
    );

  it('passe chaque ligne en une seule pièce, avec son numéro', () => {
    const E = journal(annee());
    const piece = (p: string) => comptes(E.filter((e) => e.p === p)).map((x) => x.slice(2));
    expect(piece('BQ-2026-0002')).toEqual([
      ['512', 2300, 0],
      ['707', 0, 1000],
      ['706', 0, 1000],
      ['44571', 0, 300],
    ]);
    // 80 % de la TVA du carburant ; le reste est dans la charge
    expect(piece('BQ-2026-0004')).toEqual([
      ['6061', 52, 0],
      ['44566', 8, 0],
      ['512', 0, 60],
    ]);
    expect(piece('BQ-2026-0005')).toEqual([
      ['6251', 110, 0],
      ['512', 0, 110],
    ]);
    expect(piece('BQ-2026-0006')).toEqual([
      ['2154', 1000, 0],
      ['44562', 200, 0],
      ['512', 0, 1200],
    ]);
    expect(piece('BQ-2026-0007')).toEqual([
      ['651', 100, 0],
      ['44566', 20, 0],
      ['4452', 0, 20],
      ['512', 0, 100],
    ]);
    // un avoir reçu reprend la charge et sa TVA
    expect(piece('BQ-2026-0008')).toEqual([
      ['512', 24, 0],
      ['6063', 0, 20],
      ['44566', 0, 4],
    ]);
    expect(E.filter((e) => e.p === 'CA-2026-0002').map((e) => [e.j, e.c, e.de, e.cr])).toEqual([
      ['CA', '6256', 10, 0],
      ['CA', '44566', 1, 0],
      ['CA', '530', 0, 11],
    ]);
    // sans compte : en attente
    expect(piece('BQ-2026-0010')).toEqual([
      ['471', 40, 0],
      ['512', 0, 40],
    ]);
  });

  it('équilibre le journal, la balance et le bilan', () => {
    const d = dossierSituation(annee());
    const E = entries(d, () => true);
    const somme = (k: 'de' | 'cr') => Math.round(E.reduce((s, e) => s + e[k], 0) * 100);
    expect(somme('de')).toBe(somme('cr'));
    expect(ecranBalance(d, 2026).etat).toBe('Équilibrée');
    const B = bilanData(d, 2026);
    expect(B?.ecart).toBe(0);
    // banque 5 494 + caisse 189 : la caisse est dans les disponibilités
    expect(balance(E).find((b) => b.c === '512')?.solde).toBe(5494);
    expect(balance(E).find((b) => b.c === '530')?.solde).toBe(189);
    expect(B?.banque).toBe(5683);
    expect(B?.attente).toBe(40);
    expect(liasseB(d, 2026).L['210']).toBe(1000);
    expect(liasseB(d, 2026).L['218']).toBe(1000);
  });

  it('compte la TVA sans aucun document joint, à chaque taux', () => {
    const d = dossierSituation(annee());
    // collectée 300 ; déduite : 20 + 8 + 200 − 4 + 1
    expect(tvaMonth(d, 2026, 1)).toMatchObject({ ventesHT: 2000, coll: 300, ded: 0, net: 300 });
    expect(tvaMonth(d, 2026, 2)).toMatchObject({
      coll: 0,
      ded: 225,
      base: 100,
      auto: 20,
      net: -225,
    });
    expect(tvaSituation(d, 2026, 1)).toEqual({
      ventes: [
        { taux: 20, ht: 1000, tva: 200 },
        { taux: 10, ht: 1000, tva: 100 },
      ],
      collectee: 300,
      immobilisations: 200,
      autres: 25,
      baseAuto: 100,
      auto: 20,
      net: 75,
    });
  });

  it('sort tous les documents, avec les mêmes numéros de pièce', () => {
    const d = dossierSituation(annee());
    for (const x of EXPORTS) {
      const e = exportTableau(d, x, 2026, 0);
      expect(e.ok, x).toBe(true);
    }
    expect(liasseComplete(d, 2026)).not.toBeNull();
    const { nom, contenu } = exportFec(d, 2026);
    expect(nom).toBe('123456789FEC20261231.txt');
    const F = contenu.split('\r\n').map((l) => l.split('\t'));
    expect(F.every((l) => l.length === 18)).toBe(true);
    const col = (k: string) => (F[0] as string[]).indexOf(k);
    const lignes = F.slice(1).filter((l) => l[col('PieceRef')] === 'CA-2026-0002');
    expect(lignes).toHaveLength(3);
    expect(new Set(lignes.map((l) => l[col('JournalLib')]))).toEqual(new Set(['Caisse']));
    // chaque compte a au moins trois chiffres, comme le demande l'article A47 A-1 du LPF
    expect(F.slice(1).every((l) => /^\d{3}/.test(l[col('CompteNum')] as string))).toBe(true);
    const ventes = exportTableau(d, 'ventes', 2026, 0);
    expect(ventes.ok && ventes.lignes.slice(1)).toEqual([
      ['BQ-2026-0002', '10/01/2026', 'VIR CLIENT A', '', 2000, 300, 2300, '10/01/2026'],
    ]);
    const achats = exportTableau(d, 'achats', 2026, 0);
    const A = achats.ok ? achats.lignes.slice(1) : [];
    expect(A.map((a) => [a[2], a[4], a[6], a[9]])).toEqual([
      ['BRICOMAN', 100, 20, 'Dossier papier'],
      ['STATION ZED', 52, 8, 'Dossier papier'],
      ['SNCF', 110, 0, 'MANQUANT'],
      ['MACHINES ZED', 1000, 200, 'Dossier papier'],
      ['LOGICIEL ZED', 100, 0, 'Dossier papier'],
      ['BRICOMAN AVOIR', -20, -4, 'Dossier papier'],
      ['Café du coin', 10, 1, 'Dossier papier'],
    ]);
  });

  it('dit combien de lignes restent à valider et de papiers manquent', () => {
    const A = avantEnvoi(dossierSituation(annee()), 2026, 0);
    const textes = A.points.map((p) => p.texte + (p.alerte ?? '') + (p.suite ?? ''));
    expect(textes[0]).toBe(
      '12 lignes dans Banque bis · 1 à valider (comptée avec la proposition du logiciel)',
    );
    expect(textes[1]).toBe("1 sans compte (en compte d'attente 471)");
    expect(textes[2]).toBe('1 papier manquant');
  });

  it('ne compte ni une ligne retirée, ni les factures et la banque du dossier', () => {
    const d = annee();
    const avec: Dossier = {
      ...d,
      factures: [{ id: 'f1', numero: '1', date: '2026-01-02', lignes: [{ qte: 1, pu: 500 }] }],
      achats: [{ id: 'a1', type: 'france', date: '2026-01-02', ht: 100, tva: 20 }],
      banque: [{ id: 'b1', date: '2026-01-02', montant: -120, libelle: 'X', lien: null }],
    };
    expect(comptes(journal(avec))).toEqual(comptes(journal(d)));
    const retiree = appliquer(d, retirerBis(d.banqueBis[2] as LigneBis));
    expect(journal(retiree).some((e) => e.p === 'BQ-2026-0003')).toBe(false);
  });

  it('reprend du dossier la paie, les immobilisations et la fin d’année', () => {
    const d = annee();
    const machine = d.banqueBis[5] as LigneBis;
    const s = dossierSituation({
      ...d,
      paie: [
        { id: 'p1234', mois: '2026-02', salarie: 'Ada Test', brut: 1000, net: 800, cotPat: 300 },
      ],
      immos: [
        {
          id: 'im1',
          libelle: 'Machine',
          compte: '2154',
          valeur: 1000,
          dateAcq: '2026-01-01',
          dateService: '2026-01-01',
          duree: 5,
          mode: 'lineaire',
          bankId: machine.id,
        },
      ],
      odinv: [{ id: 'od1', annee: 2026, type: 'fnp', compte: '6226', montant: 300, cle: 'k' }],
    });
    const B = balance(entries(s, (x) => !!x && x.startsWith('2026')));
    const solde = (c: string) => B.find((b) => b.c === c)?.solde;
    expect(solde('641')).toBe(1000);
    expect(solde('6226')).toBe(300);
    expect(solde('68112')).toBe(200);
    expect(ecranImmos(s, 2026).sansFiche).toEqual([]);
    expect(ecranFinAnnee(s, 2026).journal.length).toBeGreaterThan(0);
    expect(bilanData(s, 2026)?.ecart).toBe(0);
    // sans sa fiche, la machine est signalée
    expect(ecranImmos(dossierSituation(d), 2026).sansFiche.map((b) => b.libelle)).toEqual([
      'MACHINES ZED',
    ]);
  });

  it('prend le stock compté à la main, sinon celui des produits', () => {
    const produits = [{ id: 'p1', nom: 'Vis', stockInit: 10, coutInit: 5 }];
    const d = { ...annee(), produits };
    expect(bilanData(dossierSituation(d), 2026)?.sf).toBe(50);
    const compte = appliquer(
      d,
      [...enregistrerStockCompte(d, 2025, 0)].concat(
        enregistrerStockCompte(
          { ...d, situation: { stocks: [{ annee: 2025, montant: 0 }] } },
          2026,
          700,
        ),
      ),
    );
    const s = dossierSituation(compte);
    const B = bilanData(s, 2026);
    expect(B?.sf).toBe(700);
    expect(B?.ecart).toBe(0);
    const stock = exportTableau(s, 'stock', 2026, 0);
    expect(stock.ok && stock.lignes[1]).toEqual(['', 'Stock compté à la main', '', '', 700]);
    expect(appliquer(compte, enregistrerStockCompte(compte, 2026, null)).situation.stocks).toEqual([
      { annee: 2025, montant: 0 },
    ]);
  });

  it('laisse le dossier ordinaire exactement comme avant', () => {
    const d = {
      ...annee(),
      achats: [{ id: 'a1', type: 'france', date: '2026-01-02', ht: 100, tva: 20 }],
    };
    const sans = { ...d, banqueBis: [], situation: {} };
    expect(entries(d, () => true)).toEqual(entries(sans, () => true));
    expect(bilanData(d, 2026)).toEqual(bilanData(sans, 2026));
    expect(tvaMonth(d, 2026, 1)).toEqual(tvaMonth(sans, 2026, 1));
  });

  it('montre les écritures d’une ligne avant de l’enregistrer, en banque et en caisse', () => {
    const l = {
      id: 'x',
      date: '2026-02-03',
      libelle: 'BRICOMAN',
      montant: -120,
      validee: true,
      ventilation: [{ compte: '6063', ttc: 120, taux: 20, tva: 20, recup: 'oui' }],
    };
    const montants = (caisse: boolean): (string | number)[][] =>
      apercuBis(annee(), caisse ? { ...l, journal: 'caisse' } : l).map((e) => [e.c, e.de, e.cr]);
    expect(montants(false)).toEqual([
      ['6063', 100, 0],
      ['44566', 20, 0],
      ['512', 0, 120],
    ]);
    expect(montants(true).at(-1)).toEqual(['530', 0, 120]);
  });

  it('met « situation » dans le nom des fichiers, sauf celui du FEC', () => {
    expect(nomSituation('journal-2026.csv')).toBe('situation-journal-2026.csv');
    expect(nomSituation('123456789FEC20261231.txt')).toBe('123456789FEC20261231.txt');
  });
});

describe('l’écran Banque bis', () => {
  it('compte les lignes par état et garde les retirées à part', () => {
    const d = dossier([
      validee('2026-01-10', 'VIR CLIENT', 120, [part('707', 120, 20)]),
      ligne('2026-01-11', 'CB BRICOMAN', -24),
      ligne('2026-01-12', 'RESTAURANT LE COQ', -11),
      ligne('2026-01-13', 'XYLOPHONE ZED', -10),
      ligne('2026-01-14', 'DOUBLE', -99, { retiree: true }),
      ligne('2025-12-31', 'AVANT', -5),
    ]);
    const E = ecranBis(d, 2026, 1);
    expect(E.etats).toEqual({ validee: 1, sur: 1, verifier: 1, inconnu: 1 });
    expect(E.lignes.map((x) => x.l.libelle)).toEqual([
      'XYLOPHONE ZED',
      'RESTAURANT LE COQ',
      'CB BRICOMAN',
      'VIR CLIENT',
    ]);
    expect([E.encaissements, E.depenses, E.phrase, E.retirees.length]).toEqual([
      120,
      45,
      '3 lignes à valider sur 4',
      1,
    ]);
  });

  it('donne la liste d’un mois à cocher avec les papiers', () => {
    const d = dossier([
      ligne('2026-03-02', 'B', -2, { numero: 'BQ-2026-0002', papierManquant: true }),
      ligne('2026-03-01', 'A', -1, { numero: 'BQ-2026-0001' }),
      ligne('2026-04-01', 'C', -3, { numero: 'BQ-2026-0003' }),
    ]);
    const L = listeBis(d, '2026-03');
    expect(L.titre).toBe('Pièces de mars 2026');
    expect(L.lignes.slice(1)).toEqual([
      ['BQ-2026-0001', '01/03/2026', 'A', -1, ''],
      ['BQ-2026-0002', '02/03/2026', 'B', -2, 'MANQUANT'],
    ]);
  });

  it('importe un relevé dans l’ordre des dates, sans doubler ce qui est là', () => {
    const d = dossier([
      ligne('2026-01-02', 'CB ZED', -10),
      ligne('2026-01-02', 'CAISSE', -5, { journal: 'caisse' }),
    ]);
    const R = importerBis(d, [
      { date: '2026-01-05', libelle: 'C', montant: 3 },
      { date: '2026-01-02', libelle: 'CB ZED', montant: -10 },
      { date: '2026-01-02', libelle: 'CB ZED', montant: -10 },
      { date: '2026-01-02', libelle: 'CAISSE', montant: -5 },
    ]);
    // deux achats identiques le même jour : un seul était déjà là
    expect(R.doublons).toBe(1);
    expect(
      R.modifications.map((m) => m.op === 'ajouter' && (m.donnees as LigneBis).libelle),
    ).toEqual(['CB ZED', 'CAISSE', 'C']);
  });
});

describe('Banque et Banque bis', () => {
  const plein = (): Dossier => ({
    ...dossier([]),
    achats: [
      {
        id: 'a1',
        type: 'france',
        date: '2026-01-02',
        fournisseur: 'Bistrot',
        ht: 100,
        tva: 12,
        ventilation: [
          { compte: '6256', ht: 60 },
          { compte: '6063', ht: 40 },
        ],
      },
    ],
    factures: [
      {
        id: 'f1',
        numero: 'F1',
        client: 'Zoé',
        date: '2026-01-03',
        taux: 10,
        lignes: [{ qte: 1, pu: 1000 }],
      },
    ],
    pieces: [{ id: 'p1', fileId: 'x', tva: 15, bankId: 'b4' }],
    banque: [
      {
        id: 'b1',
        date: '2026-01-04',
        libelle: 'BISTROT',
        montant: -112,
        lien: { type: 'buy', id: 'a1' },
      },
      {
        id: 'b2',
        date: '2026-01-05',
        libelle: 'VIR ZOE',
        montant: 550,
        lien: { type: 'inv', id: 'f1' },
      },
      {
        id: 'b3',
        date: '2026-01-03',
        libelle: 'SNCF',
        montant: -110,
        lien: { type: 'other', id: 'deplac' },
      },
      {
        id: 'b4',
        date: '2026-01-06',
        libelle: 'QUINCAILLERIE',
        montant: -120,
        lien: { type: 'other', id: 'fourn' },
      },
      { id: 'b5', date: '2026-01-07', libelle: 'CB BRICOMAN', montant: -12, lien: null },
    ],
  });
  const reprise = (d: Dossier): Dossier => appliquer(d, depuisBanque(d).modifications);

  it('reprend ce qui est déjà classé, avec la vraie TVA des factures', () => {
    const d = plein();
    const R = depuisBanque(d);
    expect(R.ajoutees).toBe(5);
    const L = R.modifications.map((m) => (m.op === 'ajouter' ? (m.donnees as LigneBis) : null));
    // dans l'ordre des dates : c'est l'ordre des numéros
    expect(L.map((l) => l?.banqueId)).toEqual(['b3', 'b1', 'b2', 'b4', 'b5']);
    expect(L[1]?.ventilation).toEqual([
      { compte: '6256', ttc: 67.2, taux: 10, tva: 7.2, recup: 'oui' },
      { compte: '6063', ttc: 44.8, taux: 10, tva: 4.8, recup: 'oui' },
    ]);
    // la moitié de la facture est payée : la moitié de sa TVA
    expect(L[2]?.ventilation).toEqual([
      { compte: '707', ttc: 550, taux: 10, tva: 50, recup: 'oui' },
    ]);
    // la TVA lue sur le justificatif, pas 20 % du montant
    expect(L[3]).toMatchObject({ origine: 'facture', ventilation: [{ compte: '6063', tva: 15 }] });
    // Banque déduirait la TVA du train avec sa facture ; ici elle est proposée non récupérable
    expect(L[0]).toMatchObject({
      origine: 'banque',
      ventilation: [{ compte: '6251', recup: 'non' }],
    });
    expect(L[4]?.ventilation).toBeUndefined();
    expect(L.every((l) => !l?.validee)).toBe(true);
  });

  it('ne reprend jamais deux fois la même opération, même retirée ou saisie avant', () => {
    const d = reprise(plein());
    expect(depuisBanque(d).modifications).toEqual([]);
    const retiree = appliquer(d, retirerBis(d.banqueBis[0] as LigneBis));
    expect(depuisBanque(retiree).modifications).toEqual([]);
    // déjà tapée à la main : reconnue, pas ajoutée
    const main = { ...plein(), banqueBis: [ligne('2026-01-07', 'cb bricoman', -12)] };
    const R = depuisBanque(main);
    expect(R.ajoutees).toBe(4);
    expect(R.modifications).toContainEqual(
      modifier('banqueBis', (main.banqueBis[0] as LigneBis).id, { banqueId: 'b5' }),
    );
  });

  it('copie Banque bis dans Banque sans rien changer de ce qui y est classé', () => {
    const d = {
      ...reprise(plein()),
    };
    const saisie = validee('2026-02-01', 'BRICOMAN ORLY', -120, [part('6063', 120, 20)]);
    const dix = validee('2026-02-02', 'VIR MAX', 110, [part('706', 110, 10)]);
    const attente = ligne('2026-02-03', 'XYLOPHONE ZED', -5);
    const caisse = validee('2026-02-04', 'Café', -11, [part('6256', 11, 10)], {
      journal: 'caisse',
    });
    const avant = { ...d, banqueBis: [...d.banqueBis, saisie, dix, attente, caisse] };
    const R = versBanque(avant);
    expect(R).toMatchObject({ ajoutees: 3, classees: 1, aClasser: 3, caisse: 1 });
    const apres = appliquer(avant, R.modifications);
    expect(apres.banque.slice(0, 5)).toEqual(d.banque);
    const nouvelles = apres.banque.slice(5);
    expect(nouvelles.map((b) => [b.libelle, b.montant, b.lien?.id ?? null])).toEqual([
      ['BRICOMAN ORLY', -120, 'fourn'],
      ['VIR MAX', 110, null],
      ['XYLOPHONE ZED', -5, null],
    ]);
    // une deuxième fois : plus rien à ajouter, dans un sens comme dans l'autre
    expect(versBanque(apres).ajoutees).toBe(0);
    expect(depuisBanque(apres).modifications).toEqual([]);
  });
});

describe('qui ouvre la Situation', () => {
  const m = {
    bis: ajouter('banqueBis', {}),
    stock: regler('situation', {}),
    facture: ajouter('factures', {}),
    immo: ajouter('immos', {}),
    societe: regler('societe', {}),
    taux: regler('taux', {}),
  };

  it('ferme l’écriture à qui n’a pas l’onglet', () => {
    expect(refusSituation(null, m.bis)).toContain('Situation');
    expect(refusSituation(null, m.stock)).toContain('Situation');
    expect(refusSituation(null, m.facture)).toBeNull();
    expect(refusSituation('plus', m.bis)).toBeNull();
    expect(refusSituation('plus', m.facture)).toBeNull();
  });

  it('n’ouvre rien d’autre en « Situation seule »', () => {
    for (const x of [m.bis, m.stock, m.immo, m.societe])
      expect(refusSituation('seule', x)).toBeNull();
    for (const x of [m.facture, m.taux])
      expect(refusSituation('seule', x)).toContain('Situation seule');
  });

  it('ne l’ouvre jamais à un client ni à un collaborateur, même avec tous les droits', () => {
    const tout = Object.fromEntries(
      [
        'accueil',
        'ventes',
        'justificatifs',
        'bulletins',
        'banque',
        'achats',
        'stock',
        'resultat',
        'documents',
        'societe',
      ].map((r) => [r, 'faire']),
    ) as never;
    expect(refusModification(tout, m.bis)).toContain('Situation');
    expect(refusModification(tout, m.stock)).toContain('Situation');
  });

  it('ne montre à chacun que ce qui lui est ouvert, avec les mêmes chiffres', () => {
    const d: Dossier = {
      ...dossier([validee('2026-01-10', 'VIR CLIENT', 120, [part('707', 120, 20)])]),
      clients: [{ id: 'c1', nom: 'Zoé' }],
      produits: [{ id: 'p1', nom: 'Vis', stockInit: 10, coutInit: 5 }],
      factures: [
        {
          id: 'f1',
          client: 'Zoé',
          date: '2026-01-02',
          lignes: [{ pid: 'p1', desc: 'Vis', qte: 2, pu: 9 }],
        },
        { id: 'f2', client: 'Zoé', date: '2026-01-02', lignes: [{ desc: 'Pose', qte: 1, pu: 50 }] },
      ],
      achats: [
        {
          id: 'a1',
          type: 'france',
          date: '2026-01-02',
          fournisseur: 'Zed',
          ht: 60,
          tva: 12,
          produits: [{ pid: 'p1', qte: 10 }],
        },
      ],
      banque: [{ id: 'b1', date: '2026-01-02', montant: -1, libelle: 'X', lien: null }],
    };
    expect(dossierPourMode(d, null).banqueBis).toEqual([]);
    expect(dossierPourMode(d, 'plus')).toBe(d);
    const seule = dossierPourMode(d, 'seule');
    expect([seule.banque, seule.clients, seule.factures.length]).toEqual([[], [], 1]);
    expect(JSON.stringify(seule)).not.toContain('Zoé');
    expect(bilanData(dossierSituation(seule), 2026)).toEqual(bilanData(dossierSituation(d), 2026));
  });
});

describe('les parts en comptabilité', () => {
  it('laisse la TVA non récupérée dans la charge', () => {
    const p: PartSaisie = {
      compte: '6251',
      libelle: '',
      ttc: 110,
      taux: 10,
      tva: 10,
      recup: 'non',
    };
    expect(partBis(p)).toMatchObject({ ht: 110, tva: 0, auto: 0 });
    expect(partBis({ ...p, recup: '80' })).toMatchObject({ ht: 102, tva: 8 });
    expect(partBis({ ...p, recup: 'auto', tva: 11 })).toMatchObject({ ht: 110, tva: 0, auto: 11 });
  });

  it('ne propose plus rien une fois la ligne validée', () => {
    const l = validee('2026-01-01', 'SNCF', -110, [part('6251', 110, 10)]);
    expect(lireBis(l, memoireBis(dossier([l]))).etat).toBe('validee');
  });
});
