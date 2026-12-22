import { afterAll, describe, expect, it } from 'vitest';
import {
  AMORT,
  LIB_A,
  LIB_B,
  LIB_P,
  OUV_F,
  bilanData,
  dossierVide,
  euro0,
  firstDataYear,
  liasseB,
  ouvTotals,
  ouvYear,
  type Dossier,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';

const ANNEES = [2024, 2025, 2026, 2027, 2028];
const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];

describe('bilan et liasse : libellés et numéros de ligne de la v1', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('champs du bilan d’ouverture et rubriques 2033-A et 2033-B', () => {
    v1 = chargerV1();
    expect(OUV_F).toEqual(v1.lire('OUV_F'));
    expect(LIB_A).toEqual(v1.lire('LIB_A'));
    expect(AMORT).toEqual(v1.lire('AMORT'));
    expect(LIB_P).toEqual(v1.lire('LIB_P'));
    expect(LIB_B).toEqual(v1.lire('LIB_B'));
    const valeurs = [0, 0.4, 0.5, 1234.5, -1234.5, 1234567.89, -0.4, 999.5, 1e9];
    expect(valeurs.map(euro0)).toEqual(v1.appeler('__map', 'euro0', valeurs));
  });
});

describe.each(GRAINES)('bilan du jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026 });
  };
  afterAll(() => v1?.fermer());

  it('premier exercice et totaux du bilan d’ouverture', () => {
    charger();
    for (const annee of ANNEES) {
      v1.definir({ ...d, Y: annee });
      expect(firstDataYear(d, annee)).toBe(v1.appeler('firstDataYear'));
      expect(ouvYear(d, annee)).toBe(v1.appeler('ouvYear'));
      expect(ouvTotals(d, annee)).toEqual(v1.appeler('ouvTotals'));
    }
  });

  it('bilan au 31 décembre de chaque année', () => {
    charger();
    v1.definir({ ...d, Y: 2026 });
    for (const y of ANNEES) {
      const b = bilanData(d, y, 2026);
      expect(b, String(y)).toEqual(v1.appeler('bilanData', y));
      // même ordre des lignes : la liasse les affiche dans cet ordre
      if (b) {
        expect(Object.keys(b.A)).toEqual(v1.lire(`Object.keys(bilanData(${y}).A)`));
        expect(Object.keys(b.P)).toEqual(v1.lire(`Object.keys(bilanData(${y}).P)`));
      }
    }
  });

  it('compte de résultat de la liasse (2033-B)', () => {
    charger();
    for (const y of ANNEES) {
      const l = liasseB(d, y);
      expect(l, String(y)).toEqual(v1.appeler('liasseB', y));
      expect(Object.keys(l.L)).toEqual(v1.lire(`Object.keys(liasseB(${y}).L)`));
    }
  });
});

describe('bilan : cas particuliers', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('dossier vide : le premier exercice est l’année affichée', () => {
    v1 = chargerV1();
    const d = dossierVide();
    for (const annee of [2025, 2026]) {
      v1.definir({ ...d, Y: annee });
      expect(ouvYear(d, annee)).toBe(v1.appeler('ouvYear'));
      for (const y of [annee - 1, annee, annee + 1]) {
        expect(bilanData(d, y, annee)).toEqual(v1.appeler('bilanData', y));
        expect(liasseB(d, y)).toEqual(v1.appeler('liasseB', y));
      }
    }
  });

  it('un dossier cohérent donne un bilan équilibré, comme en v1', () => {
    const d: Dossier = {
      ...dossierVide(),
      ouv: { annee: 2026, capital: 10000, banque: 10000 },
      factures: [
        {
          id: 'f'.repeat(32),
          numero: 'F-2026-0001',
          client: 'Client Inventé',
          date: '2026-02-10',
          taux: 20,
          lignes: [{ desc: 'Vente', qte: 1, pu: 1000 }],
          payee: true,
          datePaiement: '2026-02-20',
        },
      ],
      achats: [
        {
          id: 'a'.repeat(32),
          type: 'france',
          date: '2026-03-05',
          fournisseur: 'Fournisseur Inventé',
          ht: 500,
          tva: 100,
        },
      ],
      banque: [
        {
          id: 'b1',
          date: '2026-02-20',
          libelle: 'VIR CLIENT INVENTE',
          montant: 1200,
          lien: { type: 'inv', id: 'f'.repeat(32) },
        },
        {
          id: 'b2',
          date: '2026-03-06',
          libelle: 'PRLV FOURNISSEUR INVENTE',
          montant: -600,
          lien: { type: 'buy', id: 'a'.repeat(32) },
        },
        {
          id: 'b3',
          date: '2026-03-31',
          libelle: 'FRAIS BANCAIRES',
          montant: -50,
          lien: { type: 'other', id: 'frais' },
        },
      ],
    };
    v1 = chargerV1();
    v1.definir({ ...d, Y: 2026 });
    const b = bilanData(d, 2026);
    expect(b).toEqual(v1.appeler('bilanData', 2026));
    expect(b?.ouv.ecart).toBe(0);
    expect(b?.ecart).toBe(0);
    // résultat : 1 000 de ventes, 500 d'achats, 50 de frais ; impôt estimé à 15 %
    expect(b?.cur.res).toBe(450);
    expect(b?.cur.is).toBe(67.5);
    expect(b?.cur.net).toBe(382.5);
    // l'année suivante, le résultat passe en report à nouveau et le bilan reste équilibré
    const suivant = bilanData(d, 2027, 2026);
    expect(suivant).toEqual(v1.appeler('bilanData', 2027));
    expect(suivant?.ecart).toBe(0);
  });

  it('un bilan d’ouverture rééquilibré par le report à nouveau n’a plus d’écart', () => {
    const d = copieJson(jeuComplet(1));
    v1 = v1 ?? chargerV1();
    v1.definir({ ...d, Y: 2026 });
    const avant = v1.appeler<{ ecart: number }>('ouvTotals');
    d.ouv.ran = Math.round((Number(d.ouv.ran || 0) + avant.ecart) * 100) / 100;
    v1.definir({ ...d, Y: 2026 });
    expect(ouvTotals(d, 2026)).toEqual(v1.appeler('ouvTotals'));
    expect(ouvTotals(d, 2026).ecart).toBe(0);
  });
});
