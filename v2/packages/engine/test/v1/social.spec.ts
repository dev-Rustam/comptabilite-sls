import { afterAll, describe, expect, it } from 'vitest';
import {
  REG_H,
  SOC_F,
  SUIVI,
  VIS_T,
  actif,
  addMonths,
  carteEtat,
  daysTo,
  payDetail,
  regRows,
  salariesTries,
  visState,
  type Dossier,
  type Etiquette,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';

const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];
const JOURS = ['2025-03-01', '2026-06-15', '2027-12-31'];

/** L'étiquette de la v2, écrite comme la v1 l'affiche. */
const html = (e: Etiquette): string =>
  `<span class="tag${e.niveau === 'ok' ? ' ok' : e.niveau === 'alerte' ? ' no' : ''}">${e.texte}</span>`;

describe('social : listes et dates de la v1', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('types de visite, suivis, organismes et colonnes du registre', () => {
    v1 = chargerV1();
    expect(VIS_T).toEqual(v1.lire('VIS_T'));
    expect(SUIVI).toEqual(v1.lire('SUIVI'));
    expect(SOC_F).toEqual(v1.lire('SOC_F'));
    expect(REG_H).toEqual(v1.lire('REG_H'));
  });

  it('ajout de mois et nombre de jours avant une date', () => {
    v1 = v1 ?? chargerV1();
    const dates = [
      '2026-01-31',
      '2024-02-29',
      '2025-12-15',
      '2026-06-15',
      '2026-08-31',
      '2023-03-30',
    ];
    for (const date of dates) {
      for (const mois of [0, 1, 3, 12, 24, 36, 60, 108, -1, 11]) {
        expect(addMonths(date, mois), `${date} + ${mois}`).toBe(
          v1.appeler('addMonths', date, mois),
        );
      }
      expect(daysTo(date, '2026-06-15')).toBe(v1.appeler('daysTo', date));
    }
  });
});

describe.each(JOURS)('social au %s : v2 identique à la v1', (jour) => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it.each(GRAINES)('jeu d’essai n° %i', (graine) => {
    v1 = v1 ?? chargerV1(jour);
    const d: Dossier = copieJson(jeuComplet(graine));
    v1.definir(d);

    // salariés présents et suivi médical
    expect(d.salaries.map((s) => actif(s, jour))).toEqual(v1.lire('S.sal.map(actif)'));
    const etats = d.salaries.map((s) => {
      const { etat, ...reste } = visState(s, jour);
      return { ...reste, tag: html(etat) };
    });
    expect(etats).toEqual(v1.lire('S.sal.map(visState)'));

    // cartes BTP : l'état affiché dans l'écran Social de la v1
    v1.executer('renderSocial()');
    const cartes = v1.lire<string[]>(
      `[...document.querySelectorAll('#sv_btp td[data-l="État"]')].map(td=>td.innerHTML)`,
    );
    expect(cartes).toHaveLength(d.salaries.length);
    expect(salariesTries(d, jour).map((s) => html(carteEtat(s, jour)))).toEqual(cartes);
    const noms = v1.lire<string[]>(
      `[...document.querySelectorAll('#sv_btp td[data-l="Salarié"]')].map(td=>td.textContent)`,
    );
    expect(salariesTries(d, jour).map((s) => s.nom)).toEqual(noms);

    // retraite, prévoyance et mutuelle par mois
    for (const y of [2025, 2026, 2027]) {
      expect(payDetail(d, y), String(y)).toEqual(v1.appeler('payDetail', y));
    }

    // registre unique du personnel
    expect(regRows(d)).toEqual(v1.appeler('regRows'));
  });
});
