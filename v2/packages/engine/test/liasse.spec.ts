import { describe, expect, it } from 'vitest';
import {
  type CaseLiasse,
  type Dossier,
  type FabriquePdf,
  type LiasseComplete,
  type QuestionFiscale,
  type ResultatSaisie,
  type SurfacePdf,
  accepterPropositions,
  bilanData,
  casesCorrigees,
  casesDeLaQuestion,
  comptesAnnuels,
  corrigerCase,
  detailComptes,
  dossierVide,
  effectifMoyen,
  enregistrerFiliale,
  etatFiscal,
  euros,
  ficheFiliale,
  impotSur,
  liasseB,
  liasseComplete,
  liasseCompletePdf,
  lignesLiasse,
  messagesQuestion,
  montantLiasse,
  num,
  ouvYear,
  questionsFiscales,
  repondre,
  reponseEnClair,
  reponsesEnClair,
  resultat,
  retirerFiliale,
  saisirCase,
  somme,
  tableauxLiasse,
} from '../src';
import { appliquer } from './appliquer';
import './souffler';
import { jeu, jeuComplet, jeuVentes } from './v1/jeux';

const ok = (R: ResultatSaisie): Extract<ResultatSaisie, { ok: true }> => {
  if (!R.ok) throw new Error(R.message);
  return R;
};
const liasse = (d: Dossier, y = 2026): LiasseComplete => {
  const L = liasseComplete(d, y);
  if (!L) throw new Error('pas de liasse');
  return L;
};
const boite = (L: LiasseComplete, cle: string): CaseLiasse => {
  const c = L.cases.get(cle);
  if (!c) throw new Error('case inconnue : ' + cle);
  return c;
};
const v = (L: LiasseComplete, cle: string): number => boite(L, cle).montant;
/** Plusieurs cases d'un coup : `A068: 1200`. */
const lues = (L: LiasseComplete, ...cles: string[]): Record<string, number> =>
  Object.fromEntries(cles.map((c) => [c, v(L, c)]));
const question = (d: Dossier, cle: string, y = 2026): QuestionFiscale => {
  const q = questionsFiscales(d, y).find((x) => x.cle === cle);
  if (!q) throw new Error('question absente : ' + cle);
  return q;
};
const repondu = (
  d: Dossier,
  cle: string,
  choix: string,
  montants: Record<string, string> = {},
  y = 2026,
): Dossier => appliquer(d, ok(repondre(d, question(d, cle, y), choix, montants)).modifications);

/** Une société inventée, son bilan de départ équilibré et une année simple. */
const societe = (): Dossier => ({
  ...dossierVide(),
  cfg: { nom: 'Négoce des Essais', forme: 'SAS', siret: '12345678900012' },
  ouv: {
    annee: 2026,
    capital: 5000,
    reserveLegale: 500,
    ran: 1500,
    immoBrut: 3000,
    immoAmort: 1000,
    banque: 6000,
    fournisseurs: 1000,
  },
  factures: [
    {
      id: 'f1',
      numero: 'F-2026-0001',
      client: 'Client Inventé',
      date: '2026-02-10',
      lignes: [{ desc: 'Chantier', qte: 1, pu: 60000 }],
      ventilation: [
        { compte: '707', ht: 20000 },
        { compte: '704', ht: 40000 },
      ],
    },
  ],
  banque: [
    // 72 000 − 12 000 : le client doit encore 12 000
    {
      id: 'b1',
      date: '2026-03-01',
      libelle: 'VIR CLIENT',
      montant: 60000,
      lien: { type: 'inv', id: 'f1' },
    },
    {
      id: 'b2',
      date: '2026-03-02',
      libelle: 'LOYER',
      montant: -9000,
      lien: { type: 'other', id: '6132' },
    },
    {
      id: 'b3',
      date: '2026-03-03',
      libelle: 'ANTAI AMENDE',
      montant: -135,
      lien: { type: 'other', id: '6582' },
    },
    {
      id: 'b4',
      date: '2026-03-04',
      libelle: 'TAXE VEHICULES',
      montant: -600,
      lien: { type: 'other', id: '63514' },
    },
    {
      id: 'b5',
      date: '2026-03-05',
      libelle: 'DON ASSOCIATION FICTIVE',
      montant: -200,
      lien: { type: 'other', id: '6238' },
    },
    {
      id: 'b6',
      date: '2026-01-01',
      libelle: 'GARAGE FICTIF',
      montant: -30000,
      lien: { type: 'other', id: '2182' },
    },
  ],
  immos: [
    {
      id: 'v1',
      libelle: 'Berline',
      compte: '2182',
      valeur: 30000,
      dateAcq: '2026-01-01',
      dateService: '2026-01-01',
      duree: 5,
      mode: 'lineaire',
    },
  ],
});

