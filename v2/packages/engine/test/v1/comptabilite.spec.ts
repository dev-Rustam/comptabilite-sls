import { afterAll, describe, expect, it } from 'vitest';
import {
  balance,
  bankSale,
  bankTva,
  buyT,
  ca3,
  candidates,
  entries,
  fec,
  fecNom,
  inQ,
  inYear,
  invT,
  learned,
  lienLab,
  payT,
  pieceTva,
  plan,
  r2,
  resultat,
  stockAt,
  stockValue,
  suggest,
  tresorerie,
  tvaAttente,
  tvaAttenteTxt,
  tvaMonth,
  tvaQ,
  tvaRecuperee,
  type Dossier,
  type Immobilisation,
} from '../../src';
import { chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeu, tvaDesVoyages } from './jeux';

const ANNEES = [2025, 2026, 2027];
const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];

/**
 * Non-régression : les mêmes données passent dans la v1 (exécutée telle quelle)
 * et dans le moteur de la v2 ; les résultats doivent être identiques.
 */
describe.each(GRAINES)('jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeu(graine));
    v1.definir(d);
  };
  afterAll(() => v1?.fermer());

  it('totaux des factures, des devis et des achats', () => {
    charger();
    expect(d.factures.map(invT)).toEqual(v1.lire('S.inv.map(invT)'));
    expect(d.devis.map(invT)).toEqual(v1.lire('S.dev.map(invT)'));
    expect(d.achats.map(buyT)).toEqual(v1.lire('S.buy.map(buyT)'));
    expect(d.paie.map(payT)).toEqual(v1.lire('S.pay.map(payT)'));
  });

  it('TVA de chaque ligne bancaire', () => {
    charger();
    expect(d.banque.map((b) => [bankSale(b), bankTva(d, b), pieceTva(d, b)])).toEqual(
      v1.lire('S.bank.map(b=>[bankSale(b),bankTva(b),pieceTva(b)])'),
    );
  });

  it('TVA par mois, par trimestre et par année, et déclaration CA3', () => {
    charger();
    for (const y of ANNEES) {
      for (let m = 1; m <= 12; m++) {
        expect(tvaMonth(d, y, m), `${y}-${m}`).toEqual(v1.appeler('tvaMonth', y, m));
      }
      for (let q = 0; q <= 4; q++) {
        const t = tvaQ(d, y, q);
        expect(t, `${y} T${q}`).toEqual(v1.appeler('tvaQ', y, q));
        expect(tvaAttente(d, y, q)).toEqual(v1.appeler('tvaAttente', y, q));
        expect(tvaAttenteTxt(d, y, q)).toBe(v1.appeler('tvaAttenteTxt', y, q));
        // la v1 construit la CA3 dans l'écran : on relit le tableau affiché
        v1.definir({ ...d, Y: y, Q: q });
        expect(ca3(t).map(([c, l, v]) => [c, l, v1.appeler('eur', v)])).toEqual(
          v1.lire(
            '(renderTva(),[...document.querySelectorAll("#ca3 tr")].map(r=>[...r.cells].map(c=>c.textContent)))',
          ),
        );
      }
    }
  });

  // la v1 déduisait toute la TVA d'un billet de train, d'une nuit d'hôtel ou d'un plein. La v2 n'en
  // déduit que la part permise : le reste doit donner la v1 avec des factures qui ne portent que cette part.
  it('la TVA qui ne se récupère pas est le seul écart avec la v1', () => {
    charger();
    const avec = copieJson(jeu(graine, { tvaPerdue: true }));
    const permise = tvaDesVoyages(avec, (tva, r) => tvaRecuperee(tva, r.recup));
    const total = (x: Dossier): number =>
      r2(ANNEES.reduce((s, y) => s + tvaQ(x, y, 0).ded, 0) + tvaAttente(x, 2026, 0).nl);
    v1.definir(avec);
    const deduiteV1 = r2(
      ANNEES.reduce((s, y) => s + v1.appeler<{ ded: number }>('tvaQ', y, 0).ded, 0) +
        v1.appeler<{ nl: number }>('tvaAttente', 2026, 0).nl,
    );
    // l'écart existe bien, et toujours dans le même sens (le jeu n° 3 n'a aucun de ces paiements)
    if (graine === 3) expect(total(avec)).toBe(deduiteV1);
    else expect(total(avec)).toBeLessThan(deduiteV1);
    v1.definir(permise);
    for (const y of ANNEES)
      for (let q = 0; q <= 4; q++) {
        expect(tvaQ(avec, y, q), `${y} T${q}`).toEqual(v1.appeler('tvaQ', y, q));
        expect(tvaAttente(avec, y, q), `${y} T${q}`).toEqual(v1.appeler('tvaAttente', y, q));
      }
    expect(entries(avec, (x) => !!x)).toEqual(v1.lire('entries(d=>!!d)'));
    v1.definir(d);
  });

  // la v1 prenait un avoir pour une facture : sa TVA était « à déduire », et une dépense
  // du même montant le payait. Tout le reste doit donner la v1 sans ce document.
  it('un avoir reçu ne compte pas : comme la v1 sans ce document', () => {
    charger();
    const libres = d.pieces.filter((p) => !p.bankId && !p.achatId && p.sens !== 'vente');
    const avoirs = new Set(libres.filter((_, i) => i % 2 === 0).map((p) => p.id));
    expect(avoirs.size).toBeGreaterThan(0);
    const avec: Dossier = {
      ...d,
      pieces: d.pieces.map((p) => (avoirs.has(p.id) ? { ...p, sens: 'avoir' } : p)),
    };
    v1.definir({ ...d, pieces: d.pieces.filter((p) => !avoirs.has(p.id)) });
    for (const y of ANNEES)
      for (let q = 0; q <= 4; q++) {
        expect(tvaAttente(avec, y, q)).toEqual(v1.appeler('tvaAttente', y, q));
        expect(tvaQ(avec, y, q)).toEqual(v1.appeler('tvaQ', y, q));
      }
    expect(entries(avec, (x) => !!x)).toEqual(v1.lire('entries(d=>!!d)'));
    v1.definir(d);
  });

  it('écritures comptables : année, trimestre et tout', () => {
    charger();
    for (const y of ANNEES) {
      expect(entries(d, (x) => inYear(x, y))).toEqual(v1.lire(`entries(d=>inYear(d,${y}))`));
      for (let q = 1; q <= 4; q++) {
        v1.definir({ ...d, Y: y, Q: q });
        expect(entries(d, (x) => inQ(x, y, q))).toEqual(v1.lire('entries(inQ)'));
      }
    }
    expect(entries(d, (x) => !!x)).toEqual(v1.lire('entries(d=>!!d)'));
  });

  it('balance', () => {
    charger();
    for (const y of ANNEES) {
      expect(balance(entries(d, (x) => inYear(x, y)))).toEqual(
        v1.lire(`balance(entries(d=>inYear(d,${y})))`),
      );
    }
  });

  it('stock : quantités, coût moyen pondéré, valeur et marge', () => {
    charger();
    for (const date of ['2024-12-31', '2025-06-30', '2025-12-31', '2026-12-31', '9999-12-31']) {
      const v2 = stockAt(d, date);
      const ref = v1.appeler<Record<string, unknown>>('stockAt', date);
      expect(v2).toEqual(ref);
      expect(Object.keys(v2)).toEqual(Object.keys(ref));
      expect(stockValue(d, date)).toBe(v1.appeler('stockValue', date));
    }
  });

  it('résultat et impôt sur les sociétés estimé', () => {
    charger();
    for (const y of ANNEES) {
      const v2 = resultat(d, y);
      const ref = v1.appeler<{ ext: Record<string, number> }>('resultat', y);
      expect(v2).toEqual(ref);
      expect(Object.keys(v2.ext)).toEqual(Object.keys(ref.ext));
    }
  });

  it('fichier des écritures comptables (FEC)', () => {
    charger();
    for (const y of ANNEES) expect(fec(d, y)).toBe(v1.appeler('fec', y));
    expect(fecNom(d, 2026)).toBe(
      v1.lire(
        '(String(S.cfg.siret||"").replace(/\\D/g,"").slice(0,9)||"000000000")+"FEC20261231.txt"',
      ),
    );
  });

  it('plans d’amortissement des immobilisations du dossier', () => {
    charger();
    expect(d.immos.map(plan)).toEqual(v1.lire('S.immos.map(plan)'));
  });

  it('propositions de classement des lignes bancaires', () => {
    charger();
    const appris = learned(d);
    expect(appris).toEqual(v1.appeler('learned'));
    expect(d.banque.map((b) => candidates(d, b))).toEqual(v1.lire('S.bank.map(candidates)'));
    expect(d.banque.map((b) => suggest(b, candidates(d, b), appris))).toEqual(
      v1.lire('(L=>S.bank.map(b=>suggest(b,candidates(b),L)))(learned())'),
    );
    expect(d.banque.map((b) => lienLab(d, b.lien))).toEqual(
      v1.lire('S.bank.map(b=>lienLab(b.lien))'),
    );
  });
});

