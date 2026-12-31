/**
 * La TVA d'un achat ou d'une note de frais ne se récupère pas toujours en entier (v2) : la même règle
 * que dans Banque, avec les mêmes sources (voir `tva-proposee.ts`).
 *
 * Un achat garde ce qui est compté : la TVA déduite, et le reste dans sa charge. La règle s'applique
 * quand il est créé ou rangé dans un autre compte ; elle ne change jamais seule un montant choisi à
 * la main, ni un achat d'avant elle. `tvaFacture` retient la TVA écrite sur la facture, dès qu'elle
 * n'est pas déduite en entier ou qu'on a choisi de tout déduire malgré la règle.
 */
import { refusModification, seulementNotesFrais, type Droits } from './droits';
import { modifier, regler, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { CATS, RULES, canonAcc, compteDe } from './plan-comptable';
import { pieceToAchat, type AchatDePiece } from './rapprochement';
import { eur } from './texte';
import { buyT } from './totaux';
import { utilitaires } from './tva';
import { recuperation, tvaRecuperee, type Recuperation } from './tva-proposee';
import type { Achat, ConfigSociete, Dossier, LigneVentilation, Piece } from './types';
import {
  champsGardes,
  compteAchat,
  lignesAEnregistrer,
  lignesVentilees,
  messagesVentilation,
  refusVentilationHt,
  type LigneVentilee,
} from './ventilation';

export const messagesTvaAchat = {
  trop: 'La TVA déduite ne peut pas dépasser celle de la facture',
  plusieurs:
    'réparti sur plusieurs comptes : la part de TVA à déduire se tape dans « Modifier l’achat »',
  corrigee: (n: number): string => (n > 1 ? `${n} achats corrigés` : 'Achat corrigé'),
} as const;

/** La TVA d'un achat : celle de la facture, ce que la règle en permet, et ce qui en est déduit. */
export interface RecuperationAchat extends Recuperation {
  lue: number;
  permise: number;
  deduite: number;
}

/**
 * Sans compte choisi, un achat est compté en marchandises (607) : seuls ces noms disent à coup sûr
 * que c'est un voyage ou un plein.
 */
const NOMS_SURS: readonly (readonly [RegExp, string])[] = [
  [
    /\bsncf\b|trainline|eurostar|ouigo|\btgv\b|\bratp\b|\btaxis?\b|\buber\b|\bair ?france\b|easyjet|ryanair|transavia|\bh[oô]tel\b|booking|airbnb/i,
    '6251',
  ],
  [
    /^total\b|totalenergies|\besso\b|\bshell\b|\bbp\b|\bavia\b|station[- ]service|\bcarburants?\b/i,
    '6061',
  ],
];

function compteDevine(a: Achat): string {
  const nom = a.fournisseur ?? '';
  const compte = NOMS_SURS.find(([re]) => re.test(nom))?.[1] ?? '';
  // une règle plus précise passe avant : « Fret SNCF » est du transport de marchandises
  const regle = RULES.find(([re]) => re.test(nom))?.[1];
  const precis = compteDe(typeof regle === 'function' ? regle(-buyT(a).paye) : regle);
  return precis && precis !== compte ? '' : compte;
}

/** La catégorie d'un achat, ou `null` s'il est réparti sur plusieurs comptes. */
function categorieAchat(a: Achat): string | null {
  const comptes = [...new Set(lignesVentilees(a.ventilation).map((l) => l.compte))];
  if (comptes.length > 1) return null;
  const [compte] = comptes;
  const deLaFiche = a.cat ? compteDe(a.cat) : undefined;
  if (a.cat && deLaFiche && (compte ? deLaFiche === compte : /^6/.test(deLaFiche))) return a.cat;
  return canonAcc(compte ?? compteDevine(a));
}

/** Ce qui se récupère de la TVA d'un achat. Un avoir garde ses montants négatifs. */
export function recuperationAchat(cfg: ConfigSociete, a: Achat): RecuperationAchat {
  const deduite = r2(num(a.tva));
  const lue = a.tvaFacture == null ? deduite : r2(num(a.tvaFacture));
  const tout: RecuperationAchat = { lue, permise: lue, deduite, recup: 'oui', note: '' };
  if (a.type === 'import' || !lue) return tout;
  const cle = categorieAchat(a);
  // chaque compte a sa règle, mais la TVA d'un achat est en un seul montant
  if (cle === null) return { ...tout, permise: deduite, note: messagesTvaAchat.plusieurs };
  const nom = [a.fournisseur, a.libelle].filter(Boolean).join(' ');
  const R = recuperation(nom, cle, utilitaires(cfg));
  const signe = lue < 0 ? -1 : 1;
  return { ...tout, ...R, permise: signe * tvaRecuperee(Math.abs(lue), R.recup) || 0 };
}

/** Le hors taxe et la TVA écrits sur la facture d'un achat. */
export function factureAchat(a: Achat): { ht: number; tva: number } {
  const t = buyT(a);
  const tva = a.type !== 'import' && a.tvaFacture != null ? r2(num(a.tvaFacture)) : t.tva;
  return { ht: r2(t.ht + t.tva - tva), tva };
}

/** Les montants d'un achat dont on déduit cette part de la TVA de sa facture. */
function montantsAchat(
  a: Achat,
  R: Pick<RecuperationAchat, 'lue' | 'permise'>,
  deduite: number,
): Pick<Achat, 'ht' | 'tva' | 'tvaFacture'> {
  const t = buyT(a);
  return {
    ht: r2(t.ht + t.tva - deduite),
    tva: deduite,
    tvaFacture: deduite === R.lue && R.permise === R.lue ? null : R.lue,
  };
}

/** Le même achat, avec ces montants ; `tvaFacture` n'est écrite que si elle sert. */
export function avecMontants(
  a: Achat,
  R: Pick<RecuperationAchat, 'lue' | 'permise'>,
  deduite: number,
): Achat & { ht: number; tva: number } {
  const { tvaFacture, ...montants } = montantsAchat(a, R, deduite);
  const { tvaFacture: _t, ...reste } = a;
  return {
    ...reste,
    ht: num(montants.ht),
    tva: num(montants.tva),
    ...(tvaFacture == null ? {} : { tvaFacture }),
  };
}

/**
 * Un achat qu'on crée, dont le HT et la TVA sont ceux de la facture : seule la TVA permise est
 * déduite. Quand c'est le nom qui l'a dit, la charge va dans le compte de ce nom.
 *
 * @param voulue la TVA à déduire, si elle a été choisie
 */
export function achatSelonRegle(cfg: ConfigSociete, a: Achat, voulue?: number): Achat {
  const R = recuperationAchat(cfg, a);
  const deduite = voulue ?? R.permise;
  if (deduite === R.lue && R.permise === R.lue) return a;
  const suite = avecMontants(a, R, deduite);
  const compte = compteDe(categorieAchat(a) ?? undefined);
  return R.recup === 'oui' || a.ventilation?.length || !compte || compte === compteAchat(a)
    ? suite
    : { ...suite, ventilation: [{ compte, ht: suite.ht }] };
}

/** L'achat d'un justificatif, avec la TVA qui s'en récupère (rien s'il existe déjà). */
export function achatDePiece(d: Dossier, p: Piece, aujourdhui: string): AchatDePiece | null {
  const A = pieceToAchat(p, aujourdhui);
  if (!A) return null;
  const { id: _id, ...achat } = achatSelonRegle(d.cfg, { ...A.achat, id: A.id });
  return { ...A, achat };
}

/** Les champs à enregistrer pour déduire ce montant : la ventilation suit le hors taxe. */
function champsTva(
  a: Achat,
  R: RecuperationAchat,
  deduite: number,
): { champs: Partial<Achat>; perdue: boolean } {
  const montants = montantsAchat(a, R, deduite);
  const V = champsGardes({ ventilation: a.ventilation }, num(montants.ht));
  return { champs: { ...montants, ...V.champs }, perdue: V.perdue };
}

/** Déduit ce montant de TVA d'un achat : toute celle de la facture, ou ce que la règle permet. */
export function deduireTvaAchat(d: Dossier, a: Achat, tva: number): ResultatSaisie {
  const R = recuperationAchat(d.cfg, a);
  if (Math.abs(tva) > Math.abs(R.lue)) return { ok: false, message: messagesTvaAchat.trop };
  const { champs, perdue } = champsTva(a, R, r2(tva));
  return {
    ok: true,
    modifications: [modifier('achats', a.id, champs)],
    message: `TVA déduite : ${eur(tva)}`,
    ...(perdue ? { alerte: 'Attention : ' + messagesVentilation.perdue } : {}),
  };
}

/**
 * Enregistre la ventilation d'un achat. La TVA suit son nouveau compte, sauf si elle a été choisie.
 */
export function ventilerAchat(d: Dossier, a: Achat, L: readonly LigneVentilee[]): ResultatSaisie {
  const { ht } = buyT(a);
  const ventilation: LigneVentilation[] = lignesAEnregistrer(L, ht);
  const refus = refusVentilationHt('achat', ventilation, ht);
  if (refus) return { ok: false, message: refus };
  const [premiere] = L;
  const choisie = L.length === 1 ? premiere?.cle : '';
  const cat = choisie && compteDe(choisie) === premiere?.compte ? choisie : a.cat;
  const range: Achat = { ...a, ventilation, ...(cat ? { cat } : {}) };
  const avant = recuperationAchat(d.cfg, a);
  const R = recuperationAchat(d.cfg, range);
  const suit = avant.deduite === avant.permise && R.permise !== R.deduite;
  const champs = suit ? champsTva(range, R, R.permise).champs : { ventilation };
  return {
    ok: true,
    modifications: [modifier('achats', a.id, { ...champs, ...(cat === a.cat ? {} : { cat }) })],
    message:
      messagesVentilation.enregistree +
      (suit ? ` · TVA déduite : ${eur(R.permise)} sur ${eur(R.lue)}` : ''),
  };
}

// ───────────── Les achats déjà enregistrés ─────────────

/** Un achat, et ce que la règle dit de sa TVA. */
export interface AchatTropDeduit extends RecuperationAchat {
  a: Achat;
}

/**
 * Les achats d'avant la règle qui déduisent plus qu'elle ne permet, du plus récent au plus ancien.
 * Rien ne les change tout seul : leur TVA est peut-être déjà déclarée, ou choisie.
 */
export const achatsTropDeduits = (d: Dossier): AchatTropDeduit[] =>
  d.achats
    .filter((a) => a.tvaFacture == null && !a.avoir)
    .map((a) => ({ a, ...recuperationAchat(d.cfg, a) }))
    .filter((x) => x.permise < x.deduite)
    .sort((x, y) => String(y.a.date).localeCompare(String(x.a.date)));

/** Ne déduit plus que la TVA permise de tous ces achats. */
export function suivreRegleTva(d: Dossier): ResultatSaisie {
  const L = achatsTropDeduits(d);
  return {
    ok: true,
    modifications: L.map(({ a, ...R }) =>
      modifier('achats', a.id, champsTva(a, R, R.permise).champs),
    ),
    message: messagesTvaAchat.corrigee(L.length),
  };
}

/**
 * Règle la part de TVA récupérée sur le carburant : 80 % pour des voitures, 100 % pour des
 * utilitaires. Les achats et les notes de frais déjà enregistrés suivent, sauf ceux dont la TVA a
 * été choisie ; dans Banque, elle est calculée à chaque fois.
 *
 * @param droits les autorisations d'un compte limité : il ne touche qu'aux achats qu'il peut écrire
 */
export function reglerTvaCarburant(
  d: Dossier,
  part: 80 | 100,
  droits: Droits | null = null,
): ResultatSaisie {
  const cfg: ConfigSociete = { ...d.cfg, tvaCarburant: part };
  const ecrits =
    droits && seulementNotesFrais(droits) ? d.achats.filter((a) => a.avance) : d.achats;
  const modifications = ecrits.flatMap((a) => {
    const avant = recuperationAchat(d.cfg, a);
    const R = recuperationAchat(cfg, a);
    return avant.permise !== R.permise && avant.deduite === avant.permise
      ? [modifier('achats', a.id, champsTva(a, R, R.permise).champs)]
      : [];
  });
  return {
    ok: true,
    modifications: [
      regler('societe', cfg),
      ...modifications.filter((m) => !refusModification(droits, m)),
    ],
    message: `Carburant : ${part} % de la TVA récupérée`,
  };
}

/** La catégorie d'un compte tapé ou choisi ; celle d'avant est gardée si le numéro n'a pas changé. */
export const categorieDuCompte = (choisie: string, compte: string, avant = ''): string =>
  choisie || (avant && CATS[avant]?.[1] === compte ? avant : '');