describe('la liasse complète suit la comptabilité', () => {
  it('même résultat et même impôt que la v1, et les deux côtés du bilan égaux', () => {
    const jeux = [1, 2, 3, 4, 5, 6].flatMap((g) => [jeu(g), jeuComplet(g), jeuVentes(g)]);
    let vues = 0;
    for (const d of jeux) {
      for (const y of [2025, 2026, 2027]) {
        const L = liasseComplete(d, y);
        const B = bilanData(d, y);
        expect(L === null).toBe(B === null);
        if (!L || !B) continue;
        vues++;
        const R = resultat(d, y);
        expect(L.avantImpot).toBe(R.res);
        // un bilan de départ faux garde son écart ; l'arrondi, lui, n'en ajoute pas
        const K = comptesAnnuels(d, L.y0, y);
        const solde = (re: RegExp): number => somme(detailComptes(K, re, L.y0, y));
        // la v1 oubliait un 486 créditeur et un 487 débiteur (repris du bilan de départ)
        const ecart = B.ecart + Math.min(0, solde(/^486/)) + Math.max(0, solde(/^487/));
        expect(L.ecartComptes).toBeCloseTo(ecart, 2);
        expect(L.ecart).toBe(euros(ecart));
        expect(v(L, 'B310')).toBe(euros(R.res) - L.impot);
        expect(v(L, 'A136')).toBe(v(L, 'B310'));
        if (L.y0 === y) expect(Math.abs(L.impot - R.is)).toBeLessThanOrEqual(1);
        // les cases que la v1 calculait aussi : au plus l'arrondi d'écart
        const l = liasseB(d, y).L;
        for (const k of ['234', '236', '242', '244', '250', '252', '280', '290', '294']) {
          expect(Math.abs(v(L, 'B' + k) - num(l[k])), `${y} ${k}`).toBeLessThanOrEqual(1.5);
        }
      }
    }
    expect(vues).toBeGreaterThan(20);
  });

  it('chaque total est la somme de ses cases, et chaque fin d’année le début de la suivante', () => {
    const d = jeuComplet(3);
    const L = liasse(d, 2026);
    for (const [debut, plus, moins, fin] of [
      ['C490', 'C492', 'C494', 'C496'],
      ['C570', 'C572', 'C574', 'C576'],
      ['D680', 'D682', 'D684', 'D686'],
    ] as const) {
      expect(v(L, debut) + v(L, plus) - v(L, moins)).toBe(v(L, fin));
    }
    expect(v(L, 'C496')).toBe(v(L, 'A044'));
    expect(v(L, 'A182')).toBe(v(L, 'C492'));
    expect(v(L, 'A154')).toBe(v(L, 'D626'));
    expect(v(L, 'E137')).toBe(v(L, 'E106') + v(L, 'E144') - v(L, 'E152'));
    const avant = liasse(d, 2025);
    for (const [fin, debut] of [
      ['C476', 'C470'],
      ['C566', 'C560'],
      ['C466', 'C460'],
      ['D626', 'D620'],
    ] as const) {
      expect(v(avant, fin)).toBe(v(L, debut));
    }
  });

  it('range chaque montant dans sa case', () => {
    const L = liasse(societe());
    // amortissement de la voiture : 30 000 / 5 ; les travaux (704) vont en services (notice, case 218)
    expect(lues(L, 'B210', 'B214', 'B218', 'B232')).toEqual({
      B210: 20000,
      B214: 0,
      B218: 40000,
      B232: 60000,
    });
    expect(lues(L, 'B242', 'B244', 'B254', 'B262')).toEqual({
      B242: 9200,
      B244: 600,
      B254: 6000,
      B262: 135,
    });
    const avant = 60000 - 9200 - 600 - 6000 - 135;
    expect(L.avantImpot).toBe(avant);
    // 15 % jusqu'à 42 500 €, puis 25 %
    const is = euros(42500 * 0.15 + (avant - 42500) * 0.25);
    expect(lues(L, 'B306', 'B310', 'B324', 'B352', 'B370')).toEqual({
      B306: is,
      B310: avant - is,
      B324: is,
      B352: avant,
      B370: avant,
    });
    expect(lues(L, 'A028', 'A030', 'A068', 'A120', 'A126', 'A134')).toEqual({
      A028: 33000,
      A030: 7000,
      A068: 12000,
      A120: 5000,
      A126: 500,
      A134: 1500,
    });
    expect(lues(L, 'C460', 'C462', 'C466', 'C470', 'C476', 'C552', 'C566')).toEqual({
      C460: 0,
      C462: 30000,
      C466: 30000,
      C470: 3000,
      C476: 3000,
      C552: 6000,
      C566: 1000,
    });
    // la TVA facturée est due : elle est dans les dettes fiscales, en « dont »
    expect(lues(L, 'A169', 'A172', 'D374')).toEqual({ A169: 12000, A172: 12000 + is, D374: 12000 });
    expect(boite(L, 'B244').detail).toEqual([
      { libelle: expect.stringContaining('63514') as string, montant: 600 },
    ]);
    expect(L.ecart).toBe(0);
    expect(L.alertes).toEqual([]);
  });

  it('avant le premier exercice suivi, pas de liasse', () => {
    expect(liasseComplete(societe(), 2025)).toBeNull();
  });

  it('arrondi à l’euro, et montants négatifs entre parenthèses', () => {
    expect([0.5, 0.49, -0.5, -0.49, 1234.5].map(euros)).toEqual([1, 0, -1, 0, 1235]);
    expect(Object.is(euros(-0.2), 0)).toBe(true);
    expect(montantLiasse(1234567)).toBe('1 234 567');
    expect(montantLiasse(-1200)).toBe('(1 200)');
  });
});

