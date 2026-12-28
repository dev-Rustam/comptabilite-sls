import { describe, expect, it } from 'vitest';
import {
  type ArticleLu,
  type OutilsArticles,
  type Rangee,
  articlesDeIa,
  articlesDuXml,
  articlesEnEurosHt,
  articlesJustes,
  deviseDuTexte,
  lireArticles,
  lireTableau,
  rangeesDePage,
  rangeesDuTexte,
} from '../src';
import { CII_COMPLETE, UBL_COMPLETE } from './factures-completes';

// articles, références et montants inventés
const cases = (...L: string[][]): Rangee[] => L.map((c) => ({ cases: c }));
const court = (L: readonly ArticleLu[]): unknown[] =>
  L.map((l) => [l.designation, l.reference, l.qte, l.montant]);
const lire = (R: Rangee[], ht: number | null, ttc: number | null = null, uneFois = true) =>
  court(lireTableau(R, { ht, ttc }, uneFois));

describe('articles lus dans le tableau d’une facture', () => {
  it('colonnes habituelles : référence, quantité, prix, montant', () => {
    const R = cases(
      ['FACTURE', 'F-2026-014'],
      ['Menuiserie Exemple', '75000 Paris'],
      ['Référence', 'Désignation', 'Qté', 'PU HT', 'Montant HT'],
      ['SPK-80', 'Sprinkler K80 pendant', '10', '12,50 €', '125,00 €'],
      ['VAN-50', 'Vanne DN 50', '2', '1 250,00 €', '2 500,00 €'],
      ['Livraison', '15,00 €'],
      ['Total HT', '2 640,00 €'],
      ['TVA 20 %', '528,00 €'],
      ['Total TTC', '3 168,00 €'],
      ['IBAN', 'FR00 0000 0000'],
    );
    expect(lire(R, 2640, 3168)).toEqual([
      ['Sprinkler K80 pendant', 'SPK-80', 10, 125],
      ['Vanne DN 50', 'VAN-50', 2, 2500],
      ['Livraison', '', 1, 15],
    ]);
  });

  it('prix avant la quantité, unité, taux de TVA et total TTC en trop', () => {
    const R = cases(
      ['Description', 'Prix unitaire', 'Quantité', 'Unité', 'TVA', 'Total HT', 'Total TTC'],
      ['Raccord laiton', '4,00', '3', 'pcs', '20 %', '12,00', '14,40'],
      ['Tube acier', '20,00', '5', 'ml', '20 %', '100,00', '120,00'],
      ['Total', '112,00', '134,40'],
    );
    expect(lire(R, 112)).toEqual([
      ['Raccord laiton', '', 3, 12],
      ['Tube acier', '', 5, 100],
    ]);
  });

  it('remise en %, prix unitaire arrondi, quantité à virgule', () => {
    const R = cases(
      ['Désignation', 'Qté', 'PU', 'Remise', 'Montant'],
      ['Tête verte', '100', '8,00', '10 %', '720,00'],
      ['Joint plat', '300', '0,33', '', '100,00'],
      ['Câble', '2,5', '4,00', '', '10,00'],
    );
    expect(lire(R, 830)).toEqual([
      ['Tête verte', '', 100, 720],
      ['Joint plat', '', 300, 100],
      ['Câble', '', 2.5, 10],
    ]);
  });

  it('nombres à l’anglaise, sans décimales, monnaie à part', () => {
    const R = cases(
      ['Item', 'Description', 'Qty', 'Unit price', 'Amount'],
      ['1', 'Fire sprinkler head K5.6', '1,000', 'USD', '1.250', 'USD', '1,250.00'],
      ['2', 'Check valve', '4', 'USD', '110', 'USD', '440'],
      ['Total', 'USD', '1,690.00'],
    );
    expect(lire(R, null)).toEqual([
      ['Fire sprinkler head K5.6', '', 1000, 1250],
      ['Check valve', '', 4, 440],
    ]);
  });

  it('une seconde ligne de description et une référence sous l’article', () => {
    const R: Rangee[] = [
      { y: 500, cases: ['Désignation', 'Quantité', 'Prix', 'Montant'] },
      { y: 480, cases: ['Sprinkler K80', '10', '12,00', '120,00'] },
      { y: 468, cases: ['pendant 68°C chromé'] },
      { y: 456, cases: ['Réf : SPK-8068'] },
      { y: 440, cases: ['Sprinkler K80', '5', '13,00', '65,00'] },
      { y: 300, cases: ['Merci de votre confiance'] },
      { y: 280, cases: ['Total HT', '185,00'] },
    ];
    expect(lire(R, 185)).toEqual([
      ['Sprinkler K80 pendant 68°C chromé', 'SPK-8068', 10, 120],
      ['Sprinkler K80', '', 5, 65],
    ]);
  });

  it('le nom au-dessus de ses nombres', () => {
    const R = cases(
      ['Désignation', 'Quantité', 'Prix', 'Montant'],
      ['Extincteur à poudre 6 kg'],
      ['4', '30,00', '120,00'],
      ['Total HT', '120,00'],
    );
    expect(lire(R, 120)).toEqual([['Extincteur à poudre 6 kg', '', 4, 120]]);
  });

  it('un tableau sur deux pages, avec un report', () => {
    const R = cases(
      ['Désignation', 'Qté', 'PU', 'Montant'],
      ['Collier', '10', '2,00', '20,00'],
      ['À reporter', '20,00'],
      ['Report', '20,00'],
      ['Désignation', 'Qté', 'PU', 'Montant'],
      ['Tige filetée', '6', '5,00', '30,00'],
      ['Total HT', '50,00'],
    );
    expect(lire(R, 50)).toEqual([
      ['Collier', '', 10, 20],
      ['Tige filetée', '', 6, 30],
    ]);
  });

  it('ce qui n’est pas un article est laissé de côté', () => {
    const R = cases(
      ['Désignation', 'Qté', 'PU', 'Montant'],
      ['Collier', '10', '2,00', '20,00'],
      ['Acompte déjà versé', '5,00'],
      ['Échéance 30/06/2026', '1', '20,00', '20,00'],
      ['Total HT', '20,00'],
      ['Base HT', 'Taux', 'TVA'],
      ['20,00', '20 %', '4,00'],
    );
    expect(lire(R, 20)).toEqual([['Collier', '', 10, 20]]);
    // une lettre sans aucun tableau ne donne rien
    expect(lire(cases(['Bonjour,'], ['Votre relevé du 12/03/2026'], ['3 pages']), 20)).toEqual([]);
  });
});

