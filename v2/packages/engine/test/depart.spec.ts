import { describe, expect, it } from 'vitest';
import {
  bilanData,
  casesDePage,
  controleDepart,
  departDepuisCases,
  departDepuisIa,
  dossierVide,
  enregistrerDepart,
  estRefus,
  liasseComplete,
  lireFec,
  lireLiasse,
  messagesFec,
  messagesLiasse,
  ouvertureDepuisDepart,
  proposerDepart,
  questionsFiscales,
  type LectureDepart,
  type LectureRefusee,
} from '../src';
import { appliquer } from './appliquer';

const lu = (x: LectureDepart | LectureRefusee): LectureDepart => {
  if (estRefus(x)) throw new Error(x.refus);
  return x;
};
const montants = (L: LectureDepart): Record<string, number> =>
  Object.fromEntries(Object.entries(L.champs).map(([k, v]) => [k, v.montant]));

const TITRES =
  'JournalCode JournalLib EcritureNum EcritureDate CompteNum CompteLib CompAuxNum CompAuxLib PieceRef PieceDate EcritureLib Debit Credit EcritureLet DateLet ValidDate Montantdevise Idevise';

/** Un FEC inventé : [date, compte, libellé, auxiliaire, nom, débit, crédit]. */
const fec = (
  L: readonly (readonly [string, string, string, string, string, string, string])[],
  sep = '\t',
): string =>
  [
    TITRES.split(' ').join(sep),
    ...L.map(([d, c, l, a, n, de, cr], i) =>
      [
        'OD',
        'Divers',
        String(i + 1),
        d,
        c,
        l,
        a,
        n,
        'P' + i,
        d,
        'x',
        de,
        cr,
        '',
        '',
        d,
        '',
        '',
      ].join(sep),
    ),
  ].join('\r\n');

const ANNEE = [
  ['20250101', '101300', 'Capital', '', '', '0,00', '5000,00'],
  ['20250101', '106100', 'Réserve légale', '', '', '0,00', '500,00'],
  ['20250101', '110000', 'Report', '', '', '0,00', '1200,50'],
  ['20250101', '512000', 'Banque', '', '', '9000,00', '0,00'],
  ['20250101', '218300', 'Matériel', '', '', '3000,00', '0,00'],
  ['20250101', '281830', 'Amortissements', '', '', '0,00', '1000,00'],
  ['20250101', '455100', 'Associé', '', '', '0,00', '4299,50'],
  // l'année : une vente, un achat, la TVA
  ['20250315', '411000', 'Clients', 'CDUPONT', 'Dupont SARL', '1200,00', '0,00'],
  ['20250315', '706000', 'Prestations', '', '', '0,00', '1000,00'],
  ['20250315', '445710', 'TVA collectée', '', '', '0,00', '200,00'],
  ['20250410', '411000', 'Clients', 'CMARTIN', 'Martin', '600,00', '0,00'],
  ['20250410', '706000', 'Prestations', '', '', '0,00', '500,00'],
  ['20250410', '445710', 'TVA collectée', '', '', '0,00', '100,00'],
  ['20250420', '512000', 'Banque', '', '', '600,00', '0,00'],
  ['20250420', '411000', 'Clients', 'CMARTIN', 'Martin', '0,00', '600,00'],
  ['20250601', '606300', 'Fournitures', '', '', '300,00', '0,00'],
  ['20250601', '445660', 'TVA déductible', '', '', '60,00', '0,00'],
  ['20250601', '401000', 'Fournisseurs', 'FOUTILS', 'Outils & Cie', '0,00', '360,00'],
] as const;

