import { afterAll, describe, expect, it } from 'vitest';
import {
  DOCUMENTS_EXPORT,
  EXPORTS,
  FORMATS_EXPORT,
  bulletinPdf,
  calcBulletin,
  choixExport,
  csvOf,
  exportFec,
  exportTableau,
  facturePdf,
  liassePdf,
  liasseRows,
  nomPdf,
  regPdf,
  rowsPdf,
  tauxDe,
  type Case,
  type Devis,
  type Dossier,
  type Facture,
  type Salarie,
  type VariablesPaie,
} from '../../src';
import { AUJOURDHUI, chargerV1, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';
import { pdfV1, pdfV2 } from './pdf';

const GRAINES = [1, 2, 3, 4, 5, 6];

describe('format CSV', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('même fichier que la v1 : séparateur, guillemets, virgule décimale, marque UTF-8', () => {
    v1 = chargerV1();
    const rows: Case[][] = [
      ['Texte', 'Nombre', 'Vide'],
      ['simple', 12.5, null],
      ['avec ; point-virgule', -0.004, undefined],
      ['avec "guillemets"', 1234567.891, ''],
      ['sur\ndeux lignes', 0, 'é à ç €'],
      ['', 1e21, 'fin'],
    ];
    expect(csvOf(rows)).toBe(v1.appeler('csvOf', rows));
    expect(csvOf([])).toBe(v1.appeler('csvOf', []));
    expect(csvOf(rows).charCodeAt(0)).toBe(0xfeff);
    expect(csvOf(rows).split('\r\n')[2]).toBe('"avec ; point-virgule";-0,00;');
  });
});

describe('écran des téléchargements', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('documents par catégorie, format imposé et phrase d’aide, comme en v1', () => {
    v1 = chargerV1();
    const lire = <T>(code: string): T => JSON.parse(v1.executer(code) as string) as T;
    expect(
      lire(
        `JSON.stringify([...document.querySelectorAll('#expDoc optgroup')].map((g) => [g.label, [...g.querySelectorAll('option')].map((o) => [o.value, o.textContent])]))`,
      ),
    ).toEqual(DOCUMENTS_EXPORT);
    expect(
      lire(
        `JSON.stringify([...document.querySelectorAll('#expFmt option')].map((o) => [o.value, o.textContent]))`,
      ),
    ).toEqual(FORMATS_EXPORT);
    // tout ce que la liste propose est un tableau connu, les comptes annuels, la plaquette ou le FEC
    const cles = DOCUMENTS_EXPORT.flatMap(([, L]) => L.map(([k]) => k));
    expect([...cles].sort()).toEqual([...EXPORTS, 'comptes', 'plaquette', 'fec'].sort());

    v1.executer('globalThis.__appels = []; doExport = (x, f) => { __appels.push([x, f]); };');
    for (const doc of cles) {
      for (const [format] of FORMATS_EXPORT) {
        v1.fenetre.__s = JSON.stringify({ doc, format });
        const vu = lire<{ fige: boolean; affiche: string; aide: string; appel: [string, string] }>(
          `{ const { doc, format } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
            $('#expFmt').value = format; $('#expDoc').value = doc;
            $('#expDoc').dispatchEvent(new Event('change', { bubbles: true }));
            __appels.length = 0; $('#expGo').onclick();
            JSON.stringify({ fige: $('#expFmt').disabled, affiche: $('#expFmt').value, aide: $('#expHint').textContent, appel: __appels[0] }); }`,
        );
        const C = choixExport(doc, format);
        expect(
          { fige: C.formatFige, affiche: C.formatAffiche, aide: C.aide, appel: [doc, C.format] },
          doc + ' ' + format,
        ).toEqual(vu);
      }
    }
  });
});

