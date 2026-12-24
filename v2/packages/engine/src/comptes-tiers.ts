/**
 * Comptes clients (411) et fournisseurs (401), un par un : ce qui était dû au
 * début, ce qui a été facturé, ce qui a été payé et ce qui reste dû.
 *
 * Tout vient des mêmes écritures que le bilan : la somme des comptes est
 * toujours égale à ses lignes « clients » et « fournisseurs ». Le logiciel de la
 * v1 n'avait pas ces comptes : il ne tenait que le total.
 */
import { ecrituresParDocument, type Ecriture } from './ecritures';
import { num, r2 } from './nombres';
import { cmp, normTxt } from './texte';
import { buyT } from './totaux';
import type { Achat, Dossier, Ouverture } from './types';

export type SensTiers = 'clients' | 'fournisseurs';

/** Ce qui range un compte à part : son nom n'est pas celui d'un client ou d'un fournisseur. */
export type GenreTiers = 'tiers' | 'sans-nom' | 'depart' | 'autre';

export interface MouvementTiers {
  date: string;
  libelle: string;
  /** Ce qui augmente ce qui est dû (facture), ou le baisse (avoir, perte). */
  facture: number;
  /** Ce qui a été payé, ou remboursé (négatif). */
  paye: number;
  /** Reste dû après cette ligne. */
  solde: number;
  /** Le document d'origine, s'il y en a un. */
  collection: 'factures' | 'achats' | 'banque' | null;
  id: string;
}

export interface CompteTiers {
  cle: string;
  nom: string;
  genre: GenreTiers;
  /** Dû au début de la période (négatif : une avance). */
  depart: number;
  facture: number;
  paye: number;
  /** Dû à la fin de la période (négatif : une avance ou un trop-payé). */
  reste: number;
  mouvements: MouvementTiers[];
}

/** Ce qui reconnaît un même tiers : son nom sans accents, sans majuscules et sans ponctuation. */
export const cleTiers = (nom: unknown): string =>
  normTxt(nom)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const COMPTE: Readonly<Record<SensTiers, { racine: RegExp; numero: '411' | '401' }>> = {
  clients: { racine: /^41/, numero: '411' },
  fournisseurs: { racine: /^40/, numero: '401' },
};

export const numeroTiers = (sens: SensTiers): '411' | '401' => COMPTE[sens].numero;

/** Les comptes qui ne sont pas au nom de quelqu'un, d'après leur numéro. */
const AUTRES: readonly (readonly [RegExp, string])[] = [
  [/^404/, "Fournisseurs d'immobilisations"],
  [/^408/, 'Factures à recevoir (écritures de fin d’année)'],
  [/^409/, 'Avances versées aux fournisseurs'],
  [/^418/, 'Factures à établir (écritures de fin d’année)'],
  [/^419/, 'Avances reçues des clients'],
];

export const NOMS_TIERS = {
  sansNom: 'Paiements sans nom',
  depart: 'Soldes de départ sans détail',
  clientInconnu: 'Client sans nom',
  fournisseurInconnu: 'Fournisseur sans nom',
  douane: 'Douane',
} as const;

/** Un paiement d'import va au fournisseur, à la douane, ou aux deux s'il couvre le tout. */
function partDouane(a: Achat | undefined, montant: number): number {
  if (a?.type !== 'import') return 0;
  const { ht, droits, tva } = buyT(a);
  if (droits <= 0) return 0;
  const proche = (x: number): boolean => Math.abs(montant - x) < 0.011;
  if (proche(droits) && !proche(ht)) return montant;
  return proche(r2(ht + droits + tva)) || proche(r2(ht + droits)) ? droits : 0;
}

/** Le détail de départ de ce compte, et ce que le bilan de départ compte en plus sans dire à qui. */
export function soldesDeDepart(
  O: Ouverture,
  sens: SensTiers,
): { connus: { nom: string; montant: number }[]; reste: number; total: number } {
  const connus = (O.tiers ?? [])
    .filter((t) => t.compte === COMPTE[sens].numero && num(t.montant))
    .map((t) => ({ nom: (t.nom || t.code || '').trim(), montant: r2(num(t.montant)) }));
  const total = r2(num(sens === 'clients' ? O.clients : O.fournisseurs));
  const somme = connus.reduce((s, t) => s + t.montant, 0);
  return { connus, reste: r2(total - somme), total };
}

/**
 * Les comptes d'une période, du plus gros reste dû au plus petit.
 *
 * @param y0 premier exercice suivi
 * @param debut premier jour de la période : ce qui est avant est dans le départ
 * @param fin dernier jour de la période
 * @param exclus comptes à laisser de côté
 */
