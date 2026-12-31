/**
 * TVA : collectée, déductible, import autoliquidé, déclaration CA3.
 *
 * Repris de la v1 (`01-base`, `02-plan-comptable`). Le taux de 20 % appliqué à
 * un encaissement classé « Vente de marchandises » est celui de la v1.
 */
import { MOIS, inM, perLab } from './dates';
import { estAvoir, facturesAnnulees } from './nature-piece';
import { num, r2 } from './nombres';
import { modifier, regler, type ResultatSaisie } from './modifications';
import { CATS, canonAcc, compteDe, learned, suggest } from './plan-comptable';
import { facturesLiberees } from './reglements-ventes';
import { eur } from './texte';
import { buyT, invT } from './totaux';
import { type Recuperation, recuperation, tvaRecuperee } from './tva-proposee';
import {
  type CompteProposePar,
  type LigneVentilee,
  formeVentilation,
  lignesVentilees,
  messagesVentilation,
  resteVentilation,
} from './ventilation';
import type {
  ConfigSociete,
  Dossier,
  LigneBanque,
  LigneVentilation,
  MarqueBis,
  Piece,
} from './types';

/** Taux de TVA (en %) d'un encaissement classé en vente sans facture. */
export const VAT_SALE = 20;

/** Comptes d'une dépense dont la TVA se déduit : 60, 61, 62 et immobilisations (règle de la v1). */
const TVA_DEDUCTIBLE = /^(60|61|62|2[0-3])/;

/**
 * Les lignes de ventilation d'une opération bancaire, ou `null` si elle n'en a
 * pas ou si leur total n'est plus le montant de l'opération.
 */
function lignesBanque(b: LigneBanque): LigneVentilee[] | null {
  if (!b.lien || b.lien.type !== 'other') return null;
  const L = lignesVentilees(b.ventilation);
  const total = r2(L.reduce((s, l) => s + l.ht + l.tva, 0));
  return L.length && total === r2(Math.abs(num(b.montant))) ? L : null;
}

/**
 * La ventilation d'une opération bancaire telle qu'elle est comptée. La TVA
 * d'une dépense ne se déduit qu'avec sa facture : sans elle, la ligne est
 * comptée toutes taxes comprises, comme en v1.
 */
export function ventilationBanque(d: Dossier, b: LigneBanque): LigneVentilee[] | null {
  const L = lignesBanque(b);
  if (!L || num(b.montant) >= 0 || factureBanque(d, b)) return L;
  return L.map((l) => ({ ...l, ht: r2(l.ht + l.tva), tva: 0 }));
}

/** Vrai si la TVA de cette dépense peut se déduire ici : elle a sa facture, qui n'est pas déjà un achat. */
export function factureBanque(d: Dossier, b: LigneBanque): boolean {
  const p = pieceOf(d, b);
  return p ? !p.achatId : !!b.justif;
}

/** Vrai si une ligne de ce compte peut porter de la TVA. */
export const tvaPossible = (b: LigneBanque, compte: string): boolean =>
  num(b.montant) < 0 ? TVA_DEDUCTIBLE.test(compte) : /^70/.test(compte);

/** Ce qui empêche d'enregistrer la ventilation d'une opération bancaire (vide : rien). */
export function refusVentilationBanque(b: LigneBanque, V: unknown): string {
  const forme = formeVentilation('banque', V);
  if (forme) return forme;
  const L = lignesVentilees(V as LigneVentilation[]);
  const depense = num(b.montant) < 0;
  for (const l of L) {
    if (!l.tva) continue;
    if (!tvaPossible(b, l.compte)) return messagesVentilationBanque.compteSansTva(l.compte);
    if (depense) {
      if (l.tva < 0 || l.tva > l.ht * 0.2 + 0.05) return messagesVentilationBanque.tropDeTva;
    } else if (Math.abs(l.tva - r2((l.ht * VAT_SALE) / 100)) > 0.011) {
      return messagesVentilationBanque.tvaVente;
    }
  }
  const total = L.reduce((s, l) => s + l.ht + l.tva, 0);
  return resteVentilation(Math.abs(num(b.montant)) - total);
}

