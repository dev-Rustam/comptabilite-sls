import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FORMES,
  apercuPdf,
  estRelevePdf,
  hash,
  importLines,
  lignesAImporter,
  messagesEntreprise,
  messagesImport,
  numeroEntreprise,
  numeroValide,
  parseCsv,
  parseEnt,
  parsePdf,
  texteCsv,
  tvaIntra,
  type Dossier,
  type MorceauReleve,
  type OperationLue,
  type OperationPdf,
  dossierVide,
} from '../../src';
import { chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, hasard, jeu } from './jeux';

/** Relevés CSV d'essai (opérations inventées). */
const CSVS: [string, string][] = [
  [
    'format Qonto (montant signé)',
    `Date de l'opération;Libellé;Montant;Devise
12/03/2026 10:15:02;CB QUINCAILLERIE DUPRE;-120,00;EUR
13/03/2026;VIR SEPA  CLIENT   INVENTE;1 500,60;EUR
14/03/2026;"Libellé; avec ""guillemets""";-0,50;EUR
`,
  ],
  [
    'format débit / crédit',
    `Date,Libellé,Débit,Crédit
2026-03-12,PRLV EDF PRO,89.90,
2026-03-13,VIR RECU,,250.00
2026-03-14T08:00:00,FRAIS,"-3,20",
2026-03-15,VIDE,,
`,
  ],
  [
    'titres après un en-tête de banque, tabulations',
    `Banque Inventée\tCompte courant\n\nDate opération\tDate valeur\tDétail\tMontant\n01-02-26\t02-02-26\tLOYER\t-800\n1.2.2026\t2.2.2026\tREMISE CHEQUE\t+1200,5\nPas une date\t\tTOTAL\t400,5\n`,
  ],
  [
    'anglais',
    `date,description,amount\n2026-01-05,Stripe payout,"1,234.50"\n2026-01-06,Fee,-2.5\n`,
  ],
  ['marque UTF-8 et retours Windows', `\ufeffDate;Libelle;Montant\r\n05/01/2026;ACHAT;-10,00\r\n`],
  [
    'sans retour final',
    `Date;Libellé;Débit;Crédit\n05/01/2026;ACHAT;10,00;\n06/01/2026;VENTE;;30,00`,
  ],
  ['bénéficiaire et tiers', `Date;Tiers;Montant\n05/01/26;Fournisseur Inventé;-10\n`],
  ['sans colonne libellé', `Date;Montant\n05/01/2026;-10\n`],
  ['sans titres', `05/01/2026;ACHAT;-10,00\n`],
  ['vide', ``],
  ['titres seuls', `Date;Libellé;Montant\n`],
  ['guillemet non fermé', `Date;Libellé;Montant\n05/01/2026;"ACHAT;-10,00\n06/01/2026;SUITE;-5\n`],
];

function csvAuHasard(graine: number): string {
  const h = hasard(graine);
  const sep = h.choix([';', ',', '\t']);
  const titres = h.choix([
    ['Date', 'Libellé', 'Montant'],
    ['Date opération', 'Description', 'Débit', 'Crédit'],
    ['Date', 'Intitulé', 'Montant', 'Solde'],
    ['date', 'label', 'amount'],
    ['Jour', 'Libellé', 'Montant'],
  ]);
  const lignes = [titres.join(sep)];
  const n = h.entier(0, 15);
  for (let i = 0; i < n; i++) {
    const iso = h.date(2025, 2027);
    const date = h.choix([
      iso,
      iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4),
      iso.slice(8) + '.' + iso.slice(5, 7) + '.' + iso.slice(2, 4),
      iso + ' 10:00',
      '',
      'total',
    ]);
    const m = h.montant(0, 3000);
    const montant = h.choix([
      String(m),
      String(m).replace('.', ','),
      '-' + String(m).replace('.', ','),
      '',
      '0',
      '"1 234,56"',
    ]);
    const libelle = h.choix([
      'CB  ACHAT',
      'VIR SEPA CLIENT',
      '"AVEC' + sep + 'SEPARATEUR"',
      'PRLV',
      '',
    ]);
    const cases =
      titres.length === 4 && titres[2] === 'Débit'
        ? [date, libelle, h.chance(0.5) ? montant : '', h.chance(0.5) ? montant : '']
        : [date, libelle, montant, '10'];
    lignes.push(cases.slice(0, titres.length).join(sep));
  }
  return lignes.join(h.choix(['\n', '\r\n'])) + h.choix(['', '\n']);
}

