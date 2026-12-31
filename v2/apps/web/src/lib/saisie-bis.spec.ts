import { describe, expect, it } from 'vitest';
import {
  type PartTapee,
  changerPart,
  enPart,
  lireDateTapee,
  lireMontantTape,
  lirePart,
} from './saisie-bis';

describe('la date tapée au clavier', () => {
  it('se complète avec la date d’avant', () => {
    const lire = (t: string): string => lireDateTapee(t, '2026-03-05');
    expect(lire('12')).toBe('2026-03-12');
    expect(lire('12/4')).toBe('2026-04-12');
    expect(lire('1204')).toBe('2026-04-12');
    expect(lire('12 04 25')).toBe('2025-04-12');
    expect(lire('120425')).toBe('2025-04-12');
    expect(lire('12.04.2025')).toBe('2025-04-12');
    expect(lire('2026-04-12')).toBe('2026-04-12');
  });

  it('refuse un jour qui n’existe pas', () => {
    for (const t of ['', '31/02', '45', '12/13', 'mars', '1/2/3/4', '2026-02-31'])
      expect(lireDateTapee(t, '2026-03-05'), t).toBe('');
  });
});

it('le signe tapé passe avant le sens choisi', () => {
  expect(lireMontantTape('45,90', true)).toBe(-45.9);
  expect(lireMontantTape('45,90', false)).toBe(45.9);
  expect(lireMontantTape('+1 200', true)).toBe(1200);
  expect(lireMontantTape('-45.9', false)).toBe(-45.9);
  expect(lireMontantTape('', true)).toBe(-0);
});

describe('une part de la répartition', () => {
  const vide: PartTapee = { compte: '', libelle: '', ttc: '', taux: 0, tva: '', recup: 'oui' };

  it('la TVA suit le montant et le taux, pas une TVA tapée à la main', () => {
    const p = changerPart({ ...vide, compte: '6063', taux: 20 }, { ttc: '120' }, 'BRICOMAN');
    expect(p.tva).toBe('20,00');
    expect(changerPart(p, { taux: 10 }, 'BRICOMAN').tva).toBe('10,91');
    const main = changerPart(p, { tva: '19,99' }, 'BRICOMAN');
    expect(main.tva).toBe('19,99');
    expect(changerPart(main, { libelle: 'Vis' }, 'BRICOMAN').tva).toBe('19,99');
  });

  it('choisir un compte propose son taux ; un compte sans TVA la retire', () => {
    const p = changerPart({ ...vide, ttc: '110' }, { compte: '6256' }, 'RESTAURANT LE PORT');
    expect(p).toMatchObject({ taux: 10, tva: '10,00', recup: 'oui' });
    expect(changerPart(p, { compte: '455' }, 'RESTAURANT LE PORT')).toMatchObject({
      taux: 0,
      tva: '',
    });
    // pendant qu'on tape, un compte pas encore reconnu ne change rien
    expect(changerPart(p, { compte: 'rec' }, 'X')).toMatchObject({ taux: 10, tva: '10,00' });
  });

  it('se lit et s’affiche sans rien perdre', () => {
    const p = { compte: '6063', libelle: 'Vis', ttc: 120, taux: 20, tva: 20, recup: '80' as const };
    expect(lirePart(enPart(p))).toEqual(p);
  });
});