export const messagesVentilationBanque = {
  ...messagesVentilation,
  compteSansTva: (compte: string): string => `Pas de TVA sur le compte ${compte} : mets 0`,
  tropDeTva: 'La TVA ne peut pas dépasser 20 % du hors taxe de sa ligne',
  tvaVente: `Une vente encaissée porte ${VAT_SALE} % de TVA, ou rien. Pour un autre taux, fais une facture dans Ventes.`,
  sansFacture: 'Sans facture, la TVA n’est pas déduite : joins la facture pour qu’elle compte.',
} as const;

/** Vente déduite d'un encaissement classé « Vente de marchandises » : HT et TVA. */
export function bankSale(b: LigneBanque): { ht: number; tva: number } | null {
  const m = num(b.montant);
  if (!(m > 0) || !b.lien || b.lien.type !== 'other') return null;
  const V = lignesBanque(b);
  if (V) {
    // opération ventilée : la vente, ce sont les lignes qui portent de la TVA
    const L = V.filter((l) => l.tva);
    return L.length
      ? { ht: r2(L.reduce((s, l) => s + l.ht, 0)), tva: r2(L.reduce((s, l) => s + l.tva, 0)) }
      : null;
  }
  if (b.lien.id !== 'ventes') return null;
  const ht = r2(m / (1 + VAT_SALE / 100));
  return { ht, tva: r2(m - ht) };
}

/** Le justificatif relié à une ligne bancaire. */
export function pieceOf(d: Dossier, b: LigneBanque): Piece | null | undefined {
  return (
    d.pieces.find((p) => p.bankId === b.id && p.sens !== 'vente') ||
    (b.justif && b.justif.pieceId ? d.pieces.find((p) => p.id === b.justif?.pieceId) : null)
  );
}

/**
 * TVA lue sur le justificatif d'un paiement. Elle n'est retenue que si elle
 * tient dans le montant payé (au plus 20 % du hors taxe, à 5 centimes près).
 */
export function pieceTva(d: Dossier, b: LigneBanque, piece?: Piece | null): number {
  const p = piece || pieceOf(d, b);
  const t = p && !p.achatId ? num(p.tva) : 0;
  return t > 0 && t <= (-num(b.montant) * 0.2) / 1.2 + 0.05 ? r2(t) : 0;
}

/** Le libellé bancaire ne dit pas toujours qui est payé : la facture, si. */
const nomDe = (b: LigneBanque, p: Piece | null | undefined): string =>
  [b.libelle, p?.fournisseur].filter(Boolean).join(' ');

/** Ce qu'on récupère de la TVA écrite sur la facture d'un paiement. */
export interface RecuperationBanque extends Recuperation {
  /** La TVA écrite sur la facture. */
  lue: number;
  /** Ce que la règle permet d'en déduire. */
  permise: number;
}

/**
 * La TVA de la facture d'un paiement classé dans un compte, et ce qui s'en
 * récupère : seulement pour les comptes 60, 61, 62 et les immobilisations (20
 * à 23). Un billet de train, une nuit d'hôtel ou un plein ne se récupèrent pas
 * en entier (v2 ; la v1 déduisait tout).
 */
export function recuperationBanque(d: Dossier, b: LigneBanque): RecuperationBanque {
  const rien: RecuperationBanque = { lue: 0, permise: 0, recup: 'oui', note: '' };
  if (!(num(b.montant) < 0) || !b.lien || b.lien.type !== 'other') return rien;
  const cat = CATS[b.lien.id];
  if (!cat || !TVA_DEDUCTIBLE.test(cat[1])) return rien;
  const piece = pieceOf(d, b);
  const lue = num(b.tva) > 0 && b.justif ? r2(num(b.tva)) : pieceTva(d, b, piece);
  if (!lue) return rien;
  const R = recuperation(nomDe(b, piece), b.lien.id, utilitaires(d.cfg));
  return { ...R, lue, permise: tvaRecuperee(lue, R.recup) };
}