describe('lecture du FEC', () => {
  it('range chaque compte dans le bilan de départ, avec sa provenance', () => {
    const L = lu(lireFec(fec(ANNEE), '123456789FEC20251231.txt'));
    expect(L.cloture).toBe('2025-12-31');
    expect(L.siren).toBe('123456789');
    expect(L.alertes).toEqual([]);
    expect(montants(L)).toEqual({
      capital: 5000,
      reserveLegale: 500,
      // report 1 200,50 + ventes 1 500 − fournitures 300
      ran: 2400.5,
      immoBrut: 3000,
      immoAmort: 1000,
      banque: 9600,
      clients: 1200,
      autresCreances: 60,
      fournisseurs: 360,
      cca: 4299.5,
      autresDettes: 300,
    });
    expect(L.champs.ran?.detail).toBe("compte 110 et résultat de l'année (classes 6 et 7)");
    // le client déjà payé n'est plus dans la liste
    expect(L.tiers).toEqual([
      { compte: '401', code: 'FOUTILS', nom: 'Outils & Cie', montant: 360 },
      { compte: '411', code: 'CDUPONT', nom: 'Dupont SARL', montant: 1200 },
    ]);
  });

  it('les immobilisations sont reprises par nature, avec leurs amortissements', () => {
    const L = lu(
      lireFec(
        fec([
          ['20251231', '101000', 'Capital', '', '', '0', '5000'],
          ['20251231', '218200', 'Camion', '', '', '4000', '0'],
          ['20251231', '281820', 'Amortissement', '', '', '0', '1500'],
          ['20251231', '205000', 'Logiciel', '', '', '600', '0'],
          ['20251231', '275000', 'Dépôt de garantie', '', '', '900', '0'],
          ['20251231', '512000', 'Banque', '', '', '1000', '0'],
        ]),
      ),
    );
    expect(L.reponses).toEqual([
      {
        cle: 'immosdepart',
        choix: 'oui',
        montants: { 'transport:brut': 4000, 'transport:amort': 1500, 'incorporel:brut': 600 },
      },
    ]);
    // elles sont enregistrées avec le bilan de départ, et gardent leur provenance
    const R = enregistrerDepart(
      dossierVide(),
      'fec',
      2026,
      { capital: '5000', immoBrut: '4600', immoAmort: '1500', immoFin: '900', banque: '1000' },
      [],
      null,
      L.reponses,
    );
    if (!R.ok) throw new Error(R.message);
    const d = appliquer(dossierVide(), R.modifications);
    expect(questionsFiscales(d, 2026).find((q) => q.cle === 'immosdepart')?.reponse).toMatchObject({
      choix: 'oui',
      source: 'fec',
    });
    const C = liasseComplete(d, 2026)?.cases;
    expect(['C410', 'C460', 'C550', 'C470', 'C480'].map((c) => C?.get(c)?.montant)).toEqual([
      600, 4000, 1500, 0, 900,
    ]);
  });

  it('le bilan de départ repris tombe juste au centime', () => {
    const L = lu(lireFec(fec(ANNEE), '123456789FEC20251231.txt'));
    const d = dossierVide();
    const P = proposerDepart(d, L, 2026);
    expect(P.annee).toBe(2026);
    expect(P.alertes).toEqual([]);
    const saisie = Object.fromEntries(P.champs.map((c) => [c.cle, c.valeur]));
    expect(controleDepart(d, 2026, saisie)).toEqual({
      equilibre: true,
      texte: expect.stringContaining('Ça tombe juste') as string,
    });
    d.ouv = ouvertureDepuisDepart(P.annee, saisie, L.tiers);
    const B = bilanData(d, 2026);
    expect(B?.ecart).toBe(0);
    expect(B?.P['120']).toBe(5000);
    expect(d.ouv.tiers).toHaveLength(2);
  });

  it('séparateur « | », montant et sens, tiers dans le numéro de compte', () => {
    const t = [
      'JournalCode|JournalLib|EcritureNum|EcritureDate|CompteNum|CompteLib|CompAuxNum|CompAuxLib|PieceRef|PieceDate|EcritureLib|Montant|Sens|EcritureLet|DateLet|ValidDate|Montantdevise|Idevise',
      'VE|Ventes|1|20251130|411DURAND|Durand SAS|||F1|20251130|x|120.00|D||||',
      'VE|Ventes|1|20251130|707000|Ventes|||F1|20251130|x|120.00|C||||',
    ].join('\n');
    const L = lu(lireFec(t));
    expect(montants(L)).toEqual({ clients: 120, ran: 120 });
    expect(L.tiers).toEqual([{ compte: '411', code: 'DURAND', nom: 'Durand SAS', montant: 120 }]);
    // sans nom de fichier normalisé : la date de la dernière écriture
    expect(L.cloture).toBe('2025-11-30');
  });

  it('un total de fournisseurs débiteur devient une créance ; un écart est signalé', () => {
    const L = lu(
      lireFec(
        fec([
          ['20251231', '401000', 'Fournisseurs', 'FX', 'X', '50,00', '0,00'],
          ['20251231', '512000', 'Banque', '', '', '0,00', '40,00'],
        ]),
      ),
    );
    expect(montants(L)).toEqual({ banque: -40, autresCreances: 50 });
    expect(L.alertes[0]).toContain('écart 10,00');
  });

  it('un autre fichier est refusé avec une explication', () => {
    expect(lireFec('Date;Libellé;Montant\n01/01/2025;x;3')).toEqual({
      refus: messagesFec.pasUnFec,
    });
    expect(lireFec(fec([]))).toEqual({ refus: messagesFec.vide });
  });
});

