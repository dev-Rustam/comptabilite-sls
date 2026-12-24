import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  csvRows,
  guessRate,
  dossierVide,
  facturesCachees,
  importVentes,
  importerEnEuros,
  importerQuandMeme,
  lireVentes,
  messageImportVentes,
  raisonRefus,
  saleDoc,
  toISO,
  venteDeLecture,
  ventesDuCsv,
  type Dossier,
  type Facture,
  type FichierVente,
  type LecturePiece,
  type VenteEnMonnaie,
  type VenteLue,
  type VenteRefusee,
} from '../../src';
import { AUJOURDHUI, chargerV1, type Ecriture, type V1 } from './charger';
import { FACTURES_AUTRE_MONNAIE, FACTURES_XML, SIRET_SOCIETE } from './factures-xml';
import { copieJson, hasard, jeu } from './jeux';
import { enV1, suivreMessages } from './modifs';

/** Exports de ventes d'essai (clients et numéros inventés). */
const CSVS: [string, string][] = [
  [
    'complet',
    `N° facture;Date;Client;Montant HT;TVA;Total TTC;Échéance;Payée
FA-001;05/01/2026;Client Inventé;100,00;20,00;120,00;04/02/2026;oui
FA-002;2026-01-06;Autre Client;;;240,00;;non
FA-003;7.1.26;"Client; avec point-virgule";55,5;;;31/01/2026;réglée
;08/01/2026;Sans Numéro;10;2;12;;
FA-004;09/01/2026;Sans Montant;;;;;
`,
  ],
  [
    'TTC seul, en anglais',
    `invoice number,date,customer name,total\nINV-1,2026-02-01,Client Anglais,"1,234.50"\nINV-2,2026-02-02,,99\n`,
  ],
  [
    'montant sans précision',
    `Numéro\tDate de facture\tRaison sociale\tMontant\tStatut\nF-10\t01/03/2026\tSARL Fictive\t600\tPayé\nF-11\t02/03/2026\tSARL Fictive\t60,5\tEn attente\n`,
  ],
  [
    'HT et TVA à 5,5 %',
    `Facture;Date émission;Nom;HT;TVA\nA1;01/04/2026;Client;200;11\nA2;02/04/2026;Client;200;20\nA3;03/04/2026;Client;200;0\n`,
  ],
  ['titres introuvables', `Date;Libellé;Débit;Crédit\n01/04/2026;VIR;;100\n`],
  ['vide', ''],
  [
    'deux fois le même numéro',
    `N°;Date;Client;TTC\nDOUBLE-1;01/05/2026;Client Un;120\nDOUBLE-1;02/05/2026;Client Deux;240\n`,
  ],
];

interface Fichier extends FichierVente {
  texte?: string;
  xml?: string | null;
  lecture?: LecturePiece;
}

const LUE: LecturePiece = {
  status: 'lue',
  numero: 'F-LUE-1',
  date: '2026-03-02',
  ht: 100,
  tva: 20,
  ttc: 120,
};
const NON_LUE: LecturePiece = { status: 'a_saisir', date: '', err: 'Montant non trouvé' };