describe('les réponses aux questions changent l’impôt', () => {
  it('propose ce que montrent les comptes, et rien ne compte avant d’être accepté', () => {
    let d = societe();
    const avant = liasse(d);
    expect(question(d, 'amendes').proposition).toMatchObject({
      choix: 'oui',
      montants: { '': 135 },
      pourquoi: expect.stringContaining('6582') as string,
    });
    expect(question(d, 'taxevoiture').proposition?.montants).toEqual({ '': 600 });
    expect(question(d, 'dons').proposition?.montants).toEqual({ '': 200 });
    expect(question(d, 'perso').proposition?.choix).toBe('non');
    expect(question(d, 'voiture:v1').proposition).toBeNull();
    expect(v(avant, 'B330')).toBe(0);

    d = appliquer(d, ok(accepterPropositions(d, 2026)).modifications);
    const L = liasse(d);
    expect(lues(L, 'B316', 'B330')).toEqual({ B316: 0, B330: 335 });
    expect(v(L, 'B324')).toBe(L.impot + 600);
    // l'impôt se calcule sur le bénéfice fiscal
    expect(v(L, 'B370')).toBe(avant.avantImpot + 335 + 600);
    expect(L.impot).toBe(impotSur(avant.avantImpot + 935, d.cfg));
    expect(L.ecart).toBe(0);
    expect(L.notes.join()).toContain('Impôt sur les sociétés');
    // seules les questions sans indice restent
    expect(
      questionsFiscales(d, 2026)
        .filter((q) => !q.reponse)
        .map((q) => q.cle),
    ).toEqual(['voiture:v1', 'immosdepart']);
  });

  it('une proposition s’accepte une par une', () => {
    const d = appliquer(societe(), ok(accepterPropositions(societe(), 2026, 'dons')).modifications);
    expect(
      questionsFiscales(d, 2026)
        .filter((q) => q.reponse)
        .map((q) => q.cle),
    ).toEqual(['dons']);
    expect(question(d, 'dons').reponse).toMatchObject({ choix: 'oui', source: 'propose' });
  });

  it('voiture de tourisme : l’amortissement au-dessus de la limite n’est pas déductible', () => {
    let d = societe();
    // 30 000 € et 120 g de CO2 : limite 18 300 €, soit 11 700 / 30 000 des 6 000 € de l'année
    d = repondu(d, 'voiture:v1', 'co2-50');
    expect(v(liasse(d), 'B318')).toBe(2340);
    expect(
      reponseEnClair(d, question(d, 'voiture:v1'), { choix: 'co2-50', montants: {} }),
    ).toContain('2');
    // la réponse vaut aussi pour les années suivantes, et se change
    expect(question(d, 'voiture:v1', 2027).reponse?.choix).toBe('co2-50');
    expect(v(liasse(d, 2027), 'B318')).toBe(2340);
    d = repondu(d, 'voiture:v1', 'non', {}, 2027);
    expect(v(liasse(d, 2027), 'B318')).toBe(0);
    expect(v(liasse(d, 2026), 'B318')).toBe(2340);
    // une voiture électrique à 30 000 € est sous sa limite
    expect(v(liasse(repondu(societe(), 'voiture:v1', 'co2-0')), 'B318')).toBe(0);
  });

  it('les pertes d’avant diminuent l’impôt, puis se reportent d’une année à l’autre', () => {
    let d = societe();
    d.banque = [
      {
        id: 'p',
        date: '2026-04-01',
        libelle: 'PERTE',
        montant: -80000,
        lien: { type: 'other', id: '6226' },
      },
      {
        id: 'q',
        date: '2027-04-01',
        libelle: 'VENTE',
        montant: 90000,
        lien: { type: 'other', id: '758' },
      },
    ];
    d.immos = [];
    d = repondu(d, 'deficits', 'oui', { '': '10000' });
    const L = liasse(d);
    // 60 000 − 80 000
    expect(lues(L, 'B310', 'B306', 'B354', 'B372', 'D982', 'D860', 'D870')).toEqual({
      B310: -20000,
      B306: 0,
      B354: 20000,
      B372: 20000,
      D982: 10000,
      D860: 20000,
      D870: 30000,
    });
    const M = liasse(d, 2027);
    const gain = M.avantImpot;
    expect(gain).toBeGreaterThan(30000);
    expect(lues(M, 'D982', 'B360', 'D983', 'D984', 'D870')).toEqual({
      D982: 30000,
      B360: 30000,
      D983: 30000,
      D984: 0,
      D870: 0,
    });
    expect(M.impot).toBe(impotSur(euros(gain) - 30000, d.cfg));
    expect(v(M, 'A134')).toBe(1500 - 20000);
    expect(M.ecart).toBe(0);
  });

  it('au-dessus d’un million, seule la moitié du bénéfice efface des pertes (art. 209, I du CGI)', () => {
    let d = societe();
    d.factures = [{ ...d.factures[0], id: 'g', lignes: [{ desc: 'x', qte: 1, pu: 3_000_000 }] }];
    d.banque = [];
    d.immos = [];
    d = repondu(d, 'deficits', 'oui', { '': '5000000' });
    const L = liasse(d);
    expect(v(L, 'B360')).toBe(2_000_000);
    expect(v(L, 'B370')).toBe(1_000_000);
    expect(v(L, 'D870')).toBe(3_000_000);
    // et le régime simplifié est dépassé
    expect(L.alertes.join()).toContain('régime simplifié');
  });

  it('répartit les immobilisations du départ, sans dépasser le bilan', () => {
    const d = societe();
    const q = question(d, 'immosdepart');
    expect(repondre(d, q, 'oui', { 'transport:brut': '4000' })).toMatchObject({ ok: false });
    let e = repondu(d, 'immosdepart', 'oui', {
      'transport:brut': '2000',
      'transport:amort': '800',
    });
    let L = liasse(e);
    expect(lues(L, 'C460', 'C470', 'C550', 'C560', 'A028')).toEqual({
      C460: 2000,
      C470: 1000,
      C550: 800,
      C560: 200,
      A028: 33000,
    });
    // le bilan de départ change ensuite : la répartition ne vaut plus, la question revient
    e = { ...e, ouv: { ...e.ouv, immoBrut: 500 } };
    expect(question(e, 'immosdepart').reponse).toBeNull();
    L = liasse(e);
    expect(v(L, 'C470')).toBe(500);
  });

  it('refuse un choix inconnu ou un montant manquant', () => {
    const d = societe();
    const q = question(d, 'amendes');
    expect(repondre(d, q, 'peut-être', {})).toEqual({ ok: false, message: messagesQuestion.choix });
    expect(repondre(d, q, 'oui', { '': '' })).toEqual({
      ok: false,
      message: messagesQuestion.montant,
    });
    expect(repondre(d, q, 'oui', { '': '-5' })).toEqual({
      ok: false,
      message: messagesQuestion.montant,
    });
    // « non » efface le montant donné avant
    const e = repondu(repondu(d, 'amendes', 'oui', { '': '50' }), 'amendes', 'non');
    expect(e.fiscal.reponses).toEqual([
      { annee: 2026, cle: 'amendes', texte: 'non', source: 'saisie' },
    ]);
  });

  it('ventes à l’étranger : proposées d’après le numéro de TVA du client', () => {
    const d = societe();
    d.factures.push({
      id: 'f2',
      numero: 'F-2026-0002',
      client: 'Klient Fiktiv',
      clientTva: 'DE000000000',
      date: '2026-05-01',
      lignes: [{ desc: 'Pièces', qte: 1, pu: 800 }],
      taux: 0,
    });
    expect(question(d, 'etranger').proposition?.montants).toEqual({
      '209': 800,
      '215': 0,
      '217': 0,
    });
    const e = appliquer(d, ok(accepterPropositions(d, 2026, 'etranger')).modifications);
    expect(v(liasse(e), 'B209')).toBe(800);
  });

  it('personnel et loyers : demandés seulement si le 2033-E est à remplir', () => {
    const d = societe();
    d.salaries = [
      { id: 's1', nom: 'A', contrat: 'CDI', entree: '2025-01-01' },
      { id: 's2', nom: 'B', contrat: 'Apprentissage', entree: '2026-09-01' },
      { id: 's3', nom: 'C', contrat: 'Stage', entree: '2026-01-01' },
      { id: 's4', nom: 'D', contrat: 'CDD', entree: '2026-01-01', sortie: '2026-04-15' },
    ];
    // CDI : 4 trimestres ; apprenti : 2 ; CDD : 1 ; stagiaire : aucun
    expect(effectifMoyen(d, 2026)).toBe(1.75);
    expect(effectifMoyen(d, 2026, true)).toBe(0.5);
    expect(() => question(d, 'apprentis')).toThrow();
    const T = tableauxLiasse(d, liasse(d));
    expect(T.find((t) => t.lettre === 'E')?.dispense).toContain('152');

    d.factures = [
      {
        ...d.factures[0],
        id: 'g',
        lignes: [{ desc: 'x', qte: 1, pu: 200000 }],
        ventilation: [],
      },
    ];
    expect(question(d, 'apprentis').proposition?.montants).toEqual({ '657': 0.5, '651': 0 });
    let L = liasse(d);
    expect(lues(L, 'E376', 'E023', 'E106', 'E310')).toEqual({
      E376: 1.75,
      E023: 1.75,
      E106: 200000,
      E310: 0,
    });
    // 200 000 − don et honoraires 200 − amende 135 ; ni loyers longs, ni impôts, ni amortissements
    expect(v(L, 'E137')).toBe(199665);
    expect(tableauxLiasse(d, L).find((t) => t.lettre === 'E')?.dispense).toBe('');
    // 1 000 € de location courte se déduisent
    L = liasse(repondu(d, 'loyers', 'oui', { '': '8000' }));
    expect(lues(L, 'E310', 'E137')).toEqual({ E310: 1000, E137: 198665 });
  });
});

