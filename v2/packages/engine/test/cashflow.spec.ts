import { describe, expect, it } from 'vitest';
import {
  type Cashflow,
  type CouleurCashflow,
  type Dossier,
  type LigneBanque,
  cacherMontants,
  cashflow,
  changerCouleur,
  dossierVide,
  familleDepense,
  lireDroits,
  moisDuCashflow,
  voitCashflow,
} from '../src';

// société, montants et libellés inventés
const AUJOURDHUI = '2026-12-15';
let n = 0;
const ligne = (date: string, montant: number, cle: string, plus: Partial<LigneBanque> = {}) =>
  ({
    id: `b${++n}`,
    date,
    montant,
    libelle: '',
    lien: cle ? { type: 'other', id: cle } : null,
    ...plus,
  }) as LigneBanque;
const dossier = (banque: LigneBanque[], plus: Partial<Dossier> = {}): Dossier => ({
  ...dossierVide(),
  cfg: { soldeBanque: 10000, soldeDate: AUJOURDHUI },
  banque,
  ...plus,
});
const part = (c: Cashflow, cle: CouleurCashflow) => c.parts.find((p) => p.cle === cle);
const montant = (c: Cashflow, cle: CouleurCashflow): number => part(c, cle)?.montant ?? 0;
const famille = (c: Cashflow, cle: string) =>
  c.parts.flatMap((p) => p.familles).find((f) => f.cle === cle);
/** La même dépense, le 5 de chacun des six mois d'avant. */
const SIX = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
const tousLesMois = (m: number, cle: string): LigneBanque[] =>
  SIX.map((mois) => ligne(`${mois}-05`, m, cle));

