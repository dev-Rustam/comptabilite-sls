import { afterAll, describe, expect, it } from 'vitest';
import {
  appliquerListe,
  cellVal,
  colonneMontant,
  colonnesMontant,
  effacerListe,
  encaissementsAuto,
  etatListeVide,
  eur,
  frDate,
  salesMatches,
  trierColonne,
  ventesEncaissees,
  type Dossier,
  type EtatListe,
  type LigneListe,
} from '../../src';
import { chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, hasard, jeuVentes } from './jeux';

const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe.each(GRAINES)('encaissements du jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeuVentes(graine));
    v1.definir({ ...d, Y: 2026 });
  };
  afterAll(() => v1?.fermer());

  it('factures reliées à leurs virements', () => {
    charger();
    const M = salesMatches(d);
    expect(
      M.map((m) => [m.f.id, m.fs ? m.fs.map((f) => f.id) : null, m.bs.map((b) => b.id)]),
    ).toEqual(
      v1.lire('salesMatches().map(m=>[m.f.id,m.fs?m.fs.map(f=>f.id):null,m.bs.map(b=>b.id)])'),
    );
    // le jeu doit contenir les trois façons de payer
    if (graine <= 3) {
      expect(M.filter((m) => !m.fs && m.bs.length === 1).length).toBeGreaterThan(0);
      expect(M.filter((m) => m.bs.length > 1).length).toBeGreaterThan(0);
      expect(M.filter((m) => m.fs).length).toBeGreaterThan(0);
    }
  });

  it('enregistrements et message du rapprochement automatique', async () => {
    charger();
    v1.ecritures();
    v1.message();
    v1.executer(
      'setTimeout = (f) => { globalThis.__minuterie = f; return 1 }; scheduleAutoSales()',
    );
    await (v1.executer('__minuterie()') as Promise<void>);
    v1.executer('setTimeout = () => 0');
    const R = encaissementsAuto(d);
    const attendu: Ecriture[] = (R?.ecritures ?? []).map((e) => [
      'update',
      e.collection + '/' + e.id,
      e.donnees,
    ]);
    expect(json(attendu)).toEqual(v1.ecritures());
    expect(R?.message ?? '').toBe(v1.message());
    expect(R?.banque.length ?? 0).toBe(attendu.filter((e) => e[1].startsWith('banque/')).length);
    expect(R?.factures.length ?? 0).toBe(
      attendu.filter((e) => e[1].startsWith('factures/')).length,
    );
  });

  it('une fois reliés, il n’y a plus rien à relier pour ces factures', () => {
    charger();
    const R = encaissementsAuto(d);
    if (!R) return;
    const apres = copieJson(d);
    for (const b of R.banque) {
      const ligne = apres.banque.find((x) => x.id === b.id);
      if (ligne) ligne.lien = b.lien;
    }
    for (const f of R.factures) {
      const facture = apres.factures.find((x) => x.id === f.id);
      if (facture) Object.assign(facture, { payee: f.payee, datePaiement: f.datePaiement });
    }
    v1.definir({ ...apres, Y: 2026 });
    const encore = salesMatches(apres);
    expect(encore.map((m) => [m.f.id, m.bs.map((b) => b.id)])).toEqual(
      v1.lire('salesMatches().map(m=>[m.f.id,m.bs.map(b=>b.id)])'),
    );
    const deja = new Set(R.factures.map((f) => f.id));
    expect(encore.flatMap((m) => m.fs ?? [m.f]).filter((f) => deja.has(f.id))).toEqual([]);
    v1.definir({ ...d, Y: 2026 });
  });

  it.each([2025, 2026, 2027])('factures de vente %i et leur encaissement', (y) => {
    charger();
    v1.definir({ ...d, Y: y });
    v1.executer('renderSalesJustif()');
    const R = ventesEncaissees(d, y);
    const classe = { ok: 'tag ok', alerte: 'tag no', neutre: 'tag' } as const;
    expect(
      R.ventes.map((v) => [
        String(v.f.numero ?? ''),
        frDate(v.f.date),
        String(v.f.client ?? ''),
        eur(v.ttc),
        classe[v.etat.niveau],
        v.etat.texte,
      ]),
    ).toEqual(
      v1.lire(
        `[...document.querySelectorAll('#pcSales tbody tr')].map(tr=>[tr.cells[0].textContent,tr.cells[1].textContent,tr.cells[2].textContent,tr.cells[3].textContent,tr.cells[4].querySelector('span').className,tr.cells[4].textContent])`,
      ),
    );
    expect(R.alerte).toBe(
      v1.lire(`(document.querySelector('#pcSales p.hint')||{textContent:''}).textContent`),
    );
    expect(R.sansFacture.length > 0).toBe(R.alerte !== '');
  });
});