describe('trésorerie : v2 identique à la v1 à différentes dates', () => {
  it.each(['2026-06-15', '2026-01-03', '2026-10-31', '2026-12-31', '2025-03-01', '2027-07-14'])(
    'le %s',
    (aujourdhui) => {
      const v1 = chargerV1(aujourdhui);
      try {
        for (const graine of GRAINES) {
          const d = copieJson(jeu(graine));
          v1.definir(d);
          expect(tresorerie(d, aujourdhui), `jeu ${graine}`).toEqual(v1.appeler('tresorerie'));
        }
      } finally {
        v1.fermer();
      }
    },
  );
});

describe('amortissements : v2 identique à la v1', () => {
  const v1 = chargerV1();
  afterAll(() => v1.fermer());

  it('linéaire et dégressif, toutes durées, avec ou sans sortie', () => {
    const h = hasard(2026);
    const immos: Immobilisation[] = [];
    for (const mode of ['lineaire', 'degressif']) {
      for (const duree of [1, 2, 3, 4, 5, 6, 7, 8, 10, 15, 25, 2.5]) {
        for (let i = 0; i < 12; i++) {
          const dateAcq = h.date(2018, 2026);
          const im: Immobilisation = {
            id: h.hex(32),
            compte: h.choix(['2183', '2182', '205', '2154']),
            valeur: h.montant(100, 90000),
            dateAcq,
            dateService: h.chance(0.5)
              ? ''
              : h.date(+dateAcq.slice(0, 4), +dateAcq.slice(0, 4) + 1),
            duree,
            mode,
            sortie: h.chance(0.35) ? { date: h.date(+dateAcq.slice(0, 4), 2032), prix: 0 } : null,
          };
          immos.push(im);
        }
      }
    }
    // cas limites : fin de mois, 31 du mois, 29 février, 1er janvier
    for (const dateAcq of ['2024-02-29', '2025-01-31', '2025-12-31', '2026-01-01', '2026-07-31']) {
      for (const mode of ['lineaire', 'degressif']) {
        immos.push({ id: 'x', compte: '2183', valeur: 1000.005, dateAcq, duree: 3, mode });
        immos.push({ id: 'y', compte: '2183', valeur: 0.01, dateAcq, duree: 5, mode });
      }
    }
    const donnees = copieJson(immos);
    const reference = v1.appeler<unknown[]>('__map', 'plan', donnees);
    expect(donnees.map(plan)).toEqual(reference);
    expect(reference.length).toBeGreaterThan(290);
    // un bien non cédé, d'une valeur au centime, est amorti en entier
    const auCentime = (v: unknown): boolean =>
      Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) < 1e-6;
    for (const im of donnees.filter(
      (x) => !x.sortie && auCentime(x.valeur) && Number(x.valeur) >= 100,
    )) {
      const dernier = plan(im).slice(-1)[0];
      expect(dernier?.vnc, JSON.stringify(im)).toBe(0);
      expect(dernier?.cum, JSON.stringify(im)).toBe(im.valeur);
    }
  });
});