describe('le cashflow du mois', () => {
  it('range l’argent du mois en rouge, orange et vert', () => {
    const c = cashflow(
      dossier([
        ligne('2026-12-02', 6000, 'ventes'),
        ligne('2026-12-03', -1000, 'loyer'),
        ligne('2026-12-04', -200, 'carbu', { libelle: 'STATION DU LAC' }),
      ]),
      AUJOURDHUI,
    );
    expect(c).toMatchObject({ mois: '2026-12', nom: 'décembre 2026', enCours: true, solde: 10000 });
    expect(c.parts.map((p) => [p.cle, p.montant])).toEqual([
      ['fixe', 1000],
      ['flexible', 200],
      ['surplus', 10000],
    ]);
    // 5 200 € au 1er du mois, et 6 000 € rentrés depuis
    expect(c.disponible).toBe(11200);
    expect(c.manque).toBe(0);
    expect(c.parts.reduce((s, p) => s + p.pct, 0)).toBe(100);
  });

  it('compte les charges fixes habituelles pas encore payées ce mois-ci, à leur médiane', () => {
    const loyers = tousLesMois(-1000, 'loyer');
    // un mois exceptionnel ne fausse pas l'estimation
    loyers[3] = ligne('2026-09-05', -9000, 'loyer');
    const c = cashflow(dossier([...loyers, ligne('2026-12-01', -90, 'telecom')]), AUJOURDHUI);
    expect(famille(c, 'loyer')).toMatchObject({ paye: 0, avenir: 1000 });
    expect(famille(c, 'telecom')).toMatchObject({ paye: 90, avenir: 0 });
    expect(montant(c, 'fixe')).toBe(1090);
    expect(montant(c, 'surplus')).toBe(9000);
    expect(c.disponible).toBe(10090);
  });

  it('ne compte pas deux fois une charge déjà payée, en tout ou en partie', () => {
    const c = (paye: number) =>
      cashflow(
        dossier([...tousLesMois(-1000, 'loyer'), ligne('2026-12-05', -paye, 'loyer')]),
        AUJOURDHUI,
      );
    expect(famille(c(1000), 'loyer')).toMatchObject({ paye: 1000, avenir: 0 });
    expect(famille(c(400), 'loyer')).toMatchObject({ paye: 400, avenir: 600 });
    expect(famille(c(1300), 'loyer')).toMatchObject({ paye: 1300, avenir: 0 });
  });

  it('retrouve une charge payée tous les trois mois, ou une fois par an', () => {
    const c = cashflow(
      dossier([
        ligne('2025-12-10', -700, '63511'),
        ligne('2026-06-08', -300, 'assur'),
        ligne('2026-09-08', -320, 'assur'),
        // une dépense isolée n'est pas une habitude
        ligne('2026-10-08', -555, '6226'),
      ]),
      AUJOURDHUI,
    );
    expect(famille(c, 'assurances')).toMatchObject({ paye: 0, avenir: 310 });
    expect(famille(c, 'impots')).toMatchObject({ paye: 0, avenir: 700 });
    expect(famille(c, 'honoraires')).toBeUndefined();
  });

  it('estime les charges flexibles sur la médiane de leur total, mois par mois', () => {
    // un hôtel un mois sur deux, un plein l'autre mois : chaque dépense seule aurait une médiane nulle
    const c = cashflow(
      dossier([
        ...SIX.map((m, i) =>
          i % 2
            ? ligne(`${m}-10`, -300, 'deplac')
            : ligne(`${m}-10`, -200, 'carbu', { libelle: 'STATION' }),
        ),
        ligne('2026-12-03', -40, 'repas'),
      ]),
      AUJOURDHUI,
    );
    expect(part(c, 'flexible')).toMatchObject({ montant: 250, paye: 40, avenir: 210 });
    expect(part(c, 'flexible')?.familles.map((f) => f.cle)).toEqual(['repas']);
    expect(c.surMois).toBe(6);
  });

  it('avec un historique court, prend les mois qui existent', () => {
    const c = cashflow(
      dossier([ligne('2026-10-02', -100, 'repas'), ligne('2026-11-02', -300, 'repas')]),
      AUJOURDHUI,
    );
    expect(c.surMois).toBe(2);
    expect(montant(c, 'flexible')).toBe(200);
    expect(cashflow(dossier([]), AUJOURDHUI)).toMatchObject({ surMois: 0, disponible: 10000 });
  });

  it('met le stock et les investissements en noir, sans rien estimer', () => {
    const achat = { id: 'a1', type: 'import', fournisseur: 'Usine inventée', ht: 4000 };
    const c = cashflow(
      dossier(
        [
          ...tousLesMois(-2000, 'marchandises'),
          ligne('2026-12-02', -4000, '', { lien: { type: 'buy', id: 'a1' } }),
          ligne('2026-12-03', -1500, '2183'),
        ],
        { achats: [achat] },
      ),
      AUJOURDHUI,
    );
    expect(part(c, 'stock')).toMatchObject({ montant: 5500, avenir: 0 });
    expect(part(c, 'stock')?.familles.map((f) => [f.cle, f.paye])).toEqual([
      ['marchandises', 4000],
      ['investissements', 1500],
    ]);
    // un mois sans achat de stock : pas de part noire
    expect(part(cashflow(dossier(tousLesMois(-2000, 'marchandises')), AUJOURDHUI), 'stock')).toBe(
      undefined,
    );
  });

  it('montre à part ce qui n’est pas encore classé', () => {
    const c = cashflow(
      dossier([
        ligne('2026-12-02', -70, ''),
        ligne('2026-12-03', -30, 'autre'),
        ligne('2026-12-03', -5, '', { lien: { type: 'buy', id: 'supprime' } }),
      ]),
      AUJOURDHUI,
    );
    expect(part(c, 'aclasser')).toMatchObject({ montant: 105 });
    expect(montant(c, 'surplus')).toBe(10000);
  });

  it('laisse de côté les virements entre comptes, les associés et l’argent rendu à un client', () => {
    const c = cashflow(
      dossier(
        [
          ligne('2026-12-02', -800, 'interne'),
          ligne('2026-12-02', -500, 'perso'),
          ligne('2026-12-02', -60, '', { lien: { type: 'inv', id: 'f1' } }),
        ],
        { factures: [{ id: 'f1' }] },
      ),
      AUJOURDHUI,
    );
    expect(c.parts.map((p) => p.cle)).toEqual(['surplus']);
    expect(c.disponible).toBe(10000);
    expect(c.associes).toBe(500);
  });

  it('dit combien il manque quand l’argent ne suffit pas', () => {
    const c = cashflow(
      dossier([...tousLesMois(-1500, 'salaire'), ligne('2026-12-01', -500, 'loyer')], {
        cfg: { soldeBanque: 300, soldeDate: AUJOURDHUI },
      }),
      AUJOURDHUI,
    );
    expect(c.manque).toBe(1200);
    expect(part(c, 'surplus')).toBeUndefined();
    expect(montant(c, 'fixe')).toBe(2000);
    expect(part(c, 'fixe')?.pct).toBe(100);
  });

  it('sans solde connu, donne les dépenses mais aucun surplus', () => {
    const c = cashflow(dossier([ligne('2026-12-01', -500, 'loyer')], { cfg: {} }), AUJOURDHUI);
    expect(c).toMatchObject({ solde: null, manque: 0 });
    expect(c.parts.map((p) => p.cle)).toEqual(['fixe']);
  });

  it('ajoute au solde connu ce qui a bougé depuis sa date', () => {
    const c = cashflow(
      dossier([ligne('2026-12-01', -500, 'loyer'), ligne('2026-12-12', 900, 'ventes')], {
        cfg: { soldeBanque: 2000, soldeDate: '2026-12-10' },
      }),
      AUJOURDHUI,
    );
    expect(c.solde).toBe(2900);
    expect(c.disponible).toBe(3400);
  });

  it('un mois passé montre ce qui s’est vraiment passé, sans estimation', () => {
    const d = dossier([
      ...tousLesMois(-1000, 'loyer'),
      ligne('2026-11-20', -100, 'repas'),
      ligne('2026-12-02', -2000, 'salaire'),
      ligne('2026-12-03', 500, 'ventes'),
    ]);
    const c = cashflow(d, AUJOURDHUI, '2026-11');
    // au 30 novembre : 10 000 + 2 000 − 500
    expect(c).toMatchObject({ enCours: false, nom: 'novembre 2026', solde: 11500 });
    expect(c.parts.map((p) => [p.cle, p.montant, p.avenir])).toEqual([
      ['fixe', 1000, 0],
      ['flexible', 100, 0],
      ['surplus', 11500, 0],
    ]);
    expect(moisDuCashflow(d, AUJOURDHUI)).toEqual([...SIX, '2026-12']);
    expect(moisDuCashflow(dossier([]), AUJOURDHUI)).toEqual(['2026-12']);
    // une date impossible ou très ancienne, mal lue sur un relevé, ne fait pas une liste sans fin
    const abimees = dossier([ligne('0026-12-02', -5, 'loyer'), ligne('2026-99-02', -5, 'loyer')]);
    expect(moisDuCashflow(abimees, AUJOURDHUI)).toHaveLength(36);
  });

  it('prend les salaires du mois dans les bulletins quand ils sont faits', () => {
    const paie = [
      { id: 'p1', mois: '2026-12', salarie: 'Lou', brut: 2000, net: 1600, cotPat: 500 },
      { id: 'p2', mois: '2026-12', salarie: 'Sam', brut: 1000, net: 800, cotPat: 200 },
    ];
    const d = (banque: LigneBanque[]) => dossier(banque, { paie });
    expect(famille(cashflow(d([]), AUJOURDHUI), 'salaires')).toMatchObject({ avenir: 2400 });
    // le bulletin du mois est plus sûr que l'habitude
    expect(
      famille(cashflow(d(tousLesMois(-5000, 'salaire')), AUJOURDHUI), 'salaires'),
    ).toMatchObject({ avenir: 2400 });
    // tant qu'il en manque par rapport au mois d'avant, l'habitude reste plus prudente
    const deux = [1, 2].map((k) => ({ ...paie[0]!, id: `n${k}`, mois: '2026-11' }));
    const debut = dossier(tousLesMois(-3200, 'salaire'), { paie: [...deux, paie[0]!] });
    expect(famille(cashflow(debut, AUJOURDHUI), 'salaires')).toMatchObject({ avenir: 3200 });
    // un virement relié à la main à un bulletin est un salaire, même pas encore classé
    const vire = ligne('2026-12-10', -1600, '');
    const relie = dossier([vire], { paie: [{ ...paie[0]!, virements: [vire.id] }] });
    expect(famille(cashflow(relie, AUJOURDHUI), 'salaires')).toMatchObject({
      paye: 1600,
      avenir: 0,
    });
  });

  it('compte la TVA du trimestre le mois où elle se paie', () => {
    const vente = {
      id: 'f1',
      date: '2026-11-10',
      taux: 20,
      payee: true,
      datePaiement: '2026-11-10',
      lignes: [{ desc: 'Table', qte: 1, pu: 1000 }],
    };
    const c = (jour: string) =>
      cashflow(dossier([], { factures: [vente], cfg: { soldeBanque: 1, soldeDate: jour } }), jour);
    expect(famille(c('2027-01-10'), 'impots')).toMatchObject({ paye: 0, avenir: 200 });
    expect(famille(c('2026-12-10'), 'impots')).toBeUndefined();
  });
});