describe('listes : tri par colonne, recherche et filtre par montant, comme la v1', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  interface Tableau {
    titres: string[];
    /** Lignes de la liste : texte de chaque case, et valeur de tri si elle diffère. */
    lignes: { cases: string[]; tri: (string | null)[] }[];
    /** Lignes de total, que la v1 laisse toujours en bas. */
    totaux: string[][];
  }

  function tableauAuHasard(graine: number): Tableau {
    const h = hasard(graine);
    const NOMS = [
      'Éts Çaglar',
      'atelier Lumen',
      'Zèbre SARL',
      'Boulangerie',
      'élan 2',
      'Élan 10',
      'garage',
      'ÉCOLE',
      'Noël & Fils',
      '',
    ];
    const TITRES_NUM = [
      'Montant TTC',
      'HT',
      'Net à payer',
      'TVA',
      'Taux',
      'Quantité',
      'Total',
      'Brut',
      'Valeur',
    ];
    const colonnes = Array.from({ length: h.entier(2, 6) }, () =>
      h.choix([
        'texte',
        'texte',
        'date',
        'euro',
        'euro',
        'pourcent',
        'entier',
        'mixte',
        'eurovide',
      ] as const),
    );
    const titres = colonnes.map((c, i) =>
      h.chance(0.1)
        ? ''
        : c === 'texte'
          ? h.choix(['Client', 'Libellé', 'N°'])
          : c === 'date'
            ? 'Date'
            : h.choix(TITRES_NUM) + (h.chance(0.3) ? ' ' + i : ''),
    );
    const caseDe = (c: (typeof colonnes)[number]): [string, string | null] => {
      switch (c) {
        case 'texte':
          return [h.choix(NOMS) + (h.chance(0.3) ? ' ' + h.entier(1, 30) : ''), null];
        case 'date': {
          const iso = h.date(2024, 2027);
          return [iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4), null];
        }
        case 'euro':
          return [
            eur(h.chance(0.3) ? -h.montant(0, 3000) : h.montant(0, 30000)).replace(
              '-',
              h.chance(0.5) ? '−' : '-',
            ),
            null,
          ];
        case 'pourcent':
          return [String(h.montant(0, 100)).replace('.', ',') + h.choix([' %', '%']), null];
        case 'entier':
          return [h.choix(['', '-']) + h.entier(0, 5000), null];
        case 'eurovide':
          return h.chance(0.4) ? [h.choix(['', '—', ' ']), null] : [eur(h.montant(0, 900)), null];
        case 'mixte':
          return h.chance(0.5)
            ? [eur(h.montant(0, 900)), null]
            : [h.choix(NOMS), h.chance(0.5) ? String(h.entier(1, 99)) : null];
      }
    };
    const n = h.choix([2, 3, 5, 8, 12, 20]);
    const lignes = Array.from({ length: n }, () => {
      // une ligne peut avoir une case de moins que les titres
      const nbCases = colonnes.length - (h.chance(0.1) ? 1 : 0);
      const cases = colonnes.slice(0, nbCases).map(caseDe);
      return { cases: cases.map((c) => c[0]), tri: cases.map((c) => c[1]) };
    });
    const totaux = h.chance(0.5)
      ? [['Total', eur(123.45)].slice(0, Math.max(1, colonnes.length - 2))]
      : [];
    return { titres, lignes, totaux };
  }

  it('lecture d’une case : date, nombre ou texte', () => {
    v1 = chargerV1();
    const CASES = [
      '12/03/2026',
      '12/03/2026 à 10 h',
      '1 234,56 €',
      '1\u202f234,56\u00a0€',
      '−45,00 €',
      '-45,00 €',
      '12,5 %',
      '20%',
      '42',
      '-7',
      '1 000',
      '3,14',
      '12 rue des Lilas',
      '2026-03-12',
      'F-2026-0001',
      'Éts Çaglar & Fils',
      '',
      '—',
      '  espaces  ',
      '€',
      '12 € par mois',
      'abc 12 %',
    ];
    v1.executer(
      `globalThis.__caseV1 = (t) => { const td = document.createElement('td'); td.textContent = t; return cellVal(td) }`,
    );
    expect(CASES.map(cellVal)).toEqual(v1.appeler('__map', '__caseV1', CASES));
    v1.executer(
      `globalThis.__caseTri = (t) => { const td = document.createElement('td'); td.textContent = 'affiché'; td.setAttribute('data-sort', t); return cellVal(td) }`,
    );
    expect(CASES.map((c) => cellVal(c || 'affiché'))).toEqual(
      v1.appeler('__map', '__caseTri', CASES),
    );
  });

  it('30 listes tirées au hasard, 12 gestes sur chacune', () => {
    v1.executer(`globalThis.__poser = (json, garder) => {
      const t = JSON.parse(json);
      // la v1 garde les choix de chaque liste d'un affichage à l'autre
      if (!garder) for (const k in TBL) delete TBL[k];
      const main = document.querySelector('main');
      const vieux = document.querySelector('#essaiListe'); if (vieux) vieux.remove();
      const hote = document.createElement('section'); hote.id = 'essaiListe';
      const td = (texte, tri) => '<td' + (tri != null ? ' data-sort="' + esc(tri) + '"' : '') + '>' + esc(texte) + '</td>';
      hote.innerHTML = '<div class="scroll"><table><thead><tr>' + t.titres.map((x) => '<th>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>'
        + t.lignes.map((l, i) => '<tr data-rang="' + i + '">' + l.cases.map((c, k) => td(c, l.tri[k])).join('') + '</tr>').join('')
        + t.totaux.map((l) => '<tr class="q">' + l.map((c) => td(c, null)).join('') + '</tr>').join('')
        + '</tbody></table></div>';
      main.appendChild(hote);
      enhanceTables();
    };
    globalThis.__geste = (json) => {
      const g = JSON.parse(json);
      const hote = document.querySelector('#essaiListe');
      const saisir = (sel, valeur, type) => { const e = hote.querySelector(sel); if (!e) return; e.value = valeur; e.dispatchEvent(new window.Event(type, { bubbles: true })) };
      if (g.clic != null) hote.querySelectorAll('thead th')[g.clic].dispatchEvent(new window.Event('click', { bubbles: true }));
      if (g.q != null) saisir('.tf-q', g.q, 'input');
      if (g.min != null) saisir('.tf-min', g.min, 'input');
      if (g.max != null) saisir('.tf-max', g.max, 'input');
      if (g.nc != null) saisir('.tf-c', String(g.nc), 'change');
      if (g.effacer) hote.querySelector('.tf-x').dispatchEvent(new window.Event('click', { bubbles: true }));
    };
    globalThis.__etat = () => {
      const hote = document.querySelector('#essaiListe');
      const lignes = [...hote.querySelectorAll('tbody tr')];
      const choix = hote.querySelector('.tf-c');
      return {
        ordre: lignes.filter((r) => r.dataset.rang != null).map((r) => +r.dataset.rang),
        cachees: lignes.filter((r) => r.hidden).map((r) => +r.dataset.rang).sort((a, b) => a - b),
        totauxEnBas: lignes.slice(lignes.filter((r) => r.dataset.rang != null).length).every((r) => r.classList.contains('q')),
        compteur: (hote.querySelector('.tf-n') || { textContent: null }).textContent,
        colonnes: choix ? [...choix.options].map((o) => +o.value) : [],
        nc: choix ? +choix.value : -1,
        tri: [...hote.querySelectorAll('thead th')].map((c) => c.getAttribute('aria-sort')),
        triables: [...hote.querySelectorAll('thead th')].map((c) => c.classList.contains('sortable')),
      };
    }`);
    interface EtatV1 {
      ordre: number[];
      cachees: number[];
      totauxEnBas: boolean;
      compteur: string | null;
      colonnes: number[];
      nc: number;
      tri: (string | null)[];
      triables: boolean[];
    }
    let gestes = 0;
    for (let graine = 1; graine <= 30; graine++) {
      const t = tableauAuHasard(graine);
      const h = hasard(graine * 31 + 5);
      v1.executer(`__poser(${JSON.stringify(JSON.stringify(t))})`);
      const lignes: LigneListe[] = t.lignes;
      let etat: EtatListe = etatListeVide();
      etat.nc = colonneMontant(t.titres, lignes, etat.nc);
      const comparer = (quoi: string): void => {
        const a = v1.lire<EtatV1>('__etat()');
        const R = appliquerListe(lignes, etat);
        const ou = `liste ${graine}, ${quoi}`;
        expect(R.ordre, ou).toEqual(a.ordre);
        expect(
          [...R.cachees].sort((x, y) => x - y),
          ou,
        ).toEqual(a.cachees);
        expect(R.compteur, ou).toBe(a.compteur);
        expect(colonnesMontant(t.titres, lignes), ou).toEqual(a.colonnes);
        expect(etat.nc, ou).toBe(a.nc);
        expect(
          t.titres.map((_, i) =>
            i === etat.col ? (etat.dir > 0 ? 'ascending' : 'descending') : 'none',
          ),
          ou,
        ).toEqual(a.tri);
        expect(
          t.titres.map((x) => x.trim() !== ''),
          ou,
        ).toEqual(a.triables);
        expect(a.totauxEnBas, ou).toBe(true);
      };
      comparer('au départ');
      const numCols = colonnesMontant(t.titres, lignes);
      for (let k = 0; k < 12; k++) {
        const r = h.n();
        let geste: Record<string, unknown>;
        if (r < 0.4) {
          const avecTitre = t.titres.flatMap((x, i) => (x.trim() ? [i] : []));
          if (!avecTitre.length) continue;
          const i = h.choix(avecTitre);
          geste = { clic: i };
          etat = trierColonne(etat, i, lignes, t.titres[i]);
        } else if (r < 0.6) {
          const q = h.choix([
            '',
            'élan',
            'ELAN 10',
            'caglar',
            'sarl  zebre',
            '2026',
            '12',
            'x',
            'noel fils',
            ' ',
          ]);
          geste = { q };
          etat = { ...etat, q };
        } else if (r < 0.8 && numCols.length) {
          const min = h.choix(['', '0', '100', '12,5', '1 000', 'abc']);
          const max = h.choix(['', '', '50', '2000', '99,99']);
          geste = { min, max };
          etat = { ...etat, min, max };
        } else if (r < 0.9 && numCols.length) {
          const nc = h.choix(numCols);
          geste = { nc };
          etat = { ...etat, nc };
        } else if (r < 0.95) {
          geste = { effacer: true };
          etat = effacerListe(etat);
        } else {
          geste = { redessiner: true };
        }
        v1.executer(`__geste(${JSON.stringify(JSON.stringify(geste))})`);
        // « Effacer » ôte le tri, mais la v1 ne remet les lignes dans l'ordre d'origine
        // qu'à l'affichage suivant : on le provoque. Les choix, eux, sont gardés.
        if (geste.effacer || geste.redessiner) {
          v1.executer(`__poser(${JSON.stringify(JSON.stringify(t))}, true)`);
        }
        gestes++;
        comparer(`geste ${k + 1} ${JSON.stringify(geste)}`);
      }
    }
    expect(gestes).toBeGreaterThan(300);
  });
});
