/**
 * Ventilation d'une vente ou d'un achat : sur quels comptes son montant hors
 * taxe est réparti.
 *
 * Nouveauté de la v2. Sans ventilation enregistrée, chaque document garde le
 * compte que la v1 lui donnait et les calculs sont exactement les mêmes : une
 * vente va en 707, un achat dans le compte de sa catégorie (sinon 607, ou 6241
 * pour des frais). Les lignes de banque sont ventilées dans `tva.ts`, parce
 * que leur TVA dépend de la facture jointe.
 */
import { modifier, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { CATS, RULES, SHORT, accLab, canonAcc, compteDe, keyOf, pickVal } from './plan-comptable';
import { eur, normTxt } from './texte';
import { buyT, invT } from './totaux';
import type { Achat, Dossier, Facture, LigneVentilation } from './types';

/** Une ligne de ventilation calculée : montants en nombres, au centime. */
export interface LigneVentilee {
  compte: string;
  libelle: string;
  ht: number;
  tva: number;
}

/** Ce qu'on ventile. */
export type GenreVentilation = 'vente' | 'achat' | 'banque';

/** Nombre de lignes au plus dans une ventilation. */
export const MAX_LIGNES_VENTILATION = 50;

/** Comptes acceptés pour chaque genre de document. */
export const COMPTES_VENTILATION: Readonly<Record<GenreVentilation, RegExp>> = {
  vente: /^7/,
  achat: /^6/,
  banque: /^\d/,
};

export const messagesVentilation = {
  compteInconnu: 'Choisis un compte dans la liste pour chaque ligne',
  vente: 'Une vente se range dans un compte de produits : son numéro commence par 7 (707, 706…).',
  achat:
    'Un achat se range dans un compte de charges : son numéro commence par 6. Pour un bien durable (ordinateur, véhicule, machine), classe plutôt son paiement dans Banque, sur un compte 2 : sa fiche d’immobilisation se crée à partir de là.',
  vide: 'Ajoute au moins une ligne',
  trop: `Pas plus de ${MAX_LIGNES_VENTILATION} lignes`,
  montant: 'Chaque ligne doit avoir un montant, au centime près',
  enregistree: 'Ventilation enregistrée',
  perdue: 'le montant a changé : refais la ventilation',
} as const;

const somme = (L: readonly LigneVentilee[], k: 'ht' | 'tva'): number =>
  r2(L.reduce((s, l) => s + l[k], 0));

/** Les lignes enregistrées, en nombres (celles sans compte sont ignorées). */
export const lignesVentilees = (
  V: readonly LigneVentilation[] | null | undefined,
): LigneVentilee[] =>
  Array.isArray(V)
    ? (V as LigneVentilation[])
        .filter((l) => l && l.compte)
        .map((l) => ({
          compte: String(l.compte),
          libelle: String(l.libelle ?? ''),
          ht: r2(num(l.ht)),
          tva: r2(num(l.tva)),
        }))
    : [];

/**
 * La ventilation du hors taxe d'un document, ou `null` s'il n'y en a pas ou si
 * elle ne tombe plus juste. Une ligne seule prend tout le montant.
 */
export function ventilationHt(
  V: readonly LigneVentilation[] | null | undefined,
  ht: number,
): LigneVentilee[] | null {
  const L = lignesVentilees(V);
  const seule = L.length === 1 ? L[0] : undefined;
  if (seule) return [{ ...seule, ht: r2(ht), tva: 0 }];
  return L.length && somme(L, 'ht') === r2(ht) ? L.map((l) => ({ ...l, tva: 0 })) : null;
}

/** Le compte de charge d'un achat sans ventilation (règle de la v1). */
export function compteAchat(a: Achat): string {
  if (a.type === 'import') return '607';
  const cat = a.cat ? CATS[a.cat] : undefined;
  return cat && /^6/.test(cat[1]) ? cat[1] : a.type === 'frais' ? '6241' : '607';
}

/** Les comptes d'une vente et la part du hors taxe de chacun (707 par défaut, comme en v1). */
export function ventilationVente(f: Facture): LigneVentilee[] {
  const { ht } = invT(f);
  return ventilationHt(f.ventilation, ht) ?? [{ compte: '707', libelle: '', ht, tva: 0 }];
}

/** Les comptes d'un achat et la part du hors taxe de chacun. */
export function ventilationAchat(a: Achat): LigneVentilee[] {
  const { ht } = buyT(a);
  return ventilationHt(a.ventilation, ht) ?? [{ compte: compteAchat(a), libelle: '', ht, tva: 0 }];
}

/**
 * L'achat à donner au formulaire. Le formulaire de la v1 oubliait la catégorie
 * d'un achat modifié, qui repartait en 607 : son compte est noté comme
 * ventilation, et le formulaire la garde.
 */
export const achatAModifier = (a: Achat): Achat =>
  a.cat &&
  !lignesVentilees(a.ventilation).length &&
  compteAchat({ ...a, cat: '' }) !== compteAchat(a)
    ? { ...a, ventilation: [{ compte: compteAchat(a), ht: buyT(a).ht }] }
    : a;

/** Vrai si une ventilation est enregistrée mais ne correspond plus au montant du document. */
export const ventilationPerimee = (
  V: readonly LigneVentilation[] | null | undefined,
  ht: number,
): boolean => lignesVentilees(V).length > 1 && !ventilationHt(V, ht);

/** Le numéro de compte de ce qui a été tapé ou choisi (« Carburant (6061) » → 6061), vide si inconnu. */
export const numeroCompte = (saisie: unknown): string => {
  const v = pickVal(saisie);
  return v.startsWith('other|') ? (compteDe(v.slice(6)) ?? '') : '';
};

const auCentime = (v: unknown): boolean => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  return Math.abs(v - r2(v)) < 1e-9;
};