describe('corriger une case', () => {
  it('la correction passe avant le calcul, et se retire', () => {
    let d = societe();
    d = appliquer(d, [corrigerCase(d, 2026, 'A199', 40)]);
    d = appliquer(d, [corrigerCase(d, 2026, 'B330', 1000)]);
    expect(casesCorrigees(d.fiscal, 2026)).toEqual(
      new Map([
        ['A199', 40],
        ['B330', 1000],
      ]),
    );
    const L = liasse(d);
    expect(boite(L, 'B330')).toMatchObject({ montant: 1000, calcule: 0, source: 'tape' });
    expect(v(L, 'B370')).toBe(L.avantImpot + 1000);
    expect(L.ecart).toBe(0);
    expect(casesCorrigees(d.fiscal, 2027).size).toBe(0);
    d = appliquer(d, [corrigerCase(d, 2026, 'B330', null)]);
    expect(boite(liasse(d), 'B330').source).toBe('reponse');
  });

  it('prévient quand une correction décale le bilan', () => {
    const d = societe();
    const L = liasse(appliquer(d, [corrigerCase(d, 2026, 'A068', 11000)]));
    expect(L.ecart).toBe(-1000);
    expect(L.alertes.join()).toContain('Tes corrections décalent le bilan');
  });

  it('une case calculée à zéro mais corrigée à zéro reste marquée', () => {
    const d = societe();
    const L = liasse(appliquer(d, [corrigerCase(d, 2026, 'B262', 0)]));
    expect(boite(L, 'B262')).toMatchObject({ montant: 0, calcule: 135, source: 'tape' });
  });
});