/**
 * TVA déductible d'un paiement classé depuis la banque, avec une facture. La
 * TVA tapée dans « Ventiler » est celle que le comptable a choisie : elle passe
 * avant la règle.
 */
export function bankTva(d: Dossier, b: LigneBanque): number {
  if (!(num(b.montant) < 0) || !b.lien || b.lien.type !== 'other') return 0;
  const V = ventilationBanque(d, b);
  return V ? r2(V.reduce((s, l) => s + l.tva, 0)) : recuperationBanque(d, b).permise;
}

/** Vrai si les véhicules de la société sont des utilitaires : la TVA du carburant se récupère en entier. */
export const utilitaires = (cfg: ConfigSociete): boolean => num(cfg.tvaCarburant) === 100;

/** Règle la part de TVA récupérée sur le carburant : 80 % pour des voitures, 100 % pour des utilitaires. */
export function reglerTvaCarburant(cfg: ConfigSociete, part: 80 | 100): ResultatSaisie {
  const { tvaCarburant: _t, ...reste } = cfg;
  return {
    ok: true,
    modifications: [regler('societe', part === 100 ? { ...reste, tvaCarburant: 100 } : reste)],
    message: `Carburant : ${part} % de la TVA récupérée`,
  };
}

/** La part récupérable d'une TVA pas encore déduite : le nom dit la catégorie si elle n'est pas choisie. */
function aRecuperer(d: Dossier, tva: number, nom: string, categorie?: string): number {
  const cle =
    categorie && CATS[categorie]
      ? categorie
      : suggest({ id: '', libelle: nom, montant: -1, lien: null }, [], {}, d.cfg.regles)?.v.slice(
          6,
        );
  return tvaRecuperee(tva, recuperation(nom, cle ?? '', utilitaires(d.cfg)).recup);
}

/** TVA lue sur des factures mais pas encore déduite. */
export interface TvaAttente {
  /** TVA de paiements qui ont leur facture mais pas de catégorie, et leur nombre. */
  nc: number;
  c: number;
  /** TVA de justificatifs pas encore reliés à un paiement, et leur nombre. */
  nl: number;
  a: number;
}

export function tvaAttente(d: Dossier, y: number, q: number): TvaAttente {
  const inQq = (x: string | undefined): boolean =>
    !!x && +x.slice(0, 4) === y && (!q || Math.ceil(+x.slice(5, 7) / 3) === q);
  let nc = 0;
  let nl = 0;
  let a = 0;
  let c = 0;
  d.banque.forEach((b) => {
    if (
      !inQq(b.date) ||
      !(num(b.montant) < 0) ||
      bankTva(d, b) ||
      (b.lien && b.lien.type === 'buy')
    ) {
      return;
    }
    const piece = pieceOf(d, b);
    const t = aRecuperer(d, pieceTva(d, b, piece), nomDe(b, piece), piece?.categorie);
    const cat = b.lien ? CATS[b.lien.id] : undefined;
    if (
      t &&
      (!b.lien ||
        (b.lien.type === 'other' && (b.lien.id === 'autre' || !cat || !/^6/.test(cat[1]))))
    ) {
      nc += t;
      c++;
    }
  });
  const annulees = facturesAnnulees(d);
  d.pieces.forEach((p) => {
    if (p.bankId || p.sens === 'vente' || p.achatId || !(num(p.tva) > 0) || !inQq(p.date)) return;
    // la TVA d'un avoir, ou de la facture qu'il annule, n'est pas à déduire (v2)
    if (estAvoir(p) || annulees.has(p.id)) return;
    if (d.achats.some((x) => x.pieceId === p.id)) return;
    const t = aRecuperer(d, num(p.tva), p.fournisseur ?? '', p.categorie);
    if (!t) return;
    nl += t;
    a++;
  });
  return { nc: r2(nc), c, nl: r2(nl), a };
}