/**
 * Ce qui ne va pas dans la forme d'une ventilation (compte inconnu, montant
 * absent…), ou une phrase vide. L'API s'en sert aussi : une ventilation
 * envoyée directement au serveur passe par les mêmes règles.
 */
export function formeVentilation(genre: GenreVentilation, V: unknown): string {
  if (!Array.isArray(V) || !V.length) return messagesVentilation.vide;
  if (V.length > MAX_LIGNES_VENTILATION) return messagesVentilation.trop;
  for (const l of V as (LigneVentilation | null)[]) {
    if (!l || typeof l !== 'object') return messagesVentilation.montant;
    if (typeof l.compte !== 'string' || compteDe(canonAcc(l.compte)) !== l.compte)
      return messagesVentilation.compteInconnu;
    if (genre !== 'banque' && !COMPTES_VENTILATION[genre].test(l.compte))
      return messagesVentilation[genre];
    if (!auCentime(l.ht) || (l.tva != null && !auCentime(l.tva)))
      return messagesVentilation.montant;
    if (V.length > 1 && !num(l.ht)) return messagesVentilation.montant;
    if (l.libelle != null && (typeof l.libelle !== 'string' || l.libelle.length > 300))
      return 'Le libellé est trop long';
  }
  return '';
}

/** « Il reste 12,00 € à ventiler » ou « 12,00 € de trop » ; vide quand le compte est bon. */
export function resteVentilation(reste: number): string {
  const r = r2(reste);
  return !r ? '' : r > 0 ? `Il reste ${eur(r)} à ventiler` : `${eur(-r)} de trop`;
}

/** Ce qui empêche d'enregistrer la ventilation d'une vente ou d'un achat (vide : rien). */
export function refusVentilationHt(genre: 'vente' | 'achat', V: unknown, ht: number): string {
  const forme = formeVentilation(genre, V);
  if (forme) return forme;
  const L = lignesVentilees(V as LigneVentilation[]);
  // une ligne seule suit le montant du document
  return L.length === 1 ? '' : resteVentilation(ht - somme(L, 'ht'));
}

/** Les lignes telles qu'on les enregistre (une ligne seule porte tout le montant). */
const aEnregistrer = (L: readonly LigneVentilee[], ht: number): LigneVentilation[] =>
  L.map((l) => ({
    compte: l.compte,
    ...(l.libelle.trim() ? { libelle: l.libelle.trim() } : {}),
    ht: L.length === 1 ? r2(ht) : l.ht,
  }));

/** Enregistre la ventilation d'une facture de vente. */
export function ventilerVente(f: Facture, L: readonly LigneVentilee[]): ResultatSaisie {
  const { ht } = invT(f);
  const ventilation = aEnregistrer(L, ht);
  const refus = refusVentilationHt('vente', ventilation, ht);
  if (refus) return { ok: false, message: refus };
  return {
    ok: true,
    modifications: [modifier('factures', f.id, { ventilation })],
    message: messagesVentilation.enregistree,
  };
}

/** Enregistre la ventilation d'un achat. */
export function ventilerAchat(a: Achat, L: readonly LigneVentilee[]): ResultatSaisie {
  const { ht } = buyT(a);
  const ventilation = aEnregistrer(L, ht);
  const refus = refusVentilationHt('achat', ventilation, ht);
  if (refus) return { ok: false, message: refus };
  return {
    ok: true,
    modifications: [modifier('achats', a.id, { ventilation })],
    message: messagesVentilation.enregistree,
  };
}

/** Le compte proposé pour un document, et pourquoi. */
export interface CompteProposePar {
  compte: string;
  raison: string;
}

const plusRecents = <T extends { date?: string }>(L: readonly T[]): T[] =>
  [...L].sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));

/**
 * « Ventiler automatiquement » un achat : sa catégorie, sinon ce qui a été
 * choisi la dernière fois pour ce fournisseur, sinon une règle sur son nom,
 * sinon le compte habituel de la v1.
 */
