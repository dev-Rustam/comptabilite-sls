import { afterAll, describe, expect, it } from 'vitest';
import { num, r2 } from '../src';
import { chargerV1 } from './v1/charger';

const v1 = chargerV1();
const r2V1 = (n: unknown): number => v1.appelerBrut<number>('r2', n);
const numV1 = (v: unknown): number => v1.appelerBrut<number>('num', v);

afterAll(() => v1.fermer());

describe('r2 : arrondi au centime', () => {
  it('arrondit comme la v1 sur les cas connus', () => {
    expect(r2(1.005)).toBe(1); // et non 1,01 : c'est le comportement de la v1
    expect(r2(2.675)).toBe(2.68);
    expect(r2(1.345)).toBe(1.35);
    expect(r2(-1.005)).toBe(-1);
    expect(r2(-2.5)).toBe(-2.5);
    expect(r2(0.1 + 0.2)).toBe(0.3);
    expect(r2('12.345')).toBe(12.35);
    expect(r2(null)).toBe(0);
    expect(r2(undefined)).toBe(0);
    expect(r2('')).toBe(0);
    expect(r2('abc')).toBe(0);
  });

  it('donne exactement le résultat de la v1 sur des milliers de montants', () => {
    // suite pseudo-aléatoire reproductible, avec beaucoup de demi-centimes (x,xx5)
    let graine = 20260101;
    const alea = () => {
      graine = (graine * 1103515245 + 12345) % 2147483648;
      return graine / 2147483648;
    };
    for (let i = 0; i < 20000; i++) {
      const entier = Math.floor(alea() * 200000) - 100000;
      const valeurs = [
        entier / 1000, // trois décimales : une sur dix finit par 5
        (entier * 10 + 5) / 10000, // toujours un demi-centime
        alea() * 1e6 - 5e5,
        entier / 100 + entier / 300,
      ];
      for (const v of valeurs) {
        expect(Object.is(r2(v), r2V1(v)), `r2(${v})`).toBe(true);
      }
    }
  });

  it('traite comme la v1 ce qui n’est pas un nombre', () => {
    for (const v of [
      null,
      undefined,
      '',
      ' ',
      '12',
      '12.5',
      '1e3',
      'x',
      true,
      false,
      NaN,
      Infinity,
      -0,
    ]) {
      expect(Object.is(r2(v as never), r2V1(v)), `r2(${String(v)})`).toBe(true);
    }
  });
});

describe('num : lecture d’un nombre saisi', () => {
  const saisies: unknown[] = [
    '1 234,56 €',
    '1\u00a0234,56',
    '1\u202f234,56',
    '1.234,56',
    '1,234.56',
    '1,234,567',
    '12,5',
    '12.5',
    '-45,10',
    '0,005',
    '',
    ' ',
    'abc',
    '12abc',
    '€',
    null,
    undefined,
    0,
    12.345,
    -7,
    NaN,
    true,
    '1e3',
    '.5',
    ',5',
    '1.2.3',
    '1,2.3,4',
  ];

  it('lit les formats français et anglais', () => {
    expect(num('1 234,56 €')).toBe(1234.56);
    expect(num('1.234,56')).toBe(1234.56);
    expect(num('1,234.56')).toBe(1234.56);
    expect(num('1,234,567')).toBe(1234567);
    expect(num('12,5')).toBe(12.5);
    expect(num('abc')).toBe(0);
    expect(num(null)).toBe(0);
    expect(num(12.345)).toBe(12.345);
  });

  it('donne exactement le résultat de la v1', () => {
    for (const v of saisies) {
      expect(Object.is(num(v), numV1(v)), `num(${JSON.stringify(v)})`).toBe(true);
    }
  });
});