describe('import bancaire : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
  });
  afterAll(() => v1?.fermer());

  it.each(CSVS)('CSV : %s', (_, csv) => {
    expect(parseCsv(csv)).toEqual(v1.appeler('parseCsv', csv));
  });

  it('CSV : exemples connus', () => {
    expect(parseCsv(CSVS[0]?.[1] ?? '')).toEqual([
      { date: '2026-03-12', libelle: 'CB QUINCAILLERIE DUPRE', montant: -120 },
      { date: '2026-03-13', libelle: 'VIR SEPA CLIENT INVENTE', montant: 1500.6 },
      { date: '2026-03-14', libelle: 'Libellé; avec "guillemets"', montant: -0.5 },
    ]);
    expect(parseCsv(CSVS[1]?.[1] ?? '')).toEqual([
      { date: '2026-03-12', libelle: 'PRLV EDF PRO', montant: -89.9 },
      { date: '2026-03-13', libelle: 'VIR RECU', montant: 250 },
      { date: '2026-03-14', libelle: 'FRAIS', montant: -3.2 },
    ]);
    expect(parseCsv('05/01/2026;ACHAT;-10,00')).toBeNull();
  });

  it('300 CSV tirés au hasard', () => {
    const csvs = Array.from({ length: 300 }, (_, i) => csvAuHasard(i + 1));
    const attendu = v1.appeler<unknown[]>('__map', 'parseCsv', csvs);
    let lues = 0;
    csvs.forEach((csv, i) => {
      const r = parseCsv(csv);
      expect(r, csv).toEqual(attendu[i]);
      lues += r?.length ?? 0;
    });
    expect(lues).toBeGreaterThan(500);
  });

  it('encodage : UTF-8, sinon celui de Windows', () => {
    const utf8 = new TextEncoder().encode('Date;Libellé;Montant\n05/01/2026;Café à 2 €;-2\n');
    const windows = Uint8Array.from(
      Buffer.from('Date;Libell\xe9;Montant\n05/01/2026;Caf\xe9 \xe0 2 \x80;-2\n', 'latin1'),
    );
    expect(texteCsv(utf8)).toBe('Date;Libellé;Montant\n05/01/2026;Café à 2 €;-2\n');
    expect(texteCsv(windows)).toBe('Date;Libellé;Montant\n05/01/2026;Café à 2 €;-2\n');
    expect(parseCsv(texteCsv(windows))).toEqual([
      { date: '2026-01-05', libelle: 'Café à 2 €', montant: -2 },
    ]);
  });

  it('empreinte des lignes', () => {
    const textes = [
      '',
      'a',
      '2026-03-12|-120|CB QUINCAILLERIE DUPRE#1',
      'Éé€ 😀 accents',
      'x'.repeat(500),
    ];
    expect(textes.map(hash)).toEqual(v1.appeler('__map', 'hash', textes));
  });

  it.each([1, 2, 3, 4])('import sans doublon, jeu n° %i', async (graine) => {
    const d: Dossier = copieJson(jeu(graine));
    const h = hasard(graine + 50);
    const L: OperationLue[] = Array.from({ length: h.choix([1, 9, 35]) }, () => ({
      date: h.date(2026, 2026),
      libelle: h.choix(['CB ACHAT', 'VIR CLIENT', 'PRLV']),
      montant: h.choix([-10, -10, 25.5, h.montant(1, 900)]),
    }));
    // premier import, puis le même relevé une seconde fois avec deux lignes de plus
    for (const lot of [
      L,
      [...L, { date: '2026-12-31', libelle: 'NOUVELLE', montant: -1 }, L[0] as OperationLue],
    ]) {
      v1.definir({ ...d });
      v1.ecritures();
      v1.message();
      v1.fenetre.__lot = JSON.stringify(lot);
      await (v1.executer('importLines(JSON.parse(__lot))') as Promise<void>);
      const R = importLines(d, lot);
      const attendu: Ecriture[] = R.nouvelles.map((n) => ['set', 'banque/' + n.id, n.donnees]);
      expect(attendu).toEqual(v1.ecritures());
      expect(messagesImport.fin(R.nouvelles.length, R.doublons)).toBe(v1.message());
      expect(R.nouvelles.length + R.doublons).toBe(lot.length);
      // les lignes importées rejoignent la banque
      d.banque.push(...R.nouvelles.map((n) => ({ id: n.id, ...n.donnees })));
    }
    // un troisième import du même relevé n'ajoute rien
    const encore = importLines(d, L);
    expect(encore.nouvelles).toEqual([]);
    expect(messagesImport.fin(0, encore.doublons)).toBe(
      `0 ligne ajoutée · ${L.length} déjà présente${L.length > 1 ? 's' : ''}`,
    );
  });

  it('messages de l’import', () => {
    expect(messagesImport.fin(1, 0)).toBe('1 ligne ajoutée');
    expect(messagesImport.fin(3, 1, true)).toBe(
      '3 lignes ajoutées · 1 déjà présente · import interrompu, relance-le',
    );
    expect(estRelevePdf('Releve.PDF', '')).toBe(true);
    expect(estRelevePdf('releve.csv', 'application/pdf')).toBe(true);
    expect(estRelevePdf('releve.csv', 'text/csv')).toBe(false);
  });
});