describe('import des factures de vente : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
    v1.executer(`
      window.__VPS = true;
      globalThis.__alea = [0.123456789, 0.987654321, 0.5, 0.31415926, 0.27182818];
      Math.random = () => { const x = __alea.shift(); __alea.push(x); return x; };
      globalThis.__envois = 0;
      assets = { upload: async (f) => { if (f.name.includes('refuse')) throw new Error('non'); return { id: 'fichier-' + (++__envois) }; } };
      pdfEmbeddedXml = async (octets) => octets.__xml ?? null;
      readPiece = async (p, f) => f.__lecture;
      globalThis.__fichiers = (liste) => liste.map((f) => ({
        name: f.nom, type: f.type, __lecture: f.lecture,
        text: async () => f.texte ?? '',
        arrayBuffer: async () => Object.assign(new ArrayBuffer(0), { __xml: f.xml ?? null }),
      }));
    `);
  });
  afterAll(() => v1?.fermer());

  it.each(CSVS)('lignes d’un CSV : %s', (_, csv) => {
    expect(csvRows(csv)).toEqual(v1.appeler('csvRows', csv));
  });

  it('dates, taux de TVA deviné, facture construite', () => {
    const dates = [
      '05/01/2026',
      '5.1.26',
      '5-1-2026 10:00',
      '2026-01-05T10:00',
      '2026-1-5',
      '',
      null,
      'hier',
      '31/12/99',
      20260105,
    ];
    expect(dates.map(toISO)).toEqual(v1.appeler('__map', 'toISO', dates));
    const h = hasard(12);
    for (let i = 0; i < 300; i++) {
      const ht = h.choix([0, 100, h.montant(1, 5000)]);
      const tva = h.choix([
        0,
        ht * 0.2,
        ht * 0.1,
        ht * 0.055,
        ht * 0.15,
        ht * 0.0775,
        h.montant(0, 500),
      ]);
      expect(guessRate(ht, tva)).toBe(v1.appeler('guessRate', ht, tva));
      const o: VenteLue = {
        numero: h.choix(['', 'F-1', undefined]),
        date: h.choix(['', '2026-02-03', undefined]),
        echeance: h.choix(['', '2026-03-03', undefined]),
        client: h.choix(['', 'Client Lu', undefined]),
        clientSiret: h.choix(['', '00000002600013', undefined]),
        ht: h.choix([null, undefined, ht]),
        tva: h.choix([null, undefined, tva, 0]),
        ttc: h.choix([null, undefined, h.montant(0, 6000), ht + tva]),
        payee: h.choix([true, false, undefined]),
      };
      if (h.chance(0.3)) o.fichier = { id: 'fichier-x', name: 'facture.pdf' };
      expect(saleDoc(o, AUJOURDHUI), JSON.stringify(o)).toEqual(v1.appeler('saleDoc', o));
    }
    expect(guessRate(200, 11)).toBe(5.5);
    expect(guessRate(0, 11)).toBe(20);
  });

  it.each([1, 2, 3])('import de fichiers mélangés, jeu n° %i', async (graine) => {
    const d: Dossier = copieJson(jeu(graine));
    d.cfg.siret = SIRET_SOCIETE;
    const h = hasard(graine + 300);
    const fichiers: Fichier[] = [
      ...CSVS.map(([nom, texte], i): Fichier => ({
        nom: 'ventes-' + i + (i % 2 ? '.CSV' : '.csv'),
        type: i === 2 ? 'text/csv' : '',
        texte,
        lecture: undefined,
        xml: nom ? null : null,
      })),
      { nom: 'export.txt', type: 'text/csv', texte: CSVS[0]?.[1] },
      ...FACTURES_XML.slice(0, 12).map((f, i): Fichier => ({
        nom: 'facture-' + i + '.xml',
        type: i % 2 ? 'text/xml' : '',
        texte: f.xml,
        lecture: i % 3 ? NON_LUE : LUE,
      })),
      { nom: 'facturx.pdf', type: 'application/pdf', xml: FACTURES_XML[0]?.xml, lecture: NON_LUE },
      {
        nom: 'facturx-sans-extension',
        type: 'application/pdf',
        xml: FACTURES_XML[1]?.xml,
        lecture: NON_LUE,
      },
      { nom: 'scan.PDF', type: '', xml: null, lecture: LUE },
      { nom: 'photo.jpg', type: 'image/jpeg', lecture: { ...LUE, numero: '' } },
      { nom: 'photo-floue.jpg', type: 'image/jpeg', lecture: NON_LUE },
      {
        nom: 'photo-floue-datee.jpg',
        type: 'image/jpeg',
        lecture: { ...NON_LUE, date: '2026-02-14' },
      },
      { nom: 'envoi-refuse.pdf', type: 'application/pdf', lecture: LUE },
      { nom: 'meme-facture.jpg', type: 'image/jpeg', lecture: LUE },
      {
        nom: 'deja-dans-la-compta.jpg',
        type: 'image/jpeg',
        lecture: { ...LUE, numero: d.factures[0]?.numero },
      },
    ];
    // ordre tiré au sort : les doublons ne tombent pas toujours sur le même fichier
    const ordre = fichiers
      .map((f) => ({ f, k: h.n() }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.f);

    v1.definir(d);
    v1.ecritures();
    messages();
    v1.fenetre.__liste = JSON.stringify(ordre);
    v1.executer(`__envois = 0; __alea = [0.123456789, 0.987654321, 0.5, 0.31415926, 0.27182818];`);
    await (v1.executer('importVentes(__fichiers(JSON.parse(__liste)))') as Promise<void>);

    let envois = 0;
    const alea = [0.123456789, 0.987654321, 0.5, 0.31415926, 0.27182818];
    const { docs, bad } = await lireVentes(
      d,
      ordre,
      {
        texte: (f) => Promise.resolve(f.texte ?? ''),
        envoyer: (f) =>
          f.nom.includes('refuse')
            ? Promise.reject(new Error('non'))
            : Promise.resolve({ id: 'fichier-' + ++envois }),
        xmlDuPdf: (f) => Promise.resolve(f.xml ?? null),
        lire: (f) => Promise.resolve(f.lecture ?? NON_LUE),
      },
      AUJOURDHUI,
    );
    const R = importVentes(d, docs, AUJOURDHUI, () => {
      const x = alea.shift() as number;
      alea.push(x);
      return x;
    });

    // la v1 peut créer deux fois le même client pendant un import : la v2 ne le crée qu'une fois
    const vus = new Set<string>();
    const ecrit = v1.ecritures().filter((e: Ecriture) => {
      if (e[1] !== 'clients') return true;
      const nom = String((e[2] as { nom: string }).nom).toLowerCase();
      if (vus.has(nom)) return false;
      vus.add(nom);
      return true;
    });
    expect(enV1(R.modifications)).toEqual(ecrit);
    expect([messageImportVentes(R.ok, R.skip, bad)]).toEqual(messages());
    expect(R.ok).toBeGreaterThan(15);
    expect(R.skip).toBeGreaterThan(2);
    expect(bad).toBe(3);
    // un second import des mêmes fichiers n'ajoute que les factures sans numéro : elles reçoivent
    // un numéro provisoire (date et code au hasard, ici le même code pour toutes)
    const apres: Dossier = {
      ...d,
      factures: [
        ...d.factures,
        ...R.modifications.flatMap((m) =>
          m.op === 'ajouter' && m.collection === 'factures' ? [{ id: 'x', ...m.donnees }] : [],
        ),
      ],
    };
    const encore = importVentes(apres, docs, AUJOURDHUI, () => 0.75);
    expect(encore.ok).toBe(new Set(docs.filter((x) => !x.numero).map((x) => x.date)).size);
    expect(encore.ok + encore.skip).toBe(docs.length);
  });

  it('écart voulu : une facture pas en euros attend ses montants (la v1 les prend pour des euros)', async () => {
    const d: Dossier = { ...dossierVide(), cfg: { siret: SIRET_SOCIETE } };
    const [enDollars, sansTva] = FACTURES_AUTRE_MONNAIE.filter((f) => f.sens === 'vente');
    const fichiers: Fichier[] = [
      { nom: 'dollars.xml', type: 'text/xml', texte: enDollars?.xml },
      { nom: 'dollars.pdf', type: 'application/pdf', xml: sansTva?.xml },
      { nom: 'photo.jpg', type: 'image/jpeg', lecture: LUE },
    ];
    v1.definir(d);
    v1.ecritures();
    messages();
    v1.fenetre.__liste = JSON.stringify(fichiers);
    v1.executer(`__envois = 0`);
    await (v1.executer('importVentes(__fichiers(JSON.parse(__liste)))') as Promise<void>);
    const ancien = v1.ecritures().filter((e: Ecriture) => e[1] === 'factures');
    expect(ancien.map((e) => (e[2] as Facture).totaux)).toEqual([
      { ht: 2000, tva: 400, ttc: 2400 },
      { ht: 500, tva: 0, ttc: 500 },
      { ht: 100, tva: 20, ttc: 120 },
    ]);

    let envois = 0;
    const { docs, bad, enMonnaie } = await lireVentes(
      d,
      fichiers,
      {
        texte: (f) => Promise.resolve(f.texte ?? ''),
        envoyer: () => Promise.resolve({ id: 'fichier-' + ++envois }),
        xmlDuPdf: (f) => Promise.resolve(f.xml ?? null),
        lire: (f) => Promise.resolve(f.lecture ?? NON_LUE),
      },
      AUJOURDHUI,
    );
    // la facture en euros entre comme en v1 ; les deux autres sont mises à part
    const R = importVentes(d, docs, AUJOURDHUI);
    expect(enV1(R.modifications).filter((e) => e[1] === 'factures')).toEqual(ancien.slice(2));
    expect(enMonnaie.map((v) => [v.lue.numero, v.monnaie, v.montants])).toEqual([
      ['USD-2', 'USD', { ht: 2000, tva: 400, ttc: 2400 }],
      ['USD-3', 'USD', { ht: 500, tva: 0, ttc: 500 }],
    ]);
    expect(messageImportVentes(R.ok, R.skip, bad, enMonnaie.length)).toBe(
      '1 facture importée · 2 pas en euros : tape leurs montants. Vérifie le client et les montants.',
    );

    // une fois ses montants tapés, elle entre comme les autres : seuls les montants changent
    const v = enMonnaie[0] as VenteEnMonnaie;
    const r = importerEnEuros(d, v, { ht: '1 705,50', tva: '341,10' }, AUJOURDHUI);
    if (!r.ok) throw new Error(r.message);
    expect([r.import.ok, r.import.skip]).toEqual([1, 0]);
    const vieille = ancien[0]?.[2] as Facture;
    expect(enV1(r.import.modifications)[0]?.[2]).toEqual({
      ...vieille,
      lignes: [{ ...vieille.lignes?.[0], pu: 1705.5 }],
      totaux: { ht: 1705.5, tva: 341.1, ttc: 2046.6 },
    });
  });

  it('une facture refusée dit laquelle porte déjà son numéro, et peut passer quand même', () => {
    const lue = saleDoc(
      {
        numero: 'F-12',
        date: '2026-03-02',
        ttc: 120,
        tva: 20,
        fichier: { id: 'x', name: 'x.pdf' },
      },
      AUJOURDHUI,
    );
    const ancienne = { id: 'f1', ...lue, client: 'Client Inventé', date: '2025-11-04' };
    const d: Dossier = { ...dossierVide(), factures: [ancienne] };
    const R = importVentes(d, [lue], AUJOURDHUI);
    expect([R.ok, R.skip, R.modifications, R.refusees]).toEqual([
      0,
      1,
      [],
      [{ lue, existante: ancienne }],
    ]);
    const refus = R.refusees[0] as VenteRefusee;
    expect(raisonRefus(refus, 2026, 0)).toMatch(
      /^Le n° F-12 est déjà celui d'une facture enregistrée : Client Inventé, 04\/11\/2025, 120,00.€\. .*autre période\.$/,
    );
    expect(raisonRefus(refus, 2025, 4)).not.toContain('période');
    expect(
      raisonRefus({ ...refus, existante: { ...ancienne, suivi: 'archive' } }, 2025, 4),
    ).toContain('Archives');

    const force = importerQuandMeme(d, refus, AUJOURDHUI, () => 0.123456789);
    expect([force.ok, force.skip]).toEqual([1, 0]);
    expect(force.modifications[0]).toMatchObject({
      op: 'ajouter',
      collection: 'factures',
      donnees: { numero: 'IMP-20260302-4FZZ', totaux: { ttc: 120 } },
    });

    // la facture supprimée, son numéro est libre
    expect(importVentes({ ...d, factures: [] }, [lue], AUJOURDHUI).ok).toBe(1);
    // deux fois le même numéro dans les fichiers choisis
    const deux = importVentes(dossierVide(), [lue, lue], AUJOURDHUI);
    expect([deux.ok, deux.skip]).toEqual([1, 1]);
    expect(raisonRefus(deux.refusees[0] as VenteRefusee, 2026, 0)).toContain('en double');
  });

  it('les factures cachées par la période sont comptées par année', () => {
    const f = (id: string, date?: string): Facture => ({ id, numero: id, date });
    const d: Dossier = {
      ...dossierVide(),
      factures: [f('a', '2026-11-02'), f('b', '2026-02-02'), f('c', '2025-06-01'), f('e', '')],
    };
    const vues = (y: number, q: number): unknown =>
      facturesCachees(d, y, q).map((c) => [c.annee, c.factures.map((x) => x.id)]);
    expect(vues(2026, 4)).toEqual([
      [2026, ['b']],
      [2025, ['c']],
      [null, ['e']],
    ]);
    expect(vues(2025, 0)).toEqual([
      [2026, ['a', 'b']],
      [null, ['e']],
    ]);
    expect(facturesCachees({ ...d, factures: [f('a', '2026-11-02')] }, 2026, 4)).toEqual([]);
  });

  it('un mot ou une date lus à la place du numéro ne bloquent pas la facture suivante', () => {
    const lecture = {
      status: 'lue',
      numero: 'Date',
      date: '2026-03-02',
      ht: 100,
      tva: 20,
      ttc: 120,
    };
    const fichier = { id: 'x', name: 'x.pdf' };
    const facture = venteDeLecture(lecture, fichier, AUJOURDHUI);
    expect(facture.numero).toBe('');
    let n = 0;
    const R = importVentes(dossierVide(), [facture, facture], AUJOURDHUI, () => ++n / 10);
    expect([R.ok, R.skip]).toEqual([2, 0]);
  });

  it('CSV : exemples connus et messages', () => {
    expect(ventesDuCsv(CSVS[4]?.[1] ?? '', AUJOURDHUI)).toBeNull();
    const L = ventesDuCsv(CSVS[0]?.[1] ?? '', AUJOURDHUI) ?? [];
    expect(
      L.map((f) => [f.numero, f.date, f.client, f.totaux, f.taux, f.payee, f.echeance]),
    ).toEqual([
      [
        'FA-001',
        '2026-01-05',
        'Client Inventé',
        { ht: 100, tva: 20, ttc: 120 },
        20,
        true,
        '2026-02-04',
      ],
      ['FA-002', '2026-01-06', 'Autre Client', { ht: 240, tva: 0, ttc: 240 }, 0, false, ''],
      [
        'FA-003',
        '2026-01-07',
        'Client; avec point-virgule',
        { ht: 55.5, tva: 0, ttc: 55.5 },
        0,
        true,
        '2026-01-31',
      ],
      ['', '2026-01-08', 'Sans Numéro', { ht: 10, tva: 2, ttc: 12 }, 20, false, ''],
    ]);
    expect(messageImportVentes(1, 0, 0)).toBe(
      '1 facture importée. Vérifie le client et les montants.',
    );
    expect(messageImportVentes(3, 2, 1)).toBe(
      '3 factures importées · 2 déjà présentes · 1 fichier non reconnu. Vérifie le client et les montants.',
    );
  });
});