describe('la famille de chaque dépense', () => {
  const de = (cle: string, libelle = '', plus: Partial<LigneBanque> = {}) =>
    familleDepense(dossier([]), ligne('2026-12-01', -10, cle, { libelle, ...plus }))
      .map((f) => f.famille)
      .join('+');

  it('suit le compte choisi dans Banque', () => {
    expect(
      ['salaire', 'social', 'loyer', 'energie', 'assur', 'telecom', 'abo', 'impots', 'frais'].map(
        (c) => de(c),
      ),
    ).toEqual([
      'salaires',
      'cotisations',
      'loyer',
      'energie',
      'assurances',
      'telecom',
      'abonnements',
      'impots',
      'banque',
    ]);
    expect(['carbu', 'peage', 'deplac', 'repas', 'vehic', 'fourn'].map((c) => de(c))).toEqual([
      'carburant',
      'deplacements',
      'deplacements',
      'repas',
      'vehicule',
      'fournitures',
    ]);
    expect(de('164')).toBe('emprunts');
    expect(de('6616')).toBe('emprunts');
    expect(de('6231')).toBe('publicite');
    expect(de('6241')).toBe('marchandises');
    expect(de('6211')).toBe('autres');
  });

  it('sépare l’électricité de l’essence, qui ont le même compte', () => {
    expect(de('6061', 'PRLV EDF PRO')).toBe('energie');
    expect(de('carbu', 'PRLV EDF PRO')).toBe('energie');
    expect(de('energie', 'STATION U')).toBe('carburant');
    expect(de('carbu', 'DIVERS')).toBe('carburant');
  });

  it('une note de frais remboursée est flexible, même classée au personnel', () => {
    expect(de('salaire', '', { frais: { genre: 'salarie', id: 's1', nom: 'Lou' } })).toBe('notes');
  });

  it('répartit une opération ventilée, et un achat ventilé payé en plusieurs fois', () => {
    const ventilee = ligne('2026-12-01', -120, 'loyer', {
      ventilation: [
        { compte: '6132', ht: 100 },
        { compte: '6256', ht: 20 },
      ],
    });
    expect(familleDepense(dossier([]), ventilee)).toEqual([
      { famille: 'loyer', montant: 100 },
      { famille: 'repas', montant: 20 },
    ]);
    const achat = {
      id: 'a1',
      type: 'france',
      ht: 300,
      tva: 60,
      ventilation: [
        { compte: '6063', ht: 100 },
        { compte: '607', ht: 200 },
      ],
    };
    const acompte = ligne('2026-12-01', -100, '', { lien: { type: 'buy', id: 'a1' } });
    const parts = familleDepense(dossier([acompte], { achats: [achat] }), acompte);
    // au centime : la dernière part prend le reste
    expect(parts).toEqual([
      { famille: 'fournitures', montant: 33.33 },
      { famille: 'marchandises', montant: 66.67 },
    ]);
  });
});

