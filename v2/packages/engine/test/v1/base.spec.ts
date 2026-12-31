import { afterAll, describe, expect, it } from 'vitest';
import {
  CATS,
  IMMO_CPT,
  JLIB,
  MOIS,
  OD_T,
  PCG26,
  RULES,
  SHORT,
  TAUX_DEF,
  TAUX_LAB,
  TYPES,
  accLab,
  addDays,
  amortAcc,
  canonAcc,
  coefDeg,
  d360,
  dotAcc,
  endOfMonth,
  eur,
  frDate,
  immoLab,
  keyOf,
  normTxt,
  pickLab,
  pickVal,
} from '../../src';
import { chargerV1 } from './charger';
import { hasard } from './jeux';

/** Les constantes et les petites fonctions de la v1, comparées une à une. */
describe('constantes et fonctions de base : v2 identique à la v1', () => {
  const v1 = chargerV1();
  afterAll(() => v1.fermer());

  it('plan comptable 2026 : les 829 comptes de la v1', () => {
    expect(PCG26).toEqual(v1.lire('PCG26'));
    expect(PCG26).toHaveLength(829);
  });

  it('catégories : mêmes clés, dans le même ordre, mêmes comptes', () => {
    expect(SHORT).toEqual(v1.lire('SHORT'));
    expect(Object.keys(CATS)).toEqual(v1.lire('Object.keys(CATS)'));
    expect(CATS).toEqual(v1.lire('CATS'));
  });

  it('intitulés des comptes', () => {
    const codes = [...PCG26.map(([c]) => c), '999', '', '4421', '512'];
    expect(codes.map(accLab)).toEqual(v1.appeler('__map', 'accLab', codes));
  });

  it('règles de classement : mêmes expressions, mêmes réponses', () => {
    const regles = v1.lire<[string, string, string | null][]>(
      'RULES.map(([re,c])=>[re.source,re.flags,typeof c==="function"?null:c])',
    );
    expect(
      RULES.map(([re, c]) => [re.source, re.flags, typeof c === 'function' ? null : c]),
    ).toEqual(regles);
    const qonto = RULES.find(([, c]) => typeof c === 'function')?.[1] as (m: number) => string;
    for (const m of [-9.99, -10, 10, 0, 9.999, -250]) {
      expect(qonto(m)).toBe(v1.lire(`RULES.find(([,c])=>typeof c==="function")[1](${m})`));
    }
  });

  it('paie : taux par défaut et libellés', () => {
    expect(TAUX_DEF).toEqual(v1.lire('TAUX_DEF'));
    expect(TAUX_LAB).toEqual(v1.lire('TAUX_LAB'));
  });

  it('listes fixes', () => {
    expect(MOIS).toEqual(v1.lire('MOIS'));
    expect(TYPES).toEqual(v1.lire('TYPES'));
    // la v2 ajoute le journal de caisse (onglet Situation), les autres sont ceux de la v1
    expect(JLIB).toEqual({ ...v1.lire<Record<string, string>>('JLIB'), CA: 'Caisse' });
    expect(IMMO_CPT).toEqual(v1.lire('IMMO_CPT'));
    expect(
      Object.fromEntries(Object.entries(OD_T).map(([k, t]) => [k, [t.l, t.aide, !!t.provision]])),
    ).toEqual(
      v1.lire(
        'Object.fromEntries(Object.entries(OD_T).map(([k,t])=>[k,[t.l,t.aide,!!t.provision]]))',
      ),
    );
  });

  it('dates', () => {
    const h = hasard(11);
    const dates = Array.from({ length: 400 }, () => h.date(2019, 2032));
    dates.push('2024-02-29', '2026-12-31', '2026-01-01', '2026-03-29', '2026-10-25');
    for (const k of [-400, -120, -31, -1, 0, 1, 20, 30, 45, 180, 366]) {
      expect(dates.map((d) => addDays(d, k))).toEqual(v1.appeler('__map', 'addDays', dates, k));
    }
    const mois = dates.map((d) => d.slice(0, 7));
    expect(mois.map(endOfMonth)).toEqual(v1.appeler('__map', 'endOfMonth', mois));
    expect([...dates, '', '2026-06'].map(frDate)).toEqual(
      v1.appeler('__map', 'frDate', [...dates, '', '2026-06']),
    );
    const paires = dates.slice(0, 200).map((d, i) => [d, dates[i + 200] ?? d] as const);
    expect(paires.map(([a, b]) => d360(a, b))).toEqual(
      v1.lire(`${JSON.stringify(paires)}.map(([a,b])=>d360(a,b))`),
    );
  });

  it('textes : mots-clés, recherche sans accents, montants en euros', () => {
    const textes = [
      'CARTE 4412 TOTAL Station-Service Été',
      'VIR SEPA Éts Çaglar & Fils 2026',
      'prélèvement URSSAF île-de-france n°12',
      '  Société   NORD   Façades ',
      'a b c d',
      'ÀÉÎÕÜ ÿ œuvre ñandú',
      '12345',
      '',
      'x',
      "L'Hôtel-Dieu d'Été",
    ];
    expect(textes.map(keyOf)).toEqual(v1.appeler('__map', 'keyOf', textes));
    expect(textes.map(normTxt)).toEqual(v1.appeler('__map', 'normTxt', textes));
    const montants = [0, 0.005, 1.005, -1.005, 1234.5, -98765.435, 1e6, 0.1 + 0.2, 233.03];
    expect(montants.map(eur)).toEqual(v1.appeler('__map', 'eur', montants));
  });

  it('choix d’un compte dans la liste', () => {
    const cles = Object.keys(CATS);
    expect(cles.map(pickLab)).toEqual(v1.appeler('__map', 'pickLab', cles));
    const codes = ['6061', '6251', '707', '471', '6226', '999', '455', '626', '6063'];
    expect(codes.map(canonAcc)).toEqual(v1.appeler('__map', 'canonAcc', codes));
    const saisies = [
      ...cles.map(pickLab),
      'carburant',
      'CARBURANT',
      'Loyer',
      '6226',
      '6226 · Honoraires',
      'Carburant (6061)',
      'n’importe quoi',
      '',
      'inv|abc',
      'buy|abc',
      'other|loyer',
      '12',
      '9999999',
      'téléphone et internet',
      'Assurances (616)',
      '(6132)',
    ];
    // la v1 rangeait « Voyages et déplacements (6251) » en péages, et « Électricité et énergie
    // (6061) » en carburant : le même compte, mais plus la même part de TVA récupérée
    const confondues = ['deplac', 'energie'].map(pickLab);
    expect(confondues.map(pickVal)).toEqual(['other|deplac', 'other|energie']);
    expect(v1.appeler('__map', 'pickVal', confondues)).toEqual(['other|peage', 'other|carbu']);
    const autres = saisies.filter((x) => !confondues.includes(x));
    expect(autres.map(pickVal)).toEqual(v1.appeler('__map', 'pickVal', autres));
  });

  it('immobilisations : comptes et coefficients', () => {
    const comptes = ['2183', '2182', '205', '207', '211', '213', '275', '2188', '2051', '218'];
    expect(comptes.map(immoLab)).toEqual(v1.appeler('__map', 'immoLab', comptes));
    expect(comptes.map(amortAcc)).toEqual(v1.appeler('__map', 'amortAcc', comptes));
    expect(comptes.map(dotAcc)).toEqual(v1.appeler('__map', 'dotAcc', comptes));
    const durees = [1, 2, 3, 4, 4.5, 5, 6, 6.5, 7, 10, 25];
    expect(durees.map(coefDeg)).toEqual(v1.appeler('__map', 'coefDeg', durees));
  });
});