describe('selon la forme de l’entreprise', () => {
  it('entreprise individuelle : pas d’impôt sur les sociétés, ni associés', () => {
    const d = societe();
    d.cfg.forme = 'EI';
    d.ouv = {
      annee: 2026,
      capital: 7000,
      immoBrut: 3000,
      immoAmort: 1000,
      banque: 6000,
      fournisseurs: 1000,
    };
    d.banque.push({
      id: 'b9',
      date: '2026-06-01',
      libelle: 'RETRAIT PERSONNEL',
      montant: -3000,
      lien: { type: 'other', id: '455' },
    });
    const L = liasse(d);
    expect(L.impotSocietes).toBe(false);
    expect(lues(L, 'B306', 'A173', 'A120', 'D399')).toEqual({
      B306: 0,
      A173: 0,
      A120: 4000,
      D399: 3000,
    });
    // travailleur indépendant : le revenu brut social part du bénéfice
    expect(v(L, 'D693')).toBe(v(L, 'B312'));
    expect(L.ecart).toBe(0);
    expect(question(d, 'impot').proposition?.choix).toBe('ir');
    expect(questionsFiscales(d, 2026).map((q) => q.cle)).not.toContain('filiales');
    const T = tableauxLiasse(d, L);
    expect(T.filter((t) => t.dispense).map((t) => t.lettre)).toEqual(['E', 'F', 'G']);
    // l'année d'après, le résultat a rejoint le compte de l'exploitant
    expect(v(liasse(d, 2027), 'A120')).toBe(4000 + v(L, 'B310'));
  });

  it('une EURL choisit : impôt sur les sociétés tant qu’elle n’a pas répondu', () => {
    let d = societe();
    d.cfg.forme = 'EURL';
    expect(question(d, 'impot').proposition).toBeNull();
    expect(liasse(d).impot).toBeGreaterThan(0);
    d = repondu(d, 'impot', 'ir');
    expect(liasse(d).impot).toBe(0);
    expect(liasse(d, 2027).impotSocietes).toBe(false);
    expect(questionsFiscales(societe(), 2026).map((q) => q.cle)).not.toContain('impot');
  });

  it('bien vendu : court terme à l’impôt sur les sociétés, réparti à l’impôt sur le revenu', () => {
    const d = societe();
    d.immos = [
      {
        id: 'm',
        libelle: 'Machine',
        compte: '2154',
        valeur: 10000,
        dateAcq: '2023-01-01',
        dateService: '2023-01-01',
        duree: 10,
        mode: 'lineaire',
        sortie: { date: '2026-12-31', prix: 15000 },
      },
    ];
    d.ouv = { ...d.ouv, immoBrut: 10000, immoAmort: 3000, banque: 1000 };
    let L = liasse(d);
    // amorti de 4 000 en quatre ans : valeur 6 000, vendu 15 000
    expect(lues(L, 'C578', 'C580', 'C582', 'C584', 'C586', 'C587')).toEqual({
      C578: 10000,
      C580: 4000,
      C582: 6000,
      C584: 15000,
      C586: 9000,
      C587: 0,
    });
    expect(v(L, 'A184')).toBe(15000);
    d.cfg.forme = 'EI';
    L = liasse(d);
    // le gain est à court terme à hauteur des amortissements, le reste est taxé à part
    expect(lues(L, 'C586', 'C587', 'B350')).toEqual({ C586: 4000, C587: 5000, B350: 5000 });
  });
});