describe('changer la couleur d’une dépense', () => {
  it('la déplace, et la remettre à sa place ne laisse rien', () => {
    const d = dossier([ligne('2026-12-01', -90, 'carbu', { libelle: 'STATION' })]);
    const r = changerCouleur(d.cfg, 'carburant', 'fixe');
    if (!r.ok) throw new Error(r.message);
    const [m] = r.modifications;
    if (m?.op !== 'regler') throw new Error('réglage attendu');
    expect(m).toMatchObject({ reglage: 'societe', donnees: { soldeBanque: 10000 } });
    const change = { ...d, cfg: m.donnees };
    expect(montant(cashflow(change, AUJOURDHUI), 'fixe')).toBe(90);
    const retour = changerCouleur(change.cfg, 'carburant', 'flexible');
    if (!retour.ok || retour.modifications[0]?.op !== 'regler') throw new Error('retour attendu');
    expect(retour.modifications[0].donnees).toMatchObject({ couleurs: {} });
  });

  it('refuse une dépense inconnue ou qui n’a pas le choix, et ignore un réglage abîmé', () => {
    expect(changerCouleur({}, 'inconnue', 'fixe').ok).toBe(false);
    expect(changerCouleur({}, 'marchandises', 'fixe').ok).toBe(false);
    expect(changerCouleur({}, '__proto__', 'fixe').ok).toBe(false);
    const abime = { soldeBanque: 1, soldeDate: AUJOURDHUI, couleurs: { loyer: 'rose' } };
    const c = cashflow(dossier([ligne('2026-12-01', -5, 'loyer')], { cfg: abime }), AUJOURDHUI);
    expect(montant(c, 'fixe')).toBe(5);
  });
});

describe('qui voit le cashflow, et ce qui se cache', () => {
  it('il contient les salaires : il faut la paie, la banque, les ventes et les achats', () => {
    expect(voitCashflow(null)).toBe(true);
    const ouverts = { banque: 'voir', ventes: 'voir', achats: 'voir' };
    expect(voitCashflow(lireDroits(ouverts))).toBe(false);
    expect(voitCashflow(lireDroits({ ...ouverts, bulletins: 'voir' }))).toBe(true);
  });

  it('remplace chaque montant d’une phrase, sans toucher au reste', () => {
    expect(
      cacherMontants('Collectée 1\u202f234,56\u00a0€ − déductible -20,00\u00a0€. 3 en retard'),
    ).toBe('Collectée ••••\u00a0€ − déductible ••••\u00a0€. 3 en retard');
    expect(cacherMontants('12')).toBe('12');
  });
});