/** Fabrique les pages d'un relevé PDF : en-tête, colonnes Débit / Crédit, opérations. */
function releveAuHasard(graine: number): MorceauReleve[][] {
  const h = hasard(graine);
  const colonnes = h.chance(0.8);
  const avecAnnee = h.chance(0.5);
  const signe = !colonnes || h.chance(0.2);
  const pages: MorceauReleve[][] = [];
  const nbPages = h.entier(1, 3);
  for (let p = 0; p < nbPages; p++) {
    const items: MorceauReleve[] = [];
    let y = 780;
    const poser = (str: string, x: number, width = str.length * 5): void => {
      items.push({ str, transform: [1, 0, 0, 1, x, y + h.choix([0, 0, 1, -1, 2])], width });
    };
    poser('Banque Inventée', 40);
    poser('Relevé de compte du 01/03/' + h.choix(['2026', '2025']) + ' au 31/03/2026', 200);
    y -= 30;
    poser('Date', 40);
    poser('Libellé', 100);
    if (colonnes) {
      poser(h.choix(['Débit', 'DEBIT', 'Débits']), 400, 30);
      poser(h.choix(['Crédit', 'CREDIT', 'Crédits']), 500, 34);
    } else poser('Montant', 480);
    y -= 20;
    if (h.chance(0.5)) {
      poser('Ancien solde au 28/02/2026', 100);
      poser('1 234,56', 500, 40);
      y -= 20;
    }
    const n = h.entier(0, 14);
    for (let i = 0; i < n; i++) {
      const jour = String(h.entier(1, 28)).padStart(2, '0');
      const mois = String(h.entier(1, 12)).padStart(2, '0');
      const date =
        jour + h.choix(['/', '.']) + mois + (avecAnnee ? h.choix(['/2026', '/26', '.2025']) : '');
      const debit = h.chance(0.7);
      const m = h.montant(0.01, 9000);
      const [e, c] = m.toFixed(2).split('.') as [string, string];
      const texte = h.choix([
        e + ',' + c,
        e.replace(/\B(?=(\d{3})+$)/g, ' ') + ',' + c,
        e.replace(/\B(?=(\d{3})+$)/g, '.') + ',' + c,
        e.replace(/\B(?=(\d{3})+$)/g, '\u202f') + ',' + c,
      ]);
      if (h.chance(0.15)) {
        // tout sur un seul morceau : la date, le libellé et le montant
        poser(
          date +
            ' ' +
            h.choix(['CB ACHAT MAGASIN', 'VIR SEPA CLIENT']) +
            ' ' +
            (signe ? (debit ? '-' : '+') : '') +
            texte,
          40,
        );
      } else {
        poser(date, 40);
        if (h.chance(0.3)) poser(date, 70);
        poser(
          h.choix([
            'CB ACHAT MAGASIN',
            'VIR SEPA CLIENT INVENTE',
            'PRLV FOURNISSEUR',
            'REMISE 12 CHEQUES',
            'FRAIS 3,50 TENUE',
          ]),
          100,
        );
        const suffixe = h.choix(['', '', ' €', ' EUR']);
        if (signe) poser((debit ? '-' : '+') + texte + suffixe, 480, 40);
        else poser(texte + suffixe, (debit ? 400 : 500) + h.entier(-12, 12), 40);
      }
      y -= 14;
      if (h.chance(0.25)) {
        poser(
          h.choix([
            'REF 123456 SUITE DU LIBELLE',
            'Page 1 sur 2',
            'FACTURE 2026-03',
            'x'.repeat(90),
          ]),
          100,
        );
        y -= 14;
      }
    }
    if (h.chance(0.6)) {
      poser('Nouveau solde', 100);
      poser('2 345,67', 500, 40);
      y -= 14;
      poser('31/03 Total des opérations', 40);
      poser('999,99', 400, 40);
    }
    pages.push(items);
  }
  return pages;
}