/** La TVA en attente, expliquée en une phrase (vide s'il n'y en a pas). */
export function tvaAttenteTxt(d: Dossier, y: number, q: number): string {
  const w = tvaAttente(d, y, q);
  const L: string[] = [];
  if (w.c) {
    L.push(
      eur(w.nc) +
        ' de TVA sur ' +
        w.c +
        ' paiement' +
        (w.c > 1 ? 's qui ont leur' : ' qui a sa') +
        " facture mais pas de catégorie : classe-les dans l'onglet Banque (fournitures, carburant…) pour la déduire",
    );
  }
  if (w.a) {
    L.push(
      eur(w.nl) +
        ' de TVA sur ' +
        w.a +
        ' justificatif' +
        (w.a > 1 ? 's' : '') +
        ' pas encore relié' +
        (w.a > 1 ? 's' : '') +
        ' à un paiement : relie-' +
        (w.a > 1 ? 'les' : 'le') +
        " dans l'onglet Justificatifs",
    );
  }
  return L.join('. ');
}

/** TVA d'une période. */
export interface Tva {
  ventesHT: number;
  /** TVA collectée. */
  coll: number;
  /** TVA déductible. */
  ded: number;
  /** Base des importations. */
  base: number;
  /** TVA à l'import autoliquidée : due et déduite. */
  auto: number;
  /** TVA à payer (négatif : crédit de TVA). */
  net: number;
}

/** Dans une situation, un compte de vente ou d'avance reçue porte de la TVA collectée ; les autres, de la TVA déduite. */
export const compteVente = (compte: string): boolean => /^(7|419)/.test(compte);

/** La TVA d'une ligne de Banque bis. Un remboursement compte en moins. */
export function tvaBis(
  bis: MarqueBis,
  b: LigneBanque,
): Pick<Tva, 'ded' | 'coll' | 'ventesHT' | 'base' | 'auto'> & { immo: number } {
  const o = { ded: 0, immo: 0, coll: 0, ventesHT: 0, base: 0, auto: 0 };
  const depense = num(b.montant) < 0;
  for (const v of bis.lignes[b.id]?.V ?? []) {
    const vente = compteVente(v.compte);
    const s = vente === depense ? -1 : 1;
    if (v.auto) {
      o.auto = r2(o.auto + s * v.auto);
      o.base = r2(o.base + s * v.ht);
    } else if (vente && v.tva) {
      o.coll = r2(o.coll + s * v.tva);
      o.ventesHT = r2(o.ventesHT + s * v.ht);
    } else {
      o.ded = r2(o.ded + s * v.tva);
      if (/^2/.test(v.compte)) o.immo = r2(o.immo + s * v.tva);
    }
  }
  return o;
}

const CLES_TVA = ['ventesHT', 'coll', 'ded', 'base', 'auto'] as const;

/** TVA d'un mois (1 à 12). */
export function tvaMonth(d: Dossier, y: number, m: number): Tva {
  const o: Tva = { ventesHT: 0, coll: 0, ded: 0, base: 0, auto: 0, net: 0 };
  d.factures.forEach((f) => {
    if (inM(f.date, y, m)) {
      const t = invT(f);
      o.ventesHT += t.ht;
      o.coll += t.tva;
    }
  });
  d.achats.forEach((a) => {
    if (inM(a.date, y, m)) {
      const t = buyT(a);
      o.ded += t.tva;
      o.base += t.base;
      o.auto += t.auto;
    }
  });
  d.banque.forEach((b) => {
    if (inM(b.date, y, m)) {
      if (d.bis) {
        const t = tvaBis(d.bis, b);
        o.ded += t.ded;
        o.coll += t.coll;
        o.ventesHT += t.ventesHT;
        o.base += t.base;
        o.auto += t.auto;
        return;
      }
      o.ded += bankTva(d, b);
      const v = bankSale(b);
      if (v) {
        o.ventesHT += v.ht;
        o.coll += v.tva;
      }
    }
  });
  for (const k of CLES_TVA) o[k] = r2(o[k]);
  o.net = r2(o.coll + o.auto - o.ded - o.auto);
  return o;
}

