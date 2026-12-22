import { afterAll, describe, expect, it } from 'vitest';
import {
  annualData,
  annualTotals,
  coInfo,
  comptesPdf,
  dossierVide,
  indicateurs,
  n0,
  pctS,
  pdfT,
  plaquettePdf,
  sigOf,
  type Dossier,
} from '../../src';
import { AUJOURDHUI, chargerV1, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';
import { pdfV1, pdfV2 } from './pdf';

const ANNEES = [2024, 2025, 2026, 2027, 2028];
const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];

describe('comptes annuels : mise en forme des montants et des textes', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('montants à l’euro, variations en % et texte des PDF', () => {
    v1 = chargerV1();
    const montants = [0, 0.4, 0.5, -0.5, 999.5, 1234.56, -1234.56, 1234567.891, -0.49, null, ''];
    expect(montants.map((v) => n0(v))).toEqual(v1.appeler('__map', 'n0', montants));
    const couples: [number, number][] = [
      [120, 100],
      [100, 120],
      [0, 100],
      [100, 0],
      [5, 0.5],
      [-50, 100],
      [100, -50],
      [1234.56, 1000.01],
    ];
    expect(couples.map(([a, b]) => pctS(a, b))).toEqual(
      v1.lire(`${JSON.stringify(couples)}.map(([a,b])=>pctS(a,b))`),
    );
    const textes = [
      '1\u202f234,50\u00a0€ — « cœur » … ‘a’ “b” – x',
      'Société à l’Œuvre',
      'émoji 😀 retiré, tabulation\tgardée',
      null,
      42,
    ];
    expect(textes.map(pdfT)).toEqual(v1.appeler('__map', 'pdfT', textes));
  });
});

describe.each(GRAINES)('comptes annuels du jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026 });
  };
  afterAll(() => v1?.fermer());

  it('bilan détaillé, compte de résultat, totaux et soldes de gestion', () => {
    charger();
    v1.definir({ ...d, Y: 2026 });
    expect(coInfo(d)).toEqual(v1.appeler('coInfo'));
    for (const y of ANNEES) {
      const N = annualData(d, y, 2026);
      expect(N, String(y)).toEqual(v1.appeler('annualData', y));
      expect(annualTotals(N), String(y)).toEqual(v1.lire(`annualTotals(annualData(${y}))`));
      if (N?.CR) {
        expect(sigOf(N.CR), String(y)).toEqual(v1.lire(`sigOf(annualData(${y}).CR)`));
      }
    }
  });

  it.each([2025, 2026, 2027])('comptes annuels %i en PDF', (y) => {
    charger();
    v1.definir({ ...d, Y: y });
    const attendu = pdfV1(v1, 'comptesPdf()');
    const obtenu = pdfV2((nouveau) => comptesPdf(nouveau, d, y, AUJOURDHUI));
    expect(obtenu.nom).toBe(attendu.nom);
    expect(obtenu.message).toBe(attendu.message);
    expect(obtenu.journal).toEqual(attendu.journal);
  });

  it.each([2025, 2026, 2027])('plaquette bancaire %i en PDF', (y) => {
    charger();
    v1.definir({ ...d, Y: y });
    const attendu = pdfV1(v1, 'plaquettePdf()');
    const obtenu = pdfV2((nouveau) => plaquettePdf(nouveau, d, y, AUJOURDHUI));
    expect(obtenu.nom).toBe(attendu.nom);
    expect(obtenu.message).toBe(attendu.message);
    expect(obtenu.journal).toEqual(attendu.journal);
  });
});

describe('comptes annuels : cas particuliers', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('avant le premier exercice : pas de PDF, le même message qu’en v1', () => {
    v1 = chargerV1();
    const d = copieJson(jeuComplet(1));
    for (const y of [2023, 2024]) {
      v1.definir({ ...d, Y: y });
      const comptes = pdfV2((nouveau) => comptesPdf(nouveau, d, y, AUJOURDHUI));
      expect(comptes).toEqual(pdfV1(v1, 'comptesPdf()'));
      expect(comptes.nom).toBeNull();
      const plaquette = pdfV2((nouveau) => plaquettePdf(nouveau, d, y, AUJOURDHUI));
      expect(plaquette).toEqual(pdfV1(v1, 'plaquettePdf()'));
      expect(plaquette.nom).toBeNull();
    }
  });

  it('dossier vide : des comptes à zéro, dessinés comme en v1', () => {
    v1 = v1 ?? chargerV1();
    const d = dossierVide();
    v1.definir({ ...d, Y: 2026 });
    expect(annualData(d, 2026)).toEqual(v1.appeler('annualData', 2026));
    expect(pdfV2((nouveau) => comptesPdf(nouveau, d, 2026, AUJOURDHUI))).toEqual(
      pdfV1(v1, 'comptesPdf()'),
    );
    expect(pdfV2((nouveau) => plaquettePdf(nouveau, d, 2026, AUJOURDHUI))).toEqual(
      pdfV1(v1, 'plaquettePdf()'),
    );
  });

  it('les 9 ratios de la plaquette sont ceux que la v1 écrit dans le PDF', () => {
    v1 = v1 ?? chargerV1();
    const d = copieJson(jeuComplet(2));
    v1.definir({ ...d, Y: 2026 });
    const N = annualData(d, 2026);
    const TN = annualTotals(N);
    if (!N?.CR || !TN) throw new Error('le jeu d’essai n° 2 devrait avoir des comptes 2026');
    const { ratios } = indicateurs({ ...N, CR: N.CR }, TN);
    expect(ratios).toHaveLength(9);
    const textes = pdfV1(v1, 'plaquettePdf()')
      .journal.map((ligne) => JSON.parse(ligne) as [string, unknown[]])
      .filter(([nom]) => nom === 'text')
      .map(([, args]) => args[0]);
    for (const [libelle, valeur] of ratios) {
      const i = textes.indexOf(pdfT(libelle));
      expect(i, libelle).toBeGreaterThan(-1);
      expect(textes[i + 1], libelle).toBe(pdfT(valeur));
    }
  });
});