export function comptesDeLaPeriode(
  d: Dossier,
  sens: SensTiers,
  y0: number,
  debut: string,
  fin: string,
  exclus?: RegExp,
): CompteTiers[] {
  const signe = sens === 'clients' ? 1 : -1;
  const { racine } = COMPTE[sens];
  const M = new Map<string, CompteTiers>();
  const compte = (genre: GenreTiers, nom: string): CompteTiers => {
    const cle = (genre === 'tiers' ? '' : genre + ':') + (cleTiers(nom) || nom);
    let c = M.get(cle);
    if (!c) {
      c = { cle, nom, genre, depart: 0, facture: 0, paye: 0, reste: 0, mouvements: [] };
      M.set(cle, c);
    }
    return c;
  };

  const { connus, reste } = soldesDeDepart(d.ouv, sens);
  for (const t of connus) {
    const c = compte('tiers', t.nom);
    c.depart = r2(c.depart + t.montant);
  }
  if (reste) compte('depart', NOMS_TIERS.depart).depart = reste;

  const achats = new Map(d.achats.map((a) => [a.id, a]));
  const lienDe = new Map(d.banque.map((b) => [b.id, b.lien]));
  const premier = y0 + '-01-01';
  const D = ecrituresParDocument(
    // la paie n'a rien ici ; le reste ne compte que par ses comptes 40 et 41
    { ...d, paie: [] },
    (x) => !!x && x >= premier && x <= fin,
  );

  const nomDe = (e: Ecriture, collection: 'factures' | 'achats' | 'banque' | null): CompteTiers => {
    if (e.aux.trim()) return compte('tiers', e.aux.trim());
    const autre = AUTRES.find(([re]) => re.test(e.c));
    if (autre) return compte('autre', autre[1]);
    if (collection === 'factures') return compte('sans-nom', NOMS_TIERS.clientInconnu);
    if (collection === 'achats') return compte('sans-nom', NOMS_TIERS.fournisseurInconnu);
    if (collection === 'banque') return compte('sans-nom', NOMS_TIERS.sansNom);
    // une perte ou une créance douteuse est au nom écrit dans son libellé, s'il est connu
    const mots = ` ${cleTiers(e.l)} `;
    const connu = [...M.values()]
      .filter((c) => c.genre === 'tiers' && c.cle.length > 2 && mots.includes(` ${c.cle} `))
      .sort((a, b) => b.cle.length - a.cle.length)[0];
    return connu ?? compte('autre', 'Écritures de fin d’année');
  };

  for (const { collection, id, lignes } of D) {
    for (const e of lignes) {
      if (!racine.test(e.c) || exclus?.test(e.c)) continue;
      const v = r2(signe * (e.de - e.cr));
      const poser = (c: CompteTiers, montant: number): void => {
        if (!montant) return;
        if (e.d < debut) {
          c.depart = r2(c.depart + montant);
          return;
        }
        const banque = collection === 'banque';
        const facture = banque ? 0 : montant;
        const paye = banque ? r2(-montant) : 0;
        c.facture = r2(c.facture + facture);
        c.paye = r2(c.paye + paye);
        c.mouvements.push({ date: e.d, libelle: e.l, facture, paye, solde: 0, collection, id });
      };
      const lien = collection === 'banque' ? lienDe.get(id) : null;
      const douane = lien?.type === 'buy' ? partDouane(achats.get(lien.id), -v) : 0;
      if (douane) poser(compte('tiers', NOMS_TIERS.douane), -douane);
      if (r2(v + douane)) poser(nomDe(e, collection), r2(v + douane));
    }
  }

  const L = [...M.values()].filter((c) => c.depart || c.mouvements.length);
  for (const c of L) {
    // le même jour, la facture passe avant son paiement
    c.mouvements.sort((a, b) => cmp(a.date, b.date) || (a.paye ? 1 : 0) - (b.paye ? 1 : 0));
    let solde = c.depart;
    for (const m of c.mouvements) {
      solde = r2(solde + m.facture - m.paye);
      m.solde = solde;
    }
    c.reste = solde;
  }
  return L.sort(
    (a, b) => Math.abs(b.reste) - Math.abs(a.reste) || a.nom.localeCompare(b.nom, 'fr'),
  );
}

/** Ce que les comptes donnent au bilan : ce qui est dû d'un côté, les avances de l'autre. */
export interface TiersDuBilan {
  /** Clients qui doivent, et clients qui ont trop payé ou payé d'avance. */
  clients: number;
  clientsCrediteurs: number;
  /** Dû aux fournisseurs, et fournisseurs payés en trop ou d'avance (hors compte 409). */
  fournisseurs: number;
  fournisseursDebiteurs: number;
}

/**
 * Les lignes clients et fournisseurs du bilan au `fin`, compte par compte : une
 * avance reçue d'un client ne se soustrait pas de ce que doit un autre (« aucune
 * compensation ne peut être opérée entre les postes d'actif et de passif du
 * bilan », article L123-19 du code de commerce,
 * https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000030927177).
 */
export function tiersDuBilan(d: Dossier, y0: number, fin: string): TiersDuBilan {
  const partager = (sens: SensTiers): [number, number] => {
    let plus = 0;
    let moins = 0;
    // les avances versées aux fournisseurs (409) ont leur propre ligne
    for (const c of comptesDeLaPeriode(d, sens, y0, y0 + '-01-01', fin, /^409/)) {
      if (c.reste > 0) plus += c.reste;
      else moins -= c.reste;
    }
    return [r2(plus), r2(moins)];
  };
  const [clients, clientsCrediteurs] = partager('clients');
  const [fournisseurs, fournisseursDebiteurs] = partager('fournisseurs');
  return { clients, clientsCrediteurs, fournisseurs, fournisseursDebiteurs };
}
