import { describe, expect, it } from 'vitest';
import { GESTES_AIDE, TEXTES_AIDE, lireDroitsAide } from '../src';

describe('ce que le super administrateur confie à son équipe', () => {
  it('ne lit un geste permis que s’il est écrit « oui », sans rien inventer', () => {
    const rien = Object.fromEntries(GESTES_AIDE.map((g) => [g, false]));
    for (const brut of [null, undefined, 'tout', 12, [], {}, { tout: true }])
      expect(lireDroitsAide(brut)).toEqual(rien);
    expect(
      lireDroitsAide({ voirComme: true, bloquer: 'oui', inviter: 1, journal: null, autre: true }),
    ).toEqual({ ...rien, voirComme: true });
    // (ce qui est hérité ne compte pas)
    expect(lireDroitsAide(Object.create({ voirComme: true }))).toEqual(rien);
  });

  it('dit en clair ce que permet chaque geste', () => {
    for (const g of GESTES_AIDE) expect(TEXTES_AIDE[g].aide).toMatch(/\.$/);
  });
});