describe('texte d’une photo, sans colonnes', () => {
  const TEXTE = `FACTURE 2026-7
Désignation Qté PU HT Montant HT
Sprinkler K80 pendant 68 10 12,50 125,00
Vanne papillon 5 1 250,00 6 250,00
Coude 1/2 12 u 3,00 € 36,00 €
Total HT 6 411,00
Total TTC 7 693,20`;

  it('retrouve quantité, prix et montant par le calcul', () => {
    expect(lire(rangeesDuTexte(TEXTE), 6411, null, false)).toEqual([
      ['Sprinkler K80 pendant 68', '', 10, 125],
      ['Vanne papillon', '', 5, 6250],
      ['Coude 1/2', '', 12, 36],
    ]);
  });

  it('deux lectures de la même photo ne doublent pas les articles', () => {
    const deux = rangeesDuTexte(TEXTE + '\n' + TEXTE);
    expect(lire(deux, 6411, null, false)).toHaveLength(3);
    // total inconnu : la lecture la plus complète, une seule fois
    expect(lire(deux, null, null, false)).toHaveLength(3);
    const abimee = TEXTE.replace('12,50 125,00', 'l2,5O l25,OO');
    expect(lire(rangeesDuTexte(abimee + '\n' + TEXTE), 6411, null, false)).toHaveLength(3);
  });

  it('un nombre dans le nom de l’article n’est pas sa quantité', () => {
    const titre = ['Désignation', 'Qté', 'PU', 'Montant'];
    const attendu = [['Vanne DN 50', '', 2, 200]];
    expect(lire(cases(titre, ['Vanne DN 50', '2', '100,00', '200,00']), 200)).toEqual(attendu);
    expect(lire(cases(titre, ['Vanne DN 50', '2', '100', '200']), 200)).toEqual(attendu);
    expect(
      lire(rangeesDuTexte('Désignation Qté PU Montant\nVanne DN 50 2 100,00 200,00'), 200),
    ).toEqual(attendu);
  });

  it('la quantité en tête de ligne', () => {
    const t =
      'Qté Désignation PU Total\n3 Lance incendie 40,00 120,00\n2 Raccord 5,00 10,00\nTotal HT 130,00';
    expect(lire(rangeesDuTexte(t), 130, null, false)).toEqual([
      ['Lance incendie', '', 3, 120],
      ['Raccord', '', 2, 10],
    ]);
  });
});