describe('relevé bancaire PDF : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
    v1.executer(
      `loadPdfJs = async () => ({ getDocument: () => ({ promise: Promise.resolve({
        numPages: __pages.length,
        getPage: async (i) => ({ getTextContent: async () => ({ items: __pages[i - 1] }) }),
      }) }) })`,
    );
  });
  afterAll(() => v1?.fermer());

  const v1Lit = async (pages: MorceauReleve[][], annee: number): Promise<OperationPdf[]> => {
    v1.fenetre.__pages = pages;
    v1.definir({ Y: annee });
    return JSON.parse(
      await (v1.executer('parsePdf(new ArrayBuffer(4)).then(JSON.stringify)') as Promise<string>),
    ) as OperationPdf[];
  };

  it('60 relevés tirés au hasard', async () => {
    let operations = 0;
    const sens = new Set<string | null>();
    for (let graine = 1; graine <= 60; graine++) {
      const pages = releveAuHasard(graine);
      const lu = parsePdf(pages, 2024 + (graine % 3));
      expect(lu, 'relevé ' + graine).toEqual(await v1Lit(pages, 2024 + (graine % 3)));
      operations += lu.length;
      lu.forEach((o) => sens.add(o.sens));
    }
    expect(operations).toBeGreaterThan(200);
    expect(sens).toEqual(new Set(['D', 'C', null]));
  });

  it('relevé sans année : celle affichée est prise', async () => {
    const pages: MorceauReleve[][] = [
      [
        { str: 'Débit', transform: [1, 0, 0, 1, 400, 700], width: 30 },
        { str: 'Crédit', transform: [1, 0, 0, 1, 500, 700], width: 30 },
        { str: '05/01', transform: [1, 0, 0, 1, 40, 680], width: 25 },
        { str: 'CB ACHAT', transform: [1, 0, 0, 1, 100, 680], width: 40 },
        { str: '12,50', transform: [1, 0, 0, 1, 398, 680], width: 30 },
      ],
    ];
    const lu = parsePdf(pages, 2031);
    expect(lu).toEqual(await v1Lit(pages, 2031));
    expect(lu).toEqual([
      {
        d: '05',
        m: '01',
        y: '',
        libelle: 'CB ACHAT',
        montant: 12.5,
        sens: 'D',
        ok: true,
        date: '2031-01-05',
      },
    ]);
  });

  it('aperçu avant import : lignes décochées, sens choisi, sens manquant', async () => {
    for (let graine = 1; graine <= 12; graine++) {
      const pages = releveAuHasard(graine * 3);
      const L = parsePdf(pages, 2026);
      if (!L.length) continue;
      const h = hasard(graine + 900);
      const choix = L.map((l) => ({
        coche: h.chance(0.85),
        sens: h.chance(0.2) ? h.choix(['D', 'C', '']) : (l.sens ?? (graine % 2 ? 'D' : '')),
      }));
      v1.definir({ Y: 2026 });
      v1.ecritures();
      v1.message();
      v1.fenetre.__L = JSON.stringify(L);
      v1.fenetre.__choix = JSON.stringify(choix);
      await (v1.executer(`(async () => {
        pdfPreview(JSON.parse(__L), 'releve.pdf');
        JSON.parse(__choix).forEach((c, i) => {
          document.querySelector('[data-pk="' + i + '"]').checked = c.coche;
          document.querySelector('[data-ps="' + i + '"]').value = c.sens;
        });
        globalThis.__phrase = document.querySelector('#panel .hint').textContent;
        globalThis.__erreur = '';
        const fin = document.querySelector('#pp_ok').onclick();
        const msg = document.querySelector('#pp_msg');
        if (msg) globalThis.__erreur = msg.textContent;
        await fin;
      })()`) as Promise<void>);
      expect(apercuPdf(L.length)).toBe(v1.lire('__phrase'));
      const R = lignesAImporter(L, choix);
      const ecrit = v1.ecritures();
      if (R.ok) {
        const I = importLines(dossierVide(), R.lignes);
        expect(I.nouvelles.map((n): Ecriture => ['set', 'banque/' + n.id, n.donnees])).toEqual(
          ecrit,
        );
        expect(v1.lire('__erreur')).toBe('');
      } else {
        expect(ecrit).toEqual([]);
        expect(R.erreur).toBe(v1.lire('__erreur'));
      }
      v1.executer('close()');
    }
  });
});

