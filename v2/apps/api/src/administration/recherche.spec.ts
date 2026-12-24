import { describe, expect, it } from 'vitest';
import { chercheur } from './recherche';

const trouve = (q: string, ...champs: (string | null)[]): boolean => chercheur(q)(champs);

describe('recherche du super administrateur', () => {
  it('ignore les accents, les majuscules et l’ordre des mots', () => {
    expect(trouve('hélène dupre', 'Dupré Hélène', 'helene@exemple.test')).toBe(true);
    expect(trouve('HELENE', 'Dupré Hélène')).toBe(true);
    expect(trouve('dupre exemple', 'Dupré Hélène', 'helene@exemple.test')).toBe(true);
    // tous les mots doivent être là
    expect(trouve('helene martin', 'Dupré Hélène')).toBe(false);
    expect(trouve('@exemple.test', 'x', 'helene@exemple.test')).toBe(true);
  });

  it('trouve un numéro avec ou sans espaces, en entier ou par le début', () => {
    const siret = '000 000 018 00012';
    for (const q of ['000000018', '000 000 018', '000.000.018', '00000001800012', siret])
      expect(trouve(q, 'Boulangerie', siret), q).toBe(true);
    expect(trouve('fr 00 000000018', 'Boulangerie', 'FR00000000018')).toBe(true);
    expect(trouve('111111118', 'Boulangerie', siret)).toBe(false);
  });

  it('une recherche vide garde tout ; un champ absent ne gêne pas', () => {
    expect(trouve('', null)).toBe(true);
    expect(trouve('   ', 'x')).toBe(true);
    expect(trouve('x', null, null)).toBe(false);
    // rien de spécial dans la recherche n'est interprété
    expect(trouve('.*', 'abc')).toBe(false);
    expect(trouve('%', 'abc')).toBe(false);
  });
});
