import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUCUN_ACHAT,
  AUCUN_PRODUIT,
  accueil,
  ecranStock,
  enTete,
  enregistrerAchat,
  enregistrerProduit,
  eur,
  frDate,
  listeAchats,
  num,
  nouvelAchat,
  ttcAchat,
  tvaProposee,
  type Achat,
  type Dossier,
  type ProduitAchete,
  type SaisieAchat,
} from '../../src';
import { AUJOURDHUI, chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeu, jeuComplet } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

const PERIODES: [number, number][] = [
  [2026, 0],
  [2026, 1],
  [2026, 2],
  [2026, 4],
  [2025, 3],
  [2027, 0],
  [2031, 2],
];

describe('accueil : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
  });
  afterAll(() => v1?.fermer());

  const comparer = (d: Dossier, Y: number, Q: number): void => {
    v1.definir({ ...d, Y, Q });
    v1.executer('renderHome()');
    const vue = JSON.parse(
      v1.executer(`JSON.stringify({
        titre: document.querySelector('#hLab').textContent,
        tva: document.querySelector('#hTva').textContent,
        detail: document.querySelector('#hSub').textContent,
        echeance: document.querySelector('#hDue').textContent,
        mois: [...document.querySelectorAll('#hBars .mrow')].map((r) => ({
          nom: r.querySelector('b').textContent,
          net: r.children[0].children[1].textContent,
          barres: [...r.querySelectorAll('.bar')].map((b) => [b.querySelector('i').getAttribute('style'), b.querySelector('span').textContent]),
        })),
        tuiles: [...document.querySelectorAll('#hTiles .tile')].map((t) => [...t.children].map((c) => c.textContent)),
        aFaire: [...document.querySelectorAll('#hTodo li')].map((li) => ({
          texte: li.textContent,
          rouge: [...li.querySelectorAll('.bad')].map((e) => e.textContent),
          liens: [...li.querySelectorAll('a[data-go]')].map((e) => [e.dataset.go, e.textContent]),
        })),
      })`) as string,
    ) as Record<string, unknown>;
    const A = accueil(d, Y, Q, AUJOURDHUI);
    expect({
      titre: A.titre,
      tva: eur(A.tva),
      detail: A.detail,
      echeance: A.echeance,
      mois: A.mois.map((m) => ({
        nom: m.nom,
        net: 'net ' + eur(m.net),
        barres: [
          ['width:' + m.largeurColl + '%', eur(m.coll)],
          ['width:' + m.largeurDed + '%', eur(m.ded)],
        ],
      })),
      tuiles: A.tuiles.map((t) => (t.note ? [t.libelle, t.valeur, t.note] : [t.libelle, t.valeur])),
      aFaire: A.aFaire.map((l) => ({
        texte: l.map((x) => x.texte).join(''),
        rouge: l.filter((x) => x.alerte).map((x) => x.texte),
        liens: l.filter((x) => x.onglet).map((x) => [x.onglet, x.texte]),
      })),
    }).toEqual(vue);
    v1.executer(
      `document.querySelector('#coName').textContent = S.cfg.nom ? (S.cfg.nom + (S.cfg.siret ? ' · SIRET ' + S.cfg.siret : '')) : "Société à renseigner dans l'onglet Société"`,
    );
  };

  it.each([1, 2, 3, 4, 5])('jeu complet n° %i', (graine) => {
    const d = jeuComplet(graine);
    for (const [Y, Q] of PERIODES) comparer(d, Y, Q);
  });

  it('dossier vide, société sans nom, tout à jour', () => {
    const vide = copieJson(jeu(1, { taille: 0.05 }));
    Object.assign(vide, { factures: [], achats: [], banque: [], pieces: [], paie: [], cfg: {} });
    comparer(vide, 2026, 2);
    comparer(vide, 2026, 0);
    expect(accueil(vide, 2026, 2, AUJOURDHUI).aFaire.map((l) => l[0]?.texte)).toEqual([
      'Remplis les informations de ta société pour tes factures.',
      'Importe ton relevé bancaire du trimestre.',
    ]);
    // une société à jour : tout est relié et justifié
    const net: Dossier = copieJson(vide);
    net.cfg = { nom: 'Société Fictive', siret: '00000000100017' };
    net.banque = [
      {
        id: 'b1',
        date: '2026-05-02',
        libelle: 'VIR CLIENT',
        montant: 120,
        lien: { type: 'other', id: 'ventes' },
      },
    ];
    comparer(net, 2026, 2);
    expect(accueil(net, 2026, 2, AUJOURDHUI).aFaire).toEqual([
      [{ texte: "Tout est à jour pour ce trimestre. Tu peux envoyer l'export à ton comptable." }],
    ]);
    expect(enTete(net)).toBe('Société Fictive · SIRET 00000000100017');
    expect(enTete(vide)).toBe("Société à renseigner dans l'onglet Société");
    for (const d of [net, vide, { ...net, cfg: { nom: 'Seule' } }]) {
      v1.definir({ ...d, odinv: [], immos: [] });
      v1.executer('render()');
      expect(enTete(d)).toBe(v1.lire(`document.querySelector('#coName').textContent`));
    }
  });
});

