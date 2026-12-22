import { describe, expect, it } from 'vitest';
import { versDecimal, versDecimaux, versNombre } from './decimal';

describe('décimaux exacts', () => {
  it('garde tous les chiffres d’un nombre', () => {
    expect(versDecimal(0.1 + 0.2)?.toString()).toBe('0.30000000000000004');
    expect(versDecimal(1.005)?.toString()).toBe('1.005');
    expect(versDecimal(1e-7)?.toString()).toBe('1e-7');
    expect(versDecimal(-4521.37)?.toString()).toBe('-4521.37');
    expect(versDecimal(0)?.toString()).toBe('0');
  });

  it('laisse vide ce qui est vide ou impossible à écrire', () => {
    expect(versDecimal(null)).toBeNull();
    expect(versDecimal(undefined)).toBeNull();
    expect(versDecimal(NaN)).toBeNull();
    expect(versDecimal(Infinity)).toBeNull();
    expect(versNombre(null)).toBeNull();
    expect(versNombre(undefined)).toBeNull();
  });

  it('redonne exactement le nombre de départ', () => {
    for (const n of [
      0.1 + 0.2,
      1.005,
      2.675,
      1 / 3,
      123456789.12,
      -0.015,
      5e-324,
      1.7976931348623157e308,
    ]) {
      expect(Object.is(versNombre(versDecimal(n)), n)).toBe(true);
    }
  });

  it('convertit une liste en retirant les valeurs impossibles', () => {
    expect(versDecimaux([120, NaN, 19.99]).map(String)).toEqual(['120', '19.99']);
    expect(versDecimaux(null)).toEqual([]);
  });
});