describe('ce que l’écran demande au moteur', () => {
  it('lit un montant tapé à la main, à l’euro sauf pour un effectif', () => {
    const d = societe();
    const corrige = (cle: string, t: string): number | undefined =>
      casesCorrigees(appliquer(d, ok(saisirCase(d, 2026, cle, t)).modifications).fiscal, 2026).get(
        cle,
      );
    expect(corrige('A068', '1 135,40')).toBe(1135);
    expect(corrige('A068', '1\u202f135,50 €')).toBe(1136);
    expect(corrige('A068', '(250)')).toBe(-250);
    expect(corrige('A068', '-12')).toBe(-12);
    expect(corrige('A068', '0')).toBe(0);
    expect(corrige('E376', '2,5')).toBe(2.5);
    for (const t of ['', '  ', 'abc', '12,3,4', '1e5']) {
      expect(saisirCase(d, 2026, 'A068', t), t).toMatchObject({ ok: false });
    }
  });

  it('chaque question mène à des cases qui existent', () => {
    let vues = 0;
    for (const d of [societe(), ...[1, 2, 3, 4, 5, 6].map((n) => jeuComplet(n))]) {
      for (const y of [2026, 2027]) {
        const L = liasseComplete(d, y);
        for (const q of L ? questionsFiscales(d, y) : []) {
          vues++;
          for (const c of casesDeLaQuestion(q)) expect(L?.cases.has(c), q.cle + ' ' + c).toBe(true);
        }
      }
    }
    expect(vues).toBeGreaterThan(50);
    expect(casesDeLaQuestion(question(societe(), 'amendes'))).toEqual(['B330']);
  });

  it('dit en clair ce que le document a donné', () => {
    expect(
      reponsesEnClair([
        { cle: 'immosdepart', choix: 'oui', montants: { 'transport:brut': 2000 } },
        { cle: 'deficits', choix: 'non', montants: {} },
      ]),
    ).toEqual([
      'tes immobilisations par nature (véhicules, outillage, informatique…)',
      'aucune perte à reporter',
    ]);
    expect(reponsesEnClair([{ cle: 'deficits', choix: 'oui', montants: { '': 500 } }])[0]).toMatch(
      /500,00.*pertes à déduire/,
    );
  });
});