/** TVA d'un trimestre (1 à 4) ou de l'année entière (0) : somme des mois. */
export function tvaQ(d: Dossier, y: number, q: number): Tva {
  const o: Tva = { ventesHT: 0, coll: 0, ded: 0, base: 0, auto: 0, net: 0 };
  for (let m = q ? q * 3 - 2 : 1; m <= (q ? q * 3 : 12); m++) {
    const t = tvaMonth(d, y, m);
    for (const k of [...CLES_TVA, 'net'] as const) o[k] = r2(o[k] + t[k]);
  }
  return o;
}

/** Une ligne de la déclaration CA3 : numéro de ligne, libellé, montant. */
export type LigneCa3 = [ligne: string, libelle: string, montant: number];

/**
 * Lignes de la déclaration CA3 (formulaire n° 3310-CA3), avec les numéros de
 * ligne de la v1.
 */
export function ca3(t: Tva): LigneCa3[] {
  return [
    ['A1', 'Ventes, prestations de services (base HT)', t.ventesHT],
    ['A4', 'Importations (base, préremplie par la douane)', t.base],
    ['08', 'Taux normal 20 % : base', r2(t.ventesHT + t.base)],
    ['08', 'Taux normal 20 % : taxe due', r2(t.coll + t.auto)],
    ['20', 'Autres biens et services : TVA déductible', r2(t.ded + t.auto)],
    ['24', 'Dont TVA déductible sur importations', t.auto],
    [t.net >= 0 ? '28' : '25', t.net >= 0 ? 'TVA nette due' : 'Crédit de TVA', Math.abs(t.net)],
  ];
}

/** Tableau de TVA de l'année : une ligne par mois et un total par trimestre. */
export function tvaRows(d: Dossier, y: number): (string | number)[][] {
  const rows: (string | number)[][] = [
    [
      'Mois',
      'Ventes HT',
      'TVA collectée',
      'Base import',
      'TVA import due',
      'TVA déductible',
      'TVA import déduite',
      'À payer',
    ],
  ];
  const ligne = (l: string, t: Tva): (string | number)[] => [
    l,
    t.ventesHT,
    t.coll,
    t.base,
    t.auto,
    t.ded,
    t.auto,
    t.net,
  ];
  for (let q = 1; q <= 4; q++) {
    for (let m = q * 3 - 2; m <= q * 3; m++) rows.push(ligne(MOIS[m - 1] ?? '', tvaMonth(d, y, m)));
    rows.push(ligne('Trimestre ' + q, tvaQ(d, y, q)));
  }
  return rows;
}

/** L'écran TVA : tableau de l'année, TVA en attente et déclaration CA3 de la période. */
export interface EcranTva {
  /** Une ligne par mois et un total par trimestre (`trimestre` : ligne de total). */
  lignes: { libelle: string; trimestre: boolean; t: Tva }[];
  /** Phrase sur la TVA pas encore déduite (vide s'il n'y en a pas). */
  attente: string;
  /** Titre de la déclaration. */
  titreCa3: string;
  ca3: LigneCa3[];
}

export function ecranTva(d: Dossier, y: number, q: number): EcranTva {
  const lignes: EcranTva['lignes'] = [];
  for (let k = 1; k <= 4; k++) {
    for (let m = k * 3 - 2; m <= k * 3; m++) {
      lignes.push({ libelle: MOIS[m - 1] ?? '', trimestre: false, t: tvaMonth(d, y, m) });
    }
    lignes.push({ libelle: 'Trimestre ' + k, trimestre: true, t: tvaQ(d, y, k) });
  }
  const w = tvaAttenteTxt(d, y, q);
  return {
    lignes,
    attente: w ? 'TVA pas encore déduite ce trimestre : ' + w + '.' : '',
    titreCa3: q
      ? 'Ta déclaration CA3 · ' + perLab(y, q)
      : "Totaux de l'année " + y + ' (somme de tes 4 déclarations CA3)',
    ca3: ca3(tvaQ(d, y, q)),
  };
}

// ───────────── Ventiler une opération bancaire ─────────────