/** Des morceaux de PDF placés à la main : [x, y, texte]. */
const page = (L: readonly (readonly [number, number, string])[]) =>
  L.map(([x, y, str]) => ({ str, width: str.length * 5, transform: [1, 0, 0, 1, x, y] }));

const PAGE_A = [
  [200, 800, 'BILAN SIMPLIFIÉ'],
  [450, 800, 'DGFiP N° 2033-A-SD 2026'],
  [50, 780, 'SIRET 123 456 789 00012'],
  [400, 770, 'Exercice N clos le 31/12/2025'],
  [50, 700, 'Immobilisations corporelles *'],
  [300, 700, '028'],
  // « 12 500 » arrive en deux morceaux
  [330, 700, '12'],
  [343, 700, '500'],
  [400, 700, '030'],
  [430, 700, '4 500'],
  [500, 700, '8 000'],
  [50, 690, 'Immobilisations financières'],
  [300, 690, '040'],
  [400, 690, '042'],
  [50, 680, 'Total I'],
  [300, 680, '044'],
  [330, 680, '12 500'],
  [400, 680, '048'],
  [430, 680, '4 500'],
  [500, 680, '8 000'],
  [300, 670, '068'],
  [330, 670, '1 200'],
  [400, 670, '070'],
  // une case vaut 120 : ce n'est pas la case 120
  [300, 660, '072'],
  [330, 660, '120'],
  [400, 660, '074'],
  [300, 650, '084'],
  [330, 650, '9 600'],
  [400, 650, '086'],
  [300, 640, '110'],
  [330, 640, '23 420'],
  [400, 640, '112'],
  [430, 640, '4 500'],
  [500, 640, '18 920'],
  [450, 600, '120'],
  [500, 600, '5 000'],
  [450, 590, '126'],
  [450, 580, '134'],
  [500, 580, '(1 000)'],
  [450, 570, '136'],
  [500, 570, '3 300'],
  [450, 560, '166'],
  [500, 560, '5 320'],
  [350, 550, '169'],
  [380, 550, '700'],
  [450, 550, '172'],
  [500, 550, '1 300'],
  [450, 540, '173'],
  [500, 540, '4 500'],
  [450, 530, '175'],
  [500, 530, '500'],
  [450, 520, '180'],
  [500, 520, '18 920'],
] as const;

