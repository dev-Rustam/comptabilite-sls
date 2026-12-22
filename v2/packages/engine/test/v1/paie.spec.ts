import { afterAll, describe, expect, it } from 'vitest';
import { TAUX_DEF, calcBulletin, type Salarie, type Taux, type VariablesPaie } from '../../src';
import { chargerV1 } from './charger';
import { copieJson, hasard } from './jeux';

describe('bulletin de paie : v2 identique à la v1', () => {
  const v1 = chargerV1();
  afterAll(() => v1.fermer());

  it('cas de référence : 24 h à 12,31 € donnent 233,03 € net', () => {
    const salarie: Salarie = {
      id: 's1',
      heures: 24,
      tauxHoraire: 12.31,
      prevSalPct: 0.248,
      prevPatPct: 0.372,
      pas: 0,
    };
    const variables: VariablesPaie = { hs25: 0, hs50: 0, prime: 0, absence: 0 };
    const bulletin = calcBulletin(salarie, variables);
    expect(bulletin.brut).toBe(295.44);
    expect(bulletin.net).toBe(233.03);
    expect(bulletin.cotSal).toBe(62.41);
    expect(bulletin.cotPat).toBe(4.88);
    v1.definir({});
    expect(bulletin).toEqual(v1.appeler('calcBulletin', salarie, variables));
  });

  it('sans prévoyance : 233,86 € net', () => {
    const bulletin = calcBulletin({ id: 's1', heures: 24, tauxHoraire: 12.31 }, {});
    expect(bulletin.net).toBe(233.86);
  });

  it('3 000 bulletins tirés au sort, avec les taux par défaut puis des taux modifiés', () => {
    const h = hasard(233);
    const jeuxDeTaux: Partial<Taux>[] = [
      {},
      { effectif: 11, cfpBulletin: 1 },
      { effectif: 20, at: 2.35 },
      { effectif: 50, rgSmicCourant: 0 },
      { effectif: 0, pmss: 3925, smicH: 11.88, heuresMois: 151.67 },
      { ...TAUX_DEF, maj: '2027-01-01', vplSal: 6.93, csgD: 6.8, rgTdelta: 0.3821, hsRedSal: 11.5 },
    ];
    for (const taux of jeuxDeTaux) {
      v1.definir({ taux });
      const cas: [Salarie, VariablesPaie][] = Array.from({ length: 500 }, () => {
        const horaire = h.chance(0.35);
        const salarie: Salarie = {
          id: h.hex(8),
          heures: h.choix([151.67, 151.67, 24, 35, 86.67, 130, 169, 0, '', '121,34']),
          pas: h.choix([0, 0, 2.1, 7.5, 11, '3,5', 43]),
          mutuelleSal: h.chance(0.4) ? h.montant(5, 80) : 0,
          mutuellePat: h.chance(0.4) ? h.montant(5, 120) : 0,
          prevSalPct: h.chance(0.5) ? h.choix([0.248, 0.6, 0.75, 1.5]) : 0,
          prevPatPct: h.chance(0.5) ? h.choix([0.372, 0.6, 1.5, 1.52]) : 0,
          prevSal: h.chance(0.15) ? h.montant(1, 30) : 0,
          prevPat: h.chance(0.15) ? h.montant(1, 60) : 0,
        };
        if (horaire) salarie.tauxHoraire = h.choix([12.31, 13.5, 15.005, 22.75, 48]);
        else {
          salarie.salaireBase = h.choix([
            1867.06,
            1900,
            2250.5,
            3100,
            4005,
            4200,
            6500,
            12000,
            33000,
            h.montant(400, 9000),
          ]);
        }
        if (h.chance(0.2)) salarie.at = h.choix([1.1, 2.35, 4.6, '3,2']);
        const variables: VariablesPaie = {
          mois: '2026-06',
          hs25: h.chance(0.3) ? h.choix([1, 4, 8, 17.33, '2,5']) : 0,
          hs50: h.chance(0.15) ? h.choix([1, 3.5, 10]) : 0,
          prime: h.chance(0.3) ? h.montant(10, 2500) : 0,
          absence: h.chance(0.2) ? h.montant(10, 900) : 0,
        };
        return [salarie, variables];
      });
      const donnees = copieJson(cas);
      const reference = v1.lire<unknown[]>(
        `${JSON.stringify(donnees)}.map(([s,v])=>calcBulletin(s,v))`,
      );
      donnees.forEach(([salarie, variables], i) => {
        expect(
          calcBulletin(salarie, variables, taux),
          JSON.stringify([taux, salarie, variables]),
        ).toEqual(reference[i]);
      });
    }
  });
});