/** « Ventiler automatiquement » une opération : la catégorie de sa facture, sinon la proposition habituelle. */
export function proposerCompteBanque(d: Dossier, b: LigneBanque): CompteProposePar {
  const p = pieceOf(d, b);
  const lu = p?.categorie ? compteDe(p.categorie) : undefined;
  if (lu && num(b.montant) < 0) return { compte: lu, raison: 'catégorie de la facture' };
  const s = suggest({ ...b, lien: null }, [], learned(d), d.cfg.regles);
  const compte = s?.v.startsWith('other|') ? compteDe(s.v.slice(6)) : undefined;
  if (s && compte) return { compte, raison: s.why };
  return num(b.montant) > 0
    ? { compte: '707', raison: 'compte habituel' }
    : { compte: '', raison: 'aucune proposition : choisis le compte' };
}

/** Les lignes à montrer pour une opération : les siennes, sinon celle de son classement, sinon la proposition. */
export function lignesBanqueAVentiler(d: Dossier, b: LigneBanque): LigneVentilee[] {
  const V = lignesVentilees(b.ventilation);
  if (V.length) return V;
  const compte = b.lien?.type === 'other' ? compteDe(b.lien.id) : proposerCompteBanque(d, b).compte;
  return lignesParDefautBanque(d, b, compte ?? '');
}

/** La catégorie d'un compte ; celle déjà choisie si elle a ce compte (« Voyages » et « Péages » ont le même). */
const cleDuCompte = (b: LigneBanque, compte: string): string =>
  b.lien?.type === 'other' && compteDe(b.lien.id) === compte ? b.lien.id : canonAcc(compte);

/** Les lignes d'une opération classée dans un seul compte : son montant et la TVA qui se récupère. */
export function lignesParDefautBanque(d: Dossier, b: LigneBanque, compte: string): LigneVentilee[] {
  const seule: LigneBanque = {
    ...b,
    lien: { type: 'other', id: cleDuCompte(b, compte) },
    ventilation: null,
  };
  const total = r2(Math.abs(num(b.montant)));
  const tva = num(b.montant) < 0 ? bankTva(d, seule) : (bankSale(seule)?.tva ?? 0);
  return [{ compte, libelle: '', ht: r2(total - tva), tva }];
}

/**
 * Enregistre la ventilation d'une opération bancaire. Sur un seul compte, avec
 * la TVA habituelle, c'est un classement ordinaire. L'opération quitte la
 * facture ou l'achat auquel elle était reliée.
 */
export function ventilerBanque(
  d: Dossier,
  b: LigneBanque,
  L: readonly LigneVentilee[],
): ResultatSaisie {
  const ventilation: LigneVentilation[] = L.map((l) => ({
    compte: l.compte,
    ...(l.libelle.trim() ? { libelle: l.libelle.trim() } : {}),
    ht: l.ht,
    tva: l.tva,
  }));
  const refus = refusVentilationBanque(b, ventilation);
  if (refus) return { ok: false, message: refus };
  const premiere = L[0] as LigneVentilee;
  const lien = { type: 'other', id: cleDuCompte(b, premiere.compte) };
  const [defaut] = lignesParDefautBanque(d, b, premiere.compte);
  const ordinaire = L.length === 1 && !premiere.libelle.trim() && defaut?.tva === premiere.tva;
  const modifications = [
    modifier('banque', b.id, { lien, ventilation: ordinaire ? null : ventilation }),
  ];
  modifications.push(...facturesLiberees(d, b));
  const sansTva = num(b.montant) < 0 && L.some((l) => l.tva) && !factureBanque(d, b);
  return {
    ok: true,
    modifications,
    message: messagesVentilation.enregistree,
    ...(sansTva ? { alerte: messagesVentilationBanque.sansFacture } : {}),
  };
}

/**
 * Déduit ce montant de TVA sur une opération classée dans un seul compte : tout ce qui est écrit sur
 * la facture, ou ce que la règle permet. Le reste va dans la charge.
 */
export function deduireTva(d: Dossier, b: LigneBanque, tva: number): ResultatSaisie {
  const [ligne] = lignesBanqueAVentiler(d, b);
  if (!ligne) return { ok: false, message: messagesVentilationBanque.sansFacture };
  const total = r2(Math.abs(num(b.montant)));
  return ventilerBanque(d, b, [{ ...ligne, ht: r2(total - tva), tva }]);
}