describe('recherche d’une entreprise : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
  });
  afterAll(() => v1?.fermer());

  /** Réponses de l'annuaire, inventées (les numéros n'existent pas). */
  const siege = {
    siret: '00000002600013',
    adresse: '12 RUE INVENTEE 59000 LILLE',
    code_postal: '59000',
    libelle_commune: 'LILLE',
    activite_principale: '43.22B',
    liste_idcc: ['1596', '1597'],
    etat_administratif: 'A',
  };
  const REPONSES: [string, unknown, string][] = [
    [
      'SIREN, siège',
      {
        results: [
          {
            siren: '000000026',
            nom_raison_sociale: 'SOCIETE FICTIVE',
            nom_complet: 'societe fictive (sf)',
            nature_juridique: '5710',
            activite_principale: '43.22B',
            date_creation: '2019-04-01',
            etat_administratif: 'A',
            siege,
            complements: { liste_idcc: ['1597', '2609'] },
          },
        ],
      },
      '000000026',
    ],
    [
      'SIRET d’un autre établissement',
      {
        results: [
          {
            siren: '000000026',
            nom_complet: 'societe fictive',
            nature_juridique: '5499',
            siege,
            matching_etablissements: [
              {
                siret: '00000002600021',
                adresse: '3 AVENUE DU PORT 13000 MARSEILLE',
                code_postal: '13000',
                libelle_commune: 'MARSEILLE',
                etat_administratif: 'F',
              },
            ],
          },
        ],
      },
      '00000002600021',
    ],
    [
      'SIRET introuvable parmi les établissements : siège',
      {
        results: [
          {
            siren: '000000026',
            nom_complet: 'societe fictive',
            nature_juridique: '9999',
            siege,
            matching_etablissements: [],
          },
        ],
      },
      '00000002600039',
    ],
    [
      'TVA donnée par l’annuaire',
      {
        results: [
          {
            siren: '000000034',
            nom_complet: 'autre',
            tva: { tva_intracommunautaire: 'FR00000000034' },
            siege: {},
          },
        ],
      },
      '000000034',
    ],
    [
      'TVA donnée sous un autre nom',
      {
        results: [
          {
            siren: '000000034',
            nom_complet: 'autre',
            tva: { numero: 'FR99000000034' },
            etat_administratif: 'C',
          },
        ],
      },
      '000000034',
    ],
    [
      'TVA en texte : ignorée',
      { results: [{ siren: '000000042', tva: 'FR12', siege: { adresse: 'SANS CODE POSTAL' } }] },
      '000000042',
    ],
    [
      'autre SIREN dans la réponse',
      { results: [{ siren: '000000059', nom_complet: 'voisin' }] },
      '000000026',
    ],
    ['réponse vide', { results: [] }, '000000026'],
    ['réponse sans résultats', {}, '000000026'],
  ];

  it.each(REPONSES)('%s', (_, reponse, q) => {
    expect(parseEnt(reponse, q)).toEqual(v1.appeler('parseEnt', reponse, q));
  });

  it('exemple connu, formes juridiques et numéro de TVA', () => {
    expect(parseEnt(REPONSES[0]?.[1], '000000026')).toEqual({
      nom: 'SOCIETE FICTIVE',
      siren: '000000026',
      siret: '00000002600013',
      adresse: '12 RUE INVENTEE',
      ville: '59000 LILLE',
      tva: tvaIntra('000000026'),
      forme: 'SAS',
      rcs: 'LILLE',
      naf: '43.22B',
      idcc: ['1596', '1597', '2609'],
      creation: '2019-04-01',
      ferme: false,
    });
    expect(FORMES).toEqual(v1.lire('FORMES'));
    const sirens = ['000000026', '123456789', '999999999', '000000001'];
    expect(sirens.map(tvaIntra)).toEqual(
      v1.lire(
        `${JSON.stringify(sirens)}.map(s=>'FR'+String((12+3*(Number(s)%97))%97).padStart(2,'0')+s)`,
      ),
    );
  });

  it('numéro tapé et messages', async () => {
    expect(['000 000 026', '00000002600013', '12', '', null].map(numeroEntreprise)).toEqual([
      '000000026',
      '00000002600013',
      '12',
      '',
      '',
    ]);
    expect(['000000026', '00000002600013', '12', ''].map(numeroValide)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    // la v1 affiche ces messages dans le formulaire
    v1.executer(
      `globalThis.__msg = document.createElement('p'); globalThis.__btn = document.createElement('button')`,
    );
    await (v1.executer(`lookup('12', __msg, __btn, () => {})`) as Promise<void>);
    expect(messagesEntreprise.numeroInvalide).toBe(v1.lire('__msg.textContent'));
    // annuaire : entreprise fermée trouvée par le serveur
    v1.executer(
      `fetch = async () => ({ ok: true, status: 200, json: async () => ({ nom: 'X', ferme: true }) })`,
    );
    await (v1.executer(`lookup('000000026', __msg, __btn, () => {})`) as Promise<void>);
    expect(messagesEntreprise.trouve(true) + messagesEntreprise.infogreffe('000000026')).toBe(
      v1.lire('__msg.textContent'),
    );
    // serveur en panne, annuaire sans résultat
    v1.executer(
      `fetch = async (url) => url.startsWith('/api') ? { ok: false, status: 502, json: async () => ({ message: 'panne' }) } : { ok: true, json: async () => ({ results: [] }) }`,
    );
    await (v1.executer(`lookup('000000026', __msg, __btn, () => {})`) as Promise<void>);
    expect(messagesEntreprise.introuvable).toBe(v1.lire('__msg.textContent'));
    // serveur et annuaire en panne
    v1.executer(
      `fetch = async (url) => url.startsWith('/api') ? { ok: false, status: 502, json: async () => ({ message: 'panne' }) } : { ok: false, status: 503, json: async () => ({}) }`,
    );
    await (v1.executer(`lookup('000000026', __msg, __btn, () => {})`) as Promise<void>);
    expect(messagesEntreprise.impossible('serveur 502 : panne', 'annuaire 503')).toBe(
      v1.lire('__msg.textContent'),
    );
  });
});