describe.each(GRAINES)('exports du jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026, Q: 0 });
  };
  afterAll(() => v1?.fermer());

  const PERIODES: [number, number][] = [
    [2025, 0],
    [2026, 0],
    [2026, 2],
    [2027, 4],
    [2030, 0],
  ];

  it.each(PERIODES)('tableaux en CSV, année %i trimestre %i', (y, q) => {
    charger();
    v1.definir({ ...d, Y: y, Q: q });
    for (const x of EXPORTS) {
      v1.message();
      v1.telechargements();
      v1.executer(`doExport(${JSON.stringify(x)},'csv')`);
      const fichiers = v1.telechargements();
      const R = exportTableau(d, x, y, q);
      if (R.ok) {
        expect(
          fichiers.map((f) => f.filename),
          x,
        ).toEqual([R.nom]);
        expect(csvOf(R.lignes), x).toBe(fichiers[0]?.data);
        expect(R.lignes.length, x).toBeGreaterThan(0);
      } else {
        expect(fichiers, x).toEqual([]);
        expect(R.erreur, x).toBe(v1.message());
      }
    }
    // lignes de la liasse et fichier des écritures comptables
    expect(liasseRows(d, y)).toEqual(v1.appeler('liasseRows'));
    v1.executer(`doExport('fec')`);
    const fec = v1.telechargements();
    const F = exportFec(d, y);
    expect(fec.map((f) => f.filename)).toEqual([F.nom]);
    expect(F.contenu).toBe(fec[0]?.data);
  });

  it.each([
    [2026, 0],
    [2026, 2],
    [2030, 0],
  ] as [number, number][])('tableaux en PDF, année %i trimestre %i', (y, q) => {
    charger();
    v1.definir({ ...d, Y: y, Q: q });
    let dessines = 0;
    for (const x of EXPORTS) {
      const ancien = pdfV1(v1, `doExport(${JSON.stringify(x)},'pdf')`);
      const nouveau =
        x === 'liasse'
          ? pdfV2((n) => liassePdf(n, d, y))
          : x === 'registre'
            ? pdfV2((n) => regPdf(n, d, AUJOURDHUI))
            : pdfV2((n) => {
                const R = exportTableau(d, x, y, q);
                return R.ok ? rowsPdf(n, d, nomPdf(R.nom), R.lignes, AUJOURDHUI) : R;
              });
      expect(nouveau.nom, x).toBe(ancien.nom);
      expect(nouveau.message, x).toBe(ancien.message);
      expect(nouveau.journal.length, x).toBe(ancien.journal.length);
      expect(nouveau.journal, x).toEqual(ancien.journal);
      if (nouveau.nom) {
        expect(nouveau.journal.length, x).toBeGreaterThan(10);
        dessines++;
      }
    }
    expect(dessines).toBeGreaterThanOrEqual(13);
    // l'autre bouton de la liasse donne le même PDF
    const bouton = pdfV1(v1, `doExport('liassepdf')`);
    expect(pdfV2((n) => liassePdf(n, d, y)).journal).toEqual(bouton.journal);
  });

  it('tableau sans ligne et tableau très large en PDF', () => {
    charger();
    const vides: Case[][] = [['Compte', 'Intitulé', 'Débit']];
    const large: Case[][] = [
      Array.from({ length: 14 }, (_, i) => 'Colonne ' + (i + 1)),
      ...Array.from({ length: 70 }, (_, r) =>
        Array.from({ length: 14 }, (_, i): Case =>
          i === 0
            ? 'Ligne ' + r + ' ' + 'très longue '.repeat(r % 9)
            : i % 3 === 0
              ? null
              : i % 3 === 1
                ? r * 1234.567 - 500
                : 'texte ' + i,
        ),
      ),
    ];
    for (const [nom, rows] of [
      ['tableau-vide.pdf', vides],
      ['tableau-large-2026.pdf', large],
    ] as const) {
      v1.fenetre.__rows = JSON.stringify(rows);
      const ancien = pdfV1(v1, `rowsPdf(${JSON.stringify(nom)},JSON.parse(__rows))`);
      const nouveau = pdfV2((n) => rowsPdf(n, d, nom, rows, AUJOURDHUI));
      expect(nouveau.nom).toBe(ancien.nom);
      expect(nouveau.journal).toEqual(ancien.journal);
    }
  });

  it('factures et devis en PDF', () => {
    charger();
    const longue: Facture = {
      id: 'flongue',
      numero: 'F-2026-9001',
      client: 'Client Inventé à Rallonge',
      clientAdr: '12 rue Inventée\nBâtiment B\n59000 Lille',
      clientSiret: '00000004200011',
      clientTva: 'FR00000000042',
      date: '2026-03-01',
      echeance: '2026-03-31',
      taux: 0,
      lignes: Array.from({ length: 45 }, (_, i) => ({
        desc:
          'Prestation n° ' +
          i +
          ' ' +
          'avec une désignation longue qui passe à la ligne '.repeat(i % 4),
        qte: i + 0.5,
        pu: 10.333 * (i + 1),
      })),
    };
    const nue: Facture = { id: 'fnue', numero: 'F-NUE', date: '2026-04-01', taux: 5.5, lignes: [] };
    const factures: Facture[] = [...d.factures.slice(0, 12), longue, nue];
    const devis: Devis[] = [...d.devis, { ...d.devis[0], id: 'dnu', numero: 'D-NU', validite: '' }];
    v1.definir({ ...d, factures, devis, Y: 2026, Q: 0 });
    factures.forEach((f, i) => {
      const ancien = pdfV1(v1, `pdf(S.inv[${i}])`);
      const nouveau = pdfV2((n) => facturePdf(n, d, f));
      expect(nouveau.nom, f.numero).toBe(ancien.nom);
      expect(nouveau.journal, f.numero).toEqual(ancien.journal);
      expect(nouveau.journal.length).toBeGreaterThan(30);
    });
    devis.forEach((f, i) => {
      const ancien = pdfV1(v1, `pdf(S.dev[${i}],true)`);
      const nouveau = pdfV2((n) => facturePdf(n, d, f, true));
      expect(nouveau.nom, f.numero).toBe(ancien.nom);
      expect(nouveau.journal, f.numero).toEqual(ancien.journal);
    });
    expect(
      pdfV2((n) => facturePdf(n, d, longue)).journal.filter((l) => l.startsWith('["addPage"'))
        .length,
    ).toBeGreaterThan(0);
    v1.definir({ ...d, Y: 2026, Q: 0 });
  });

  it('bulletins de paie en PDF', () => {
    charger();
    // un bulletin avec heures supplémentaires, prime et absence
    const sal: Salarie = { ...(d.salaries[0] as Salarie) };
    const v: VariablesPaie = {
      mois: '2026-05',
      hs25: 8,
      hs50: 2.5,
      prime: 150,
      absence: 42.5,
      datePaie: '2026-05-29',
    };
    const paie = [
      ...d.paie,
      {
        id: 'bsup',
        mois: '2026-05',
        salarie: sal.nom,
        salId: sal.id,
        variables: v,
        detail: calcBulletin(sal, v, tauxDe(d.taux)),
      },
    ];
    v1.definir({ ...d, paie, Y: 2026, Q: 0 });
    let compares = 0;
    let anciens = 0;
    paie.forEach((x, i) => {
      if (!x.detail || !x.variables?.mois) return;
      const salarie = d.salaries.find((z) => z.id === x.salId) ?? { nom: x.salarie };
      const appel = `(()=>{const x=S.pay[${i}];const sal=S.sal.find(z=>z.id===x.salId)||{nom:x.salarie};bulletinPdf(sal,x.variables,x.detail)})()`;
      if (!x.detail.lignes) {
        // ancien bulletin (`L` au lieu de `lignes`) : la v1 échoue, la v2 l'imprime
        expect(() => pdfV1(v1, appel)).toThrow();
        const nouveau = pdfV2((n) => bulletinPdf(n, d, salarie, x.variables ?? {}, x.detail ?? {}));
        expect(nouveau.nom).toBe('Bulletin ' + salarie.nom + ' ' + x.variables.mois + '.pdf');
        expect(nouveau.journal.length).toBeGreaterThan(60);
        anciens++;
        return;
      }
      const ancien = pdfV1(v1, appel);
      const nouveau = pdfV2((n) => bulletinPdf(n, d, salarie, x.variables ?? {}, x.detail ?? {}));
      expect(nouveau.nom, x.id).toBe(ancien.nom);
      expect(nouveau.journal, x.id).toEqual(ancien.journal);
      expect(nouveau.journal.length).toBeGreaterThan(60);
      compares++;
    });
    expect(compares).toBeGreaterThan(3);
    expect(anciens).toBeGreaterThan(0);
    expect(anciens + compares).toBeGreaterThan(5);
    v1.definir({ ...d, Y: 2026, Q: 0 });
  });
});