describe('rangées d’une page de PDF', () => {
  const m = (str: string, x: number, y: number, width = str.length * 5) => ({
    str,
    width,
    transform: [1, 0, 0, 1, x, y],
  });
  it('coupe les cases aux grands blancs et recolle les mots', () => {
    expect(
      rangeesDePage([
        m('Total', 300, 100),
        m('Sprinkler', 20, 200),
        m('K80', 68, 201),
        m('10', 200, 200),
        m('12,', 260, 200),
        m('50', 275, 200),
        m('  ', 90, 200),
      ]),
    ).toEqual([
      { y: 200, cases: ['Sprinkler K80', '10', '12,50'] },
      { y: 100, cases: ['Total'] },
    ]);
  });
});

describe('factures électroniques', () => {
  it('UBL et CII : désignation, référence, quantité, montant', () => {
    for (const xml of [UBL_COMPLETE, CII_COMPLETE]) {
      const L = articlesDuXml(xml);
      expect(L?.devise).toBe('');
      expect(court(L?.lignes ?? [])).toEqual([
        ['Vis 5 × 50', 'V550', 400, 200],
        ['Pose', '', 1.5, 50],
      ]);
    }
    expect(articlesDuXml('<a/>')).toBeNull();
  });
});

describe('de bout en bout', () => {
  const rien = (): never => {
    throw new Error('ne doit pas être appelé');
  };
  const outils = (plus: Partial<OutilsArticles>): OutilsArticles => ({
    texteFichier: rien,
    xmlDuPdf: () => Promise.resolve(null),
    rangeesPdf: () => Promise.resolve([]),
    ocr: rien,
    ...plus,
  });
  const tableau = (montant: string): Rangee[] =>
    cases(['Désignation', 'Qté', 'PU', 'Montant'], ['Collier', '10', '2,00', montant]);

  it('lit le fichier XML, ou celui caché dans le PDF', async () => {
    const xml = await lireArticles(
      'a.xml',
      { ht: 250 },
      outils({ texteFichier: () => Promise.resolve(UBL_COMPLETE) }),
    );
    expect([xml.moyen, xml.juste, xml.lignes.length]).toEqual(['xml', true, 2]);
    const pdf = await lireArticles(
      'a.pdf',
      { ht: 250 },
      outils({ xmlDuPdf: () => Promise.resolve(CII_COMPLETE), rangeesPdf: rien }),
    );
    expect([pdf.moyen, pdf.juste]).toEqual(['xml', true]);
  });

  it('n’appelle pas l’IA quand le total tombe juste, et l’appelle sinon', async () => {
    const lu = await lireArticles(
      'a.pdf',
      { ht: 20 },
      outils({ rangeesPdf: () => Promise.resolve(tableau('20,00')), ia: rien }),
    );
    expect([lu.moyen, lu.juste]).toEqual(['texte', true]);
    const ia = (): Promise<Record<string, unknown>> =>
      Promise.resolve({
        lignes: [
          { designation: 'Collier', quantite: 10, montant_ht: 20 },
          { designation: 'Tige', reference: 'T1', quantite: 2, montant_ht: 30 },
        ],
      });
    const complet = await lireArticles(
      'a.pdf',
      { ht: 50 },
      outils({ rangeesPdf: () => Promise.resolve(tableau('20,00')), ia }),
    );
    expect([complet.moyen, complet.juste, complet.lignes.length]).toEqual(['ia', true, 2]);
    // l'IA en panne : on garde ce qui a été lu
    const panne = await lireArticles(
      'a.pdf',
      { ht: 50 },
      outils({
        rangeesPdf: () => Promise.resolve(tableau('20,00')),
        ia: () => Promise.reject(new Error('non')),
      }),
    );
    expect([panne.moyen, panne.juste, panne.lignes.length]).toEqual(['texte', false, 1]);
  });

  it('un scan ou une photo passe par la lecture d’image ; illisible, la liste est vide', async () => {
    const t = 'Désignation Qté PU Montant\nCollier 10 2,00 20,00\nTotal HT 20,00';
    for (const nom of ['scan.pdf', 'photo.jpg']) {
      const lu = await lireArticles(nom, { ht: 20 }, outils({ ocr: () => Promise.resolve(t) }));
      expect([lu.moyen, lu.juste]).toEqual(['ocr', true]);
    }
    const non = await lireArticles(
      'photo.jpg',
      { ht: 20 },
      outils({ ocr: () => Promise.reject(new Error('x')) }),
    );
    expect(non).toEqual({ lignes: [], moyen: 'ocr', devise: '', juste: false });
  });

  it('une réponse de l’IA mal formée ne donne que ses lignes lisibles', () => {
    expect(articlesDeIa({ lignes: 'non' }).lignes).toEqual([]);
    expect(
      articlesDeIa({
        devise: 'usd',
        lignes: [
          null,
          3,
          { designation: 'A' },
          { designation: 'Vanne', quantite: '2', montant_ht: '10.5' },
        ],
      }),
    ).toEqual({
      devise: 'USD',
      lignes: [{ designation: 'Vanne', reference: '', qte: 2, montant: 10.5 }],
    });
  });
});

