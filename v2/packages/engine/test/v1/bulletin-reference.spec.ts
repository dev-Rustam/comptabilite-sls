import { afterAll, describe, expect, it } from 'vitest';
import { chargerV1 } from './charger';

/**
 * Vérification de départ du banc de comparaison : la v1, exécutée telle
 * quelle, donne bien le bulletin de référence de la mission.
 */
describe('la v1 exécutée dans les tests', () => {
  const v1 = chargerV1();
  afterAll(() => v1.fermer());

  it('voit la date figée', () => {
    expect(v1.appeler('today')).toBe('2026-06-15');
    expect(v1.lire('S.Y')).toBe(2026);
    expect(v1.lire('S.Q')).toBe(2);
  });

  it('donne 233,03 € net pour 24 h à 12,31 €', () => {
    const bulletin = v1.appeler<{ net: number; brut: number }>(
      'calcBulletin',
      { heures: 24, tauxHoraire: 12.31, prevSalPct: 0.248, prevPatPct: 0.372, pas: 0 },
      { hs25: 0, hs50: 0, prime: 0, absence: 0 },
    );
    expect(bulletin.brut).toBe(295.44);
    expect(bulletin.net).toBe(233.03);
  });
});