describe('stock et achats : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
    v1.executer(`globalThis.__achat = (id, s) => {
      const $ = (q) => document.querySelector(q);
      const taper = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      buyForm(id ? S.buy.find((x) => x.id === id) : undefined);
      if (s.type) $('[data-ty="' + s.type + '"]').click();
      $('#b_d').value = s.date; $('#b_f').value = s.fournisseur; $('#b_l').value = s.libelle;
      const vu = {};
      taper($('#b_ht'), s.ht);
      if ($('#b_tv')) { vu.tva = $('#b_tv').value; taper($('#b_tv'), s.tva); vu.ttc = $('#b_ttc').value; }
      if ($('#b_dr')) $('#b_dr').value = s.droits;
      if ($('#b_ba')) { taper($('#b_ba'), s.base); vu.tvaImport = $('#b_ti').value; if (s.tvaImport !== null) $('#b_ti').value = s.tvaImport; }
      for (const p of s.ajouts) {
        if (!$('#b_padd')) break;
        $('#b_padd').click();
        const i = document.querySelectorAll('[data-pk2="pid"]').length - 1;
        const choix = $('[data-pk2="pid"][data-i="' + i + '"]');
        choix.value = p.pid; choix.dispatchEvent(new Event('change', { bubbles: true }));
        taper($('[data-pk2="qte"][data-i="' + i + '"]'), p.qte);
        taper($('[data-pk2="montant"][data-i="' + i + '"]'), p.montant);
      }
      if (s.retirer != null && $('[data-prm="' + s.retirer + '"]')) $('[data-prm="' + s.retirer + '"]').click();
      globalThis.__vu = JSON.stringify(vu);
      $('#fBuy').dispatchEvent(new Event('submit', { cancelable: true }));
    }`);
  });
  afterAll(() => v1?.fermer());

  it.each([1, 2, 3, 4])('écran Stock, jeu n° %i', (graine) => {
    const d = copieJson(jeu(graine));
    // un produit sans référence et un produit jamais vendu ni acheté
    d.produits.push({
      id: 'p-neuf',
      nom: 'Article neuf',
      prixVente: '12,5',
      seuil: 3,
      stockInit: 2,
      coutInit: 4,
    });
    v1.definir(d);
    v1.executer('renderStock()');
    const E = ecranStock(d);
    expect(
      E.lignes.map(({ m, low, pc }) => [
        (m.p.nom ?? '') + (m.p.ref || ''),
        String(m.stock) + (low ? ' · à recommander' : ''),
        eur(m.cump),
        eur(m.val),
        eur(num(m.p.prixVente)),
        String(m.qout),
        eur(m.marge),
        pc == null ? '—' : pc + ' %',
        'Modifier',
      ]),
    ).toEqual(casesV1(v1, '#prodList'));
    expect([eur(E.valeur), eur(E.marge), String(E.aRecommander)]).toEqual(
      v1.lire(`[...document.querySelectorAll('#prodList .tile .num')].map((e) => e.textContent)`),
    );
    expect(E.aRecommander).toBeGreaterThan(0);
    v1.definir({ ...d, produits: [] });
    v1.executer('renderStock()');
    expect(v1.lire(`document.querySelector('#prodList .empty strong').textContent`)).toBe(
      AUCUN_PRODUIT.titre,
    );
    expect(ecranStock({ ...d, produits: [] }).lignes).toEqual([]);
  });

  it('fiche d’un produit', async () => {
    const d = copieJson(jeu(2));
    v1.definir(d);
    const saisie = {
      nom: ' Sprinkler inventé ',
      ref: ' REF-9 ',
      prixVente: '12,50',
      seuil: '5',
      stockInit: '1 000',
      coutInit: '3,333',
    };
    for (const p of [null, d.produits[1] ?? null]) {
      v1.ecritures();
      messages();
      v1.fenetre.__p = JSON.stringify({ id: p?.id ?? null, saisie });
      v1.executer(`{ const { id, saisie } = JSON.parse(__p); const $ = (q) => document.querySelector(q);
        prodForm(id ? S.prod.find((x) => x.id === id) : undefined);
        $('#p_nom').value = saisie.nom; $('#p_ref').value = saisie.ref; $('#p_pv').value = saisie.prixVente;
        $('#p_se').value = saisie.seuil; $('#p_si').value = saisie.stockInit; $('#p_ci').value = saisie.coutInit;
        $('#fProd').dispatchEvent(new Event('submit', { cancelable: true })); }`);
      await laisserFinir();
      const R = enregistrerProduit(p, saisie);
      expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
    }
  });

  it.each([1, 2, 3])('liste des achats, jeu n° %i', (graine) => {
    const d = copieJson(jeu(graine));
    for (const [Y, Q] of PERIODES) {
      v1.definir({ ...d, Y, Q });
      v1.executer('renderBuy()');
      const L = listeAchats(d, Y, Q);
      expect(
        L.map(({ a, t, type }) => [
          frDate(a.date),
          type,
          (a.fournisseur ?? '') + (a.libelle || ''),
          eur(t.ht),
          t.droits ? eur(t.droits) : '—',
          eur(t.tva),
          t.auto ? eur(t.auto) : '—',
          a.justif ? a.justif.name || 'Voir' : 'Manquant',
          'Modifier',
        ]),
      ).toEqual(casesV1(v1, '#buyList'));
      if (!L.length) {
        expect(v1.lire(`document.querySelector('#buyList .empty strong').textContent`)).toBe(
          AUCUN_ACHAT.titre,
        );
      }
    }
  });

  it.each([1, 2, 3, 4])('formulaire d’un achat, jeu n° %i', async (graine) => {
    const d = copieJson(jeu(graine));
    const h = hasard(graine + 60);
    v1.definir(d);
    expect(nouvelAchat(AUJOURDHUI)).toEqual({ type: 'import', date: AUJOURDHUI });
    const types = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const a: Achat | null = h.chance(0.6) ? h.choix(d.achats) : null;
      const type = h.choix(['import', 'france', 'frais', null]);
      const typeFinal = type ?? a?.type ?? 'import';
      const ajouts: Required<Pick<ProduitAchete, 'pid' | 'qte' | 'montant'>>[] = Array.from(
        { length: h.entier(0, 3) },
        () => ({
          pid: h.choix(['', ...d.produits.map((p) => p.id)]),
          qte: h.choix(['', '0', '12', '2,5']),
          montant: h.choix(['', '150,255', '0']),
        }),
      );
      const s = {
        type,
        date: h.date(2025, 2027),
        fournisseur: h.choix([' Fournisseur Inventé ', 'Transitaire Fictif']),
        libelle: h.choix(['', ' 500 pièces ']),
        ht: h.choix(['1 234,565', '100', '', '0,005']),
        tva: h.choix(['', '20', '246,91']),
        droits: h.choix(['', '45,10']),
        base: h.choix(['', '1500', '1 279,675']),
        tvaImport: h.choix([null, '300', '']),
        ajouts,
        retirer: h.chance(0.2) ? 0 : null,
      };
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify({ id: a?.id ?? null, s });
      v1.executer('{ const { id, s } = JSON.parse(__s); __achat(id, s); }');
      await laisserFinir();
      const vu = JSON.parse(v1.lire<string>('__vu')) as {
        tva?: string;
        ttc?: string;
        tvaImport?: string;
      };

      // produits : ceux de l'achat, puis les ajouts, moins la ligne retirée
      let produits: ProduitAchete[] = (a?.produits || []).map((l) => ({ ...l }));
      if (typeFinal !== 'frais') {
        produits.push(...ajouts);
        if (s.retirer != null) produits = produits.filter((_, j) => j !== s.retirer);
      }
      const imp = typeFinal === 'import';
      if (imp) expect(vu.tvaImport).toBe(tvaProposee(s.base));
      else {
        expect(vu.tva).toBe(tvaProposee(s.ht));
        expect(vu.ttc).toBe(ttcAchat(s.ht, s.tva));
      }
      const saisie: SaisieAchat = {
        type: typeFinal,
        date: s.date,
        fournisseur: s.fournisseur,
        libelle: s.libelle,
        ht: s.ht,
        tva: s.tva,
        droits: s.droits,
        base: s.base,
        tvaImport: s.tvaImport ?? tvaProposee(s.base),
        produits,
      };
      const R = enregistrerAchat(d, a, saisie);
      expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
      types.add(typeFinal);
    }
    expect(types.size).toBeGreaterThanOrEqual(3);
  });
});
