/**
 * Stock : quantités, coût unitaire moyen pondéré, valeur et marge par produit
 * (`stockAt` de la v1).
 */
import { ajouter, remplacer, type ResultatSaisie } from './modifications';
import { num, r2, type Nombre } from './nombres';
import { buyT } from './totaux';
import type { Achat, Dossier, Produit } from './types';

/** Situation d'un produit à une date. */
export interface LigneStock {
  p: Produit;
  /** Stock initial : quantité et coût total. */
  qi: number;
  ci: number;
  /** Entrées (achats) : quantité et coût total. */
  qin: number;
  cin: number;
  /** Sorties (ventes) : quantité et chiffre d'affaires HT. */
  qout: number;
  ca: number;
  /** Coût unitaire moyen pondéré. */
  cump: number;
  /** Quantité en stock. */
  stock: number;
  /** Valeur du stock. */
  val: number;
  /** Marge sur les produits vendus. */
  marge: number;
  /** Vendus sans être sortis du stock, parce que leur achat n'y est pas (v2) : absent s'il n'y en a pas. */
  deja?: { qte: number; ca: number };
}

/** Une entrée en stock : ce qu'un achat apporte à un produit. */
export interface EntreeStock {
  pid: string;
  qte: number;
  /** Coût total, douane comprise. */
  cout: number;
}

const jusquA = (date: string | undefined, limite: string): boolean =>
  typeof date === 'string' && date <= limite;

/**
 * Ce qu'un achat fait entrer en stock. Son coût (hors taxe, plus les droits de
 * douane pour un import) est réparti entre ses produits selon leur montant
 * s'ils en ont tous un, sinon selon leur quantité. Les articles notés « hors
 * stock » (v2) sont d'abord retirés du coût.
 */
export function entreesAchat(a: Achat, existe: (pid: string) => boolean): EntreeStock[] {
  const L = (a.produits || []).filter((l) => existe(String(l.pid)) && num(l.qte) > 0);
  if (!L.length) return [];
  const t = buyT(a);
  const hors = (a.produits || []).reduce((s, l) => s + (l.horsStock ? num(l.montant) : 0), 0);
  const tot = (a.type === 'import' ? t.ht + t.droits : t.ht) - hors;
  const allM = L.every((l) => num(l.montant) > 0);
  const base = L.reduce((s, l) => s + (allM ? num(l.montant) : num(l.qte)), 0) || 1;
  return L.map((l) => ({
    pid: String(l.pid),
    qte: num(l.qte),
    cout: (tot * (allM ? num(l.montant) : num(l.qte))) / base,
  }));
}

/** Le stock de chaque produit jusqu'à la date `upTo` incluse. */
export function stockAt(d: Dossier, upTo: string): Record<string, LigneStock> {
  // une situation n'a ni achat ni facture : ses produits sont ceux du dossier d'origine
  if (d.bis) return stockAt(d.bis.origine, upTo);
  const M: Record<string, LigneStock> = {};
  d.produits.forEach((p) => {
    M[p.id] = {
      p,
      qi: num(p.stockInit),
      ci: num(p.stockInit) * num(p.coutInit),
      qin: 0,
      cin: 0,
      qout: 0,
      ca: 0,
      cump: 0,
      stock: 0,
      val: 0,
      marge: 0,
    };
  });
  d.achats
    .filter((a) => jusquA(a.date, upTo) && (a.produits || []).length)
    .forEach((a) =>
      entreesAchat(a, (pid) => !!M[pid]).forEach((e) => {
        const m = M[e.pid];
        if (!m) return;
        m.qin += e.qte;
        m.cin += e.cout;
      }),
    );
  d.factures
    .filter((f) => jusquA(f.date, upTo))
    .forEach((f) =>
      (f.lignes || []).forEach((l) => {
        const m = M[String(l.pid)];
        if (!m) return;
        if (l.dejaVendu) {
          m.deja ??= { qte: 0, ca: 0 };
          m.deja.qte += num(l.qte);
          m.deja.ca += num(l.qte) * num(l.pu);
        } else {
          m.qout += num(l.qte);
          m.ca += num(l.qte) * num(l.pu);
        }
      }),
    );
  Object.values(M).forEach((m) => {
    const q = m.qi + m.qin;
    m.cump = q ? (m.ci + m.cin) / q : num(m.p.coutInit);
    m.stock = r2(q - m.qout);
    m.val = r2(Math.max(0, m.stock) * m.cump);
    m.marge = r2(m.ca + (m.deja?.ca ?? 0) - (m.qout + (m.deja?.qte ?? 0)) * m.cump);
  });
  return M;
}