describe('filiales', () => {
  it('ajoute, corrige et retire', () => {
    let d = societe();
    const s = {
      ...ficheFiliale(undefined),
      nom: 'Filiale Fictive',
      forme: 'SARL',
      pourcentage: '60',
    };
    expect(enregistrerFiliale(d, null, { ...s, nom: ' ' })).toMatchObject({ ok: false });
    expect(enregistrerFiliale(d, null, { ...s, pourcentage: '5' })).toMatchObject({ ok: false });
    expect(enregistrerFiliale(d, null, { ...s, siren: '12' })).toMatchObject({ ok: false });
    d = appliquer(d, ok(enregistrerFiliale(d, null, { ...s, siren: '123 456 789' })).modifications);
    expect(question(d, 'filiales').reponse?.choix).toBe('oui');
    const G = tableauxLiasse(d, liasse(d)).find((t) => t.lettre === 'G');
    expect(G?.neant).toBe(false);
    expect(G?.fiches[0]?.champs).toContainEqual(['% de détention', '60 %']);
    d = appliquer(
      d,
      ok(
        enregistrerFiliale(d, 0, { ...ficheFiliale(d.fiscal.filiales?.[0]), pourcentage: '33,33' }),
      ).modifications,
    );
    expect(d.fiscal.filiales).toEqual([
      {
        nom: 'Filiale Fictive',
        forme: 'SARL',
        siren: '123456789',
        pourcentage: 33.33,
        pays: 'France',
      },
    ]);
    // « non » ne passe pas tant que la liste n'est pas vide
    expect(repondre(d, question(d, 'filiales'), 'non', {})).toMatchObject({ ok: false });
    d = appliquer(d, [retirerFiliale(d, 0)]);
    expect(question(d, 'filiales').reponse).toBeNull();
    d = appliquer(d, ok(repondre(d, question(d, 'filiales'), 'non', {})).modifications);
    expect(question(d, 'filiales').reponse?.choix).toBe('non');
  });
});