describe('montants ramenés en euros hors taxe', () => {
  const L = (montants: number[], devise = '') => ({
    lignes: montants.map((montant, i) => ({
      designation: 'A' + i,
      reference: '',
      qte: 1,
      montant,
    })),
    moyen: 'texte' as const,
    devise,
    juste: true,
  });
  const montants = (r: { lignes: ArticleLu[] }): number[] => r.lignes.map((l) => l.montant);

  it('prix TTC, autre monnaie, avoir', () => {
    expect(montants(articlesEnEurosHt(L([60, 60]), { ht: 100, ttc: 120 }))).toEqual([50, 50]);
    const usd = articlesEnEurosHt(L([100, 100, 100], 'USD'), { ht: 250, ttc: 250 });
    expect(montants(usd)).toEqual([83.34, 83.33, 83.33]);
    expect(usd.note).toContain('USD');
    expect(articlesEnEurosHt(L([100]), { ht: -100, ttc: -120 }).lignes).toMatchObject([
      { qte: -1, montant: -100 },
    ]);
    // un total qui ne tombe pas juste n'est pas « corrigé »
    expect(articlesEnEurosHt(L([70]), { ht: 100, ttc: 120 })).toMatchObject({
      note: '',
      lignes: [{ montant: 70 }],
    });
  });

  it('la monnaie écrite sur le document', () => {
    expect(['Total 12,00 €', 'Total USD 12.00', '$12', 'Montant 12'].map(deviseDuTexte)).toEqual([
      '',
      'USD',
      'USD',
      '',
    ]);
    expect(articlesJustes([], { ht: 0 })).toBe(false);
  });
});