describe('lecture de la liasse 2033-A', () => {
  it('associe chaque montant à sa case, même vide ou en plusieurs morceaux', () => {
    const C = casesDePage(page(PAGE_A));
    expect(C).toMatchObject({
      '028': 12500,
      '030': 4500,
      '040': 0,
      '042': 0,
      '072': 120,
      '120': 5000,
      '126': 0,
      '134': -1000,
      '169': 700,
      '172': 1300,
      '173': 4500,
    });
  });

  it('formulaire 2026 : comptes courants en 173, autres dettes en 175', () => {
    const L = lu(lireLiasse([page([[10, 10, 'Page de garde']]), page(PAGE_A)]));
    expect(L).toMatchObject({
      origine: 'liasse',
      cloture: '2025-12-31',
      siren: '123456789',
      alertes: [],
    });
    expect(montants(L)).toEqual({
      capital: 5000,
      ran: 2300,
      immoBrut: 12500,
      immoAmort: 4500,
      banque: 9600,
      clients: 1200,
      autresCreances: 120,
      fournisseurs: 5320,
      cca: 4500,
      autresDettes: 1800,
    });
    expect(L.champs.ran?.detail).toBe('cases 134, 136');
    expect(L.champs.autresDettes?.detail).toBe('cases 172, 175');
  });

  it('lit aussi les immobilisations par nature (2033-C) et les pertes à reporter (2033-D)', () => {
    const C = page([
      [200, 800, 'IMMOBILISATIONS – AMORTISSEMENTS – PLUS-VALUES'],
      [450, 800, 'DGFiP N° 2033-C-SD 2026'],
      [100, 700, '460'],
      [130, 700, '2 500'],
      [200, 700, '462'],
      [230, 700, '9 000'],
      [300, 700, '464'],
      [400, 700, '466'],
      [430, 700, '11 500'],
      [100, 690, '470'],
      [130, 690, '1 000'],
      [200, 690, '472'],
      [300, 690, '474'],
      [400, 690, '476'],
      [430, 690, '1 000'],
      [100, 600, '550'],
      [200, 600, '552'],
      [230, 600, '4 500'],
      [300, 600, '554'],
      [400, 600, '556'],
      [430, 600, '4 500'],
    ]);
    const pertes = (total: string) =>
      page([
        [450, 800, 'DGFiP N° 2033-D-SD 2026'],
        [400, 500, '984'],
        [430, 500, '2 000'],
        [400, 490, '860'],
        [430, 490, '700'],
        [400, 480, '870'],
        [430, 480, total],
      ]);
    expect(lu(lireLiasse([page(PAGE_A), C, pertes('2 700')])).reponses).toEqual([
      {
        cle: 'immosdepart',
        choix: 'oui',
        montants: { 'transport:brut': 11500, 'transport:amort': 4500, 'autres:brut': 1000 },
      },
      { cle: 'deficits', choix: 'oui', montants: { '': 2700 } },
    ]);
    // un total qui ne tombe pas juste n'est pas repris : la question sera posée
    expect(lu(lireLiasse([page(PAGE_A), pertes('9 999')])).reponses).toEqual([]);
    expect(lu(lireLiasse([page(PAGE_A)])).reponses).toEqual([]);
    const sansPerte = page([
      [450, 800, 'DGFiP N° 2033-D-SD 2026'],
      [400, 500, '984'],
      [400, 490, '860'],
      [400, 480, '870'],
    ]);
    expect(lu(lireLiasse([page(PAGE_A), sansPerte])).reponses).toEqual([
      { cle: 'deficits', choix: 'non', montants: {} },
    ]);
  });

  it('ancien formulaire : la case 169 est la part des comptes courants dans la 172', () => {
    const L = departDepuisCases(
      { '084': 1000, '169': 700, '172': 1000, '180': 1000 },
      '2023-12-31',
    );
    expect(montants(L)).toEqual({ banque: 1000, cca: 700, autresDettes: 300 });
  });

  it('un petit écart d’arrondi et un vrai écart ne disent pas la même chose', () => {
    expect(departDepuisCases({ '084': 1000, '120': 999 }, '').alertes).toEqual([
      messagesLiasse.arrondi(1),
    ]);
    expect(departDepuisCases({ '084': 1000, '120': 900 }, '').alertes).toEqual([
      messagesLiasse.ecart(100),
    ]);
  });

  it('régime réel normal ou document sans bilan : refus expliqué', () => {
    expect(lireLiasse([page([[10, 10, 'BILAN - ACTIF DGFiP N° 2050-SD 2026']])])).toEqual({
      refus: messagesLiasse.normal,
    });
    expect(lireLiasse([page([[10, 10, 'Bonjour']])])).toEqual({ refus: messagesLiasse.illisible });
  });

  it('réponse de l’IA', () => {
    const L = lu(
      departDepuisIa({
        trouve: true,
        cloture: '2025-12-31',
        capital: 100,
        banque: 100,
        siren: '1',
      }),
    );
    expect(montants(L)).toEqual({ capital: 100, banque: 100 });
    expect(L).toMatchObject({ cloture: '2025-12-31', siren: '', alertes: [] });
    expect(departDepuisIa({ trouve: false })).toEqual({ refus: messagesLiasse.illisible });
  });
});

describe('ce qui est proposé', () => {
  it('prévient d’un autre SIREN, d’une autre clôture, du stock et des opérations déjà là', () => {
    const d = dossierVide();
    d.cfg = { siret: '99988877700011' };
    d.ouv = { capital: 1000 };
    d.banque = [{ id: 'b1', date: '2024-05-01', libelle: 'x', montant: 1 }];
    const L = departDepuisCases({ '060': 500, '084': 10, '120': 5000 }, '2025-06-30', '123456789');
    const P = proposerDepart(d, L, 2026);
    expect(P.annee).toBe(2026);
    expect(P.alertes.join('\n')).toMatch(/SIREN 123456789[^]*30\/06\/2025[^]*2024[^]*stock/);
    expect(P.champs.find((c) => c.cle === 'capital')).toMatchObject({
      valeur: '5000,00',
      detail: 'case 120',
      avant: expect.stringContaining('1') as string,
    });
  });
});