describe('tableaux, fichier CSV et PDF', () => {
  const complet = (): Dossier => {
    const d = societe();
    d.fiscal = {
      parts: 500,
      associes: [
        { genre: 'personne', titre: 'MME', nom: 'MARTIN', prenom: 'Marie', parts: 455 },
        { genre: 'personne', titre: 'M', nom: 'PETIT', prenom: 'Paul', parts: 45 },
      ],
    };
    return d;
  };

  it('toutes les cases affichées existent, et toutes les cases calculées sont affichées', () => {
    const d = complet();
    const L = liasse(d);
    const montrees = new Set(
      tableauxLiasse(d, L).flatMap((t) =>
        t.blocs.flatMap((b) => b.lignes.flatMap((l) => l.cellules.map((c) => c?.cle ?? ''))),
      ),
    );
    montrees.delete('');
    expect([...montrees].filter((c) => !L.cases.has(c))).toEqual([]);
    expect([...L.cases.keys()].filter((c) => !montrees.has(c))).toEqual([]);
  });

  it('seuls les associés à 10 % ou plus sont détaillés', () => {
    const d = complet();
    const F = tableauxLiasse(d, liasse(d)).find((t) => t.lettre === 'F');
    expect(F?.fiches.map((f) => f.titre)).toEqual(['Marie MARTIN']);
    expect(F?.fiches[0]?.champs).toContainEqual(['% de détention', '91 %']);
    expect(F?.blocs[0]?.lignes.at(-1)?.cellules.map((c) => c?.montant)).toEqual([2, 500]);
  });

  it('CSV : une ligne par case remplie', () => {
    const d = complet();
    const R = lignesLiasse(d, liasse(d));
    expect(R[0]).toEqual(['Tableau', 'Case', 'Rubrique', 'Colonne', 'Montant', 'Origine']);
    expect(R).toContainEqual([
      '2033-A',
      '068',
      'Clients et comptes rattachés',
      'Brut',
      12000,
      'Calculé',
    ]);
    expect(R.filter((l) => l[0] === '2033-G')).toContainEqual(['2033-G', '', 'Néant', '', '', '']);
  });

  it('PDF : une page au moins par tableau, rien hors de la page', () => {
    const pages: string[][] = [[]];
    const y: number[] = [];
    const P = new Proxy(
      {
        text: (t: string, _x: number, h: number) => {
          pages.at(-1)?.push(t);
          y.push(h);
        },
        addPage: () => pages.push([]),
        splitTextToSize: (t: string) => [t],
      },
      { get: (o, k) => (Reflect.get(o, k) as unknown) ?? (() => undefined) },
    ) as unknown as SurfacePdf;
    const nouveau: FabriquePdf = () => P;
    const R = liasseCompletePdf(nouveau, complet(), 2026);
    expect(R).toMatchObject({ ok: true, nom: 'liasse-2033-2026.pdf' });
    const titres = pages.map((p) => p[0] ?? '');
    for (const l of 'ABCDEFG') expect(titres.some((t) => t.startsWith('2033-' + l))).toBe(true);
    expect(Math.max(...y)).toBeLessThan(292);
    expect(pages.flat()).toContain('12 000');
    expect(pages.flat().join()).not.toMatch(/undefined|NaN/);
    expect(liasseCompletePdf(nouveau, complet(), 2025).ok).toBe(false);
  });
});

describe('les questions dans l’avancement', () => {
  it('une question sans réponse montre la proposition, puis la réponse', () => {
    const d = societe();
    const point = (e: Dossier) =>
      etatFiscal(e, 2026)
        .groupes.flatMap((g) => g.points)
        .find((p) => p.cle === 'question-amendes');
    expect(point(d)).toMatchObject({ rempli: false, action: 'question' });
    expect(point(d)?.manque).toContain('Proposé : Oui : 135,00');
    const e = appliquer(d, ok(accepterPropositions(d, 2026, 'amendes')).modifications);
    expect(point(e)).toMatchObject({ rempli: true, source: 'Proposé, accepté par toi' });
  });

  it('le premier exercice suivi d’un dossier vide pose peu de questions', () => {
    const d = dossierVide();
    expect(ouvYear(d, 2026)).toBe(2026);
    expect(questionsFiscales(d, 2026).map((q) => q.cle)).toEqual([
      'amendes',
      'perso',
      'dons',
      'deficits',
      'filiales',
    ]);
  });
});