export function proposerCompteAchat(d: Dossier, a: Achat): CompteProposePar {
  const defaut = compteAchat(a);
  if (a.type === 'import') return { compte: defaut, raison: 'import de marchandises' };
  const cat = a.cat ? CATS[a.cat] : undefined;
  if (cat && /^6/.test(cat[1])) return { compte: cat[1], raison: 'catégorie du document' };
  const nom = normTxt(a.fournisseur);
  if (nom) {
    const memes = plusRecents(
      d.achats.filter((x) => x.id !== a.id && normTxt(x.fournisseur) === nom),
    );
    for (const x of memes) {
      const V = lignesVentilees(x.ventilation);
      const compte = V.length === 1 ? V[0]?.compte : x.cat ? compteDe(x.cat) : undefined;
      if (compte && /^6/.test(compte)) return { compte, raison: 'comme la dernière fois' };
    }
    const cle = keyOf(a.fournisseur);
    const paye = plusRecents(d.banque).find(
      (b) => b.lien?.type === 'other' && !b.ventilation?.length && cle && keyOf(b.libelle) === cle,
    );
    const compte = paye?.lien ? compteDe(paye.lien.id) : undefined;
    if (compte && /^6/.test(compte)) return { compte, raison: 'comme dans ta banque' };
    for (const [re, c] of RULES) {
      if (!re.test(a.fournisseur ?? '')) continue;
      const trouve = compteDe(typeof c === 'function' ? c(-buyT(a).paye) : c);
      if (trouve && /^6/.test(trouve)) return { compte: trouve, raison: 'deviné' };
      break;
    }
  }
  return { compte: defaut, raison: 'compte habituel' };
}

/** « Ventiler automatiquement » une vente : comme la dernière facture de ce client, sinon 707. */
export function proposerCompteVente(d: Dossier, f: Facture): CompteProposePar {
  const nom = normTxt(f.client);
  const avant = nom
    ? plusRecents(d.factures).find(
        (x) =>
          x.id !== f.id && normTxt(x.client) === nom && lignesVentilees(x.ventilation).length === 1,
      )
    : undefined;
  const compte = lignesVentilees(avant?.ventilation)[0]?.compte;
  return compte
    ? { compte, raison: 'comme la dernière fois' }
    : { compte: '707', raison: 'compte habituel' };
}

/**
 * Le texte d'un compte dans un champ de recherche. Un raccourci n'est montré
 * que s'il est seul à porter ce numéro ; sinon c'est l'intitulé du compte.
 */
export function texteCompte(compte: string): string {
  if (!compte) return '';
  const memes = SHORT.filter((k) => CATS[k]?.[1] === compte);
  const court = memes.length === 1 ? CATS[memes[0] as string]?.[0] : undefined;
  return `${compte} · ${court ?? accLab(compte)}`;
}

/** Le classement en deux mots : « 6061 · Carburant » ou « Ventilé sur 3 comptes ». */
export const resumeVentilation = (L: readonly LigneVentilee[]): string =>
  L.length > 1 ? `Ventilé sur ${L.length} comptes` : texteCompte(L[0]?.compte ?? '');

type ChampsV2 = Pick<
  Achat,
  | 'ventilation'
  | 'suivi'
  | 'remarque'
  | 'ecartes'
  | 'articles'
  | 'avoir'
  | 'avoirDe'
  | 'avance'
  | 'detailFrais'
>;

/**
 * Champs propres à la v2 à garder quand un formulaire réécrit toute la fiche :
 * suivi, remarque, paiements retirés à la main, articles déjà vérifiés, avoir,
 * note de frais, et ventilation si elle tombe encore juste.
 */
export function champsGardes(
  avant: ChampsV2 | null | undefined,
  ht: number,
): { champs: ChampsV2; perdue: boolean } {
  if (!avant) return { champs: {}, perdue: false };
  const champs: ChampsV2 = {};
  if (avant.suivi) champs.suivi = avant.suivi;
  if (avant.remarque) champs.remarque = avant.remarque;
  if (avant.ecartes?.length) champs.ecartes = avant.ecartes;
  if (avant.articles) champs.articles = avant.articles;
  if (avant.avoir) champs.avoir = true;
  if (avant.avoirDe) champs.avoirDe = avant.avoirDe;
  if (avant.avance) champs.avance = avant.avance;
  if (avant.detailFrais) {
    // un trajet dont on change le montant n'est plus « distance × indemnité »
    const { km, taux, ...reste } = avant.detailFrais;
    champs.detailFrais = r2(num(km) * num(taux)) === r2(ht) ? avant.detailFrais : { ...reste };
  }
  const V = ventilationHt(avant.ventilation, ht);
  if (V) champs.ventilation = aEnregistrer(V, ht);
  return { champs, perdue: ventilationPerimee(avant.ventilation, ht) };
}