/** Valeur totale du stock à une date. */
export const stockValue = (d: Dossier, date: string): number =>
  d.bis?.stocks[date] ?? r2(Object.values(stockAt(d, date)).reduce((s, m) => s + m.val, 0));

// ───────────── Écran Stock ─────────────

export interface LigneEcranStock {
  m: LigneStock;
  /** Vrai si le stock est descendu au seuil d'alerte du produit. */
  low: boolean;
  /** Marge en % du chiffre d'affaires du produit (`null` s'il n'a pas été vendu). */
  pc: number | null;
  /** Quantité vendue en tout, avec ce qui n'est pas sorti du stock (v2). */
  vendus: number;
  /** Vendu sans coût d'achat connu : sa marge serait fausse, l'écran demande le coût (v2). */
  sansCout: boolean;
}

export interface EcranStock {
  /** Produits triés par référence, ou par nom s'ils n'en ont pas. */
  lignes: LigneEcranStock[];
  /** Valeur du stock. */
  valeur: number;
  /** Marge sur les produits vendus, depuis le début. */
  marge: number;
  /** La même, sans les produits dont le coût d'achat n'est pas connu (v2). */
  margeSure: number;
  /** Nombre de produits vendus dont le coût d'achat manque (v2). */
  sansCout: number;
  /** Nombre de produits à recommander. */
  aRecommander: number;
}

/** Les chiffres de l'écran Stock, à aujourd'hui. */
export function ecranStock(d: Dossier): EcranStock {
  const L = Object.values(stockAt(d, '9999-12-31')).sort((a, b) =>
    String(a.p.ref || a.p.nom).localeCompare(String(b.p.ref || b.p.nom), 'fr'),
  );
  const lignes = L.map((m) => {
    const ca = m.ca + (m.deja?.ca ?? 0);
    const vendus = m.qout + (m.deja?.qte ?? 0);
    return {
      m,
      low: num(m.p.seuil) > 0 && m.stock <= num(m.p.seuil),
      pc: ca ? Math.round((m.marge / ca) * 100) : null,
      vendus,
      sansCout: vendus > 0 && !m.cump,
    };
  });
  return {
    lignes,
    margeSure: lignes.reduce((s, l) => s + (l.sansCout ? 0 : l.m.marge), 0),
    sansCout: lignes.filter((l) => l.sansCout).length,
    valeur: L.reduce((s, m) => s + m.val, 0),
    marge: L.reduce((s, m) => s + m.marge, 0),
    aRecommander: lignes.filter((l) => l.low).length,
  };
}

export const AUCUN_PRODUIT = {
  titre: 'Aucun produit',
  texte:
    'Crée tes produits (par exemple chaque modèle de sprinkler) pour suivre ton stock, ton prix de revient avec la douane et ta marge.',
} as const;

/** Ce que l'utilisateur a saisi dans la fiche d'un produit. */
export interface SaisieProduit {
  nom: string;
  ref: string;
  prixVente: Nombre;
  seuil: Nombre;
  stockInit: Nombre;
  coutInit: Nombre;
}

export function enregistrerProduit(
  p: Produit | null | undefined,
  s: SaisieProduit,
): ResultatSaisie {
  const body = {
    nom: s.nom.trim(),
    ref: s.ref.trim(),
    prixVente: num(s.prixVente),
    seuil: num(s.seuil),
    stockInit: num(s.stockInit),
    coutInit: num(s.coutInit),
  };
  return p
    ? {
        ok: true,
        modifications: [remplacer('produits', p.id, body)],
        message: 'Produit enregistré',
      }
    : { ok: true, modifications: [ajouter('produits', body)], message: 'Produit créé' };
}
