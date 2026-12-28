/**
 * Rapprochement des justificatifs avec les paiements de la banque, contrôles
 * de cohérence et « ce qui manque » (`05-justificatifs` de la v1).
 */
import { inYear } from './dates';
import { achatSansPaiement } from './liens-paiements';
import { remboursementFrais } from './personnes';
import { sansJustificatif } from './trajets';
import {
  estAvoir,
  factureAnnuleePar,
  facturesAnnulees,
  fraisAValider,
  payeParPersonne,
  sansPaiementAttendu,
} from './nature-piece';
import { num, r2 } from './nombres';
import { CATS, SHORT, canonAcc, keyOf } from './plan-comptable';
import { resultat } from './resultat';
import { cmp, eur } from './texte';
import type { Achat, Dossier, LigneBanque, Piece } from './types';
import { virementsBulletin } from './virements-paie';

/** Nombre de jours de `b` à `a` (comme `new Date(a) - new Date(b)` en v1). */
export const daysBetween = (a: unknown, b: unknown): number =>
  Math.round((new Date(a as string).getTime() - new Date(b as string).getTime()) / 864e5);

/** Classements qui n'ont pas besoin de facture (virement interne, salaire, impôts…). */
const SANS_FACTURE = ['interne', 'perso', 'salaire', 'social', 'impots', 'frais'];

/** Les classements d'une ligne reliée à un compte : un seul, ou un par ligne de ventilation. */
const classements = (b: LigneBanque): string[] =>
  (b.ventilation?.length ?? 0) > 1
    ? (b.ventilation ?? []).map((l) => canonAcc(l.compte))
    : b.lien
      ? [b.lien.id]
      : [];

/** Vrai si la dépense a son justificatif (ou n'en a pas besoin). */
export function bankJustified(d: Dossier, b: LigneBanque): boolean {
  if (b.justif || remboursementFrais(b)) return true;
  if (!b.lien) return false;
  if (b.lien.type === 'inv') return true;
  if (b.lien.type === 'buy') {
    const id = b.lien.id;
    const a = d.achats.find((x) => x.id === id);
    return !!(a && a.justif);
  }
  return classements(b).every((id) => SANS_FACTURE.includes(id));
}

/** Vrai pour une dépense qui doit avoir une facture. */
export const needsJustif = (b: LigneBanque): boolean => {
  // le remboursement d'une note de frais : ses factures sont dans la note (v2)
  if (!(num(b.montant) < 0) || remboursementFrais(b)) return false;
  if (!(b.lien && b.lien.type === 'other')) return true;
  return classements(b).some((id) => {
    const categorie = Object.hasOwn(CATS, id) ? CATS[id] : undefined;
    return !(
      SANS_FACTURE.includes(id) ||
      (categorie && /^(1|4[2-5]|58|63|64|66|69)/.test(categorie[1]))
    );
  });
};

/** Mots trop courants dans un libellé de banque pour reconnaître un fournisseur. */
export const GENERIC: ReadonlySet<string> = new Set([
  'adeo',
  'sas',
  'sarl',
  'sa',
  'france',
  'paiement',
  'carte',
  'prlv',
  'sepa',
  'vir',
  'virement',
  'recu',
  'emis',
  'the',
  'les',
  'des',
  'pour',
  'services',
  'service',
  'eur',
  'www',
  'com',
  'cb',
]);

/** Mots d'une facture qui ne disent rien du fournisseur. */
export const STOP: ReadonlySet<string> = new Set(
  'total ttc tva montant payer facture ticket carte bancaire merci visite euros vente client caisse date heure magasin numero adresse france paris rue avenue boulevard siret siren capital code points fidelite solde ancien nouveau remise promo quantite prix article articles taux exonere sous reglement paiement commande livraison votre notre vous nous cette page document conserver avec pour dans sans plus www http https mail email tel telephone fax service compte acquis retrouvez informations espace mon toutes'.split(
    ' ',
  ),
);

/** Les mots utiles d'un texte : 4 lettres au moins, sans accents, sans doublon. */
export const wordsOf = (t: unknown): string[] =>
  [
    ...new Set(
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
      String(t || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .match(/[a-z]{4,}/g) || [],
    ),
  ].filter((w) => !STOP.has(w));

/**
 * Mots appris : ceux des factures déjà rattachées qui ne désignent qu'un seul
 * libellé de banque. Rend, pour chaque mot, la clé de ce libellé.
 */
export function learnedWords(d: Dossier): Map<string, string> {
  const by = new Map<string, Set<string>>();
  d.pieces
    .filter((p) => p.bankId && p.texte)
    .forEach((p) => {
      const b = d.banque.find((x) => x.id === p.bankId);
      if (!b) return;
      const k = keyOf(b.libelle);
      if (!k) return;
      wordsOf(p.texte).forEach((w) => {
        let cles = by.get(w);
        if (!cles) {
          cles = new Set();
          by.set(w, cles);
        }
        cles.add(k);
      });
    });
  const M = new Map<string, string>();
  for (const [w, ks] of by) if (ks.size === 1) M.set(w, [...ks][0] as string);
  return M;
}

/** Un paiement candidat pour un justificatif, avec sa note et ses raisons. */
export interface PaiementCandidat {
  b: LigneBanque;
  /** Note : plus elle est haute, plus le paiement correspond. */
  s: number;
  why: string[];
}

const TAUX_TVA = [0.2, 0.1, 0.055];

/**
 * Note un paiement pour un justificatif : montant, nom du fournisseur, mots
 * appris, date. Rend `null` si le montant ou la date ne collent pas.
 *
 * @param appris résultat de `learnedWords(d)`, pour ne pas le recalculer à chaque paiement
 */
export function scoreBank(
  d: Dossier,
  p: Piece,
  b: LigneBanque,
  appris?: Map<string, string>,
): PaiementCandidat | null {
  const amt = r2(-num(b.montant));
  const tx = (p.texte || '') + ' ' + String(p.fournisseur || '').toLowerCase();
  let s = 0;
  const why: string[] = [];
  if (p.ttc && Math.abs(amt - Number(p.ttc)) < 0.011) {
    s += 100;
    why.push('même montant');
  } else if ((p.montants || []).some((v) => Math.abs(v - amt) < 0.011)) {
    s += 60;
    why.push('montant présent sur la facture');
  } else if (
    num(p.tva) > 0 &&
    TAUX_TVA.some((r) => Math.abs((amt * r) / (1 + r) - num(p.tva)) < 0.03)
  ) {
    s += 45;
    why.push('montant cohérent avec la TVA');
  } else return null;
  const words = keyOf(b.libelle)
    .split(' ')
    .filter((w) => w.length > 3 && !GENERIC.has(w));
  const txs = tx.replace(/\s+/g, '');
  if (words.some((w) => tx.includes(w) || txs.includes(w))) {
    s += 40;
    why.push('fournisseur reconnu');
  } else if (p.texte) {
    const L = appris ?? learnedWords(d);
    const k = keyOf(b.libelle);
    if (wordsOf(p.texte).some((w) => L.get(w) === k)) {
      s += 35;
      why.push('déjà vu chez ce fournisseur');
    }
  }
  if (p.date) {
    const jours = daysBetween(b.date, p.date);
    if (jours < -7 || jours > 60) return null;
    s += 20 - Math.min(20, Math.abs(jours) / 2);
  }
  return { b, s, why };
}

/** Paiements déjà pris par un autre justificatif. */
const dejaPris = (d: Dossier, p: Piece): Set<string> =>
  new Set(d.pieces.flatMap((x) => (x.bankId && x.id !== p.id ? [x.bankId] : [])));

/**
 * Propose jusqu'à 10 paiements pour un justificatif qu'on corrige à la main.
 *
 * @param dateFilter ne garder que les paiements à 10 jours au plus de cette date
 */
export function suggestPayments(
  d: Dossier,
  p: Piece,
  dateFilter?: string | null,
): PaiementCandidat[] {
  const L = learnedWords(d);
  const pw = wordsOf((p.texte || '') + ' ' + (p.fournisseur || ''));
  const pws = pw.join('');
  const used = dejaPris(d, p);
  const amts = [p.ttc, p.ttcGuess, ...(p.montants || [])].filter(
    (v) => (v as number) > 0,
  ) as number[];
  return d.banque
    .filter((b) => num(b.montant) < 0 && !used.has(b.id) && !b.justif)
    .flatMap((b): PaiementCandidat[] => {
      const amt = r2(-num(b.montant));
      let s = 0;
      const why: string[] = [];
      if (p.ttc && Math.abs(amt - Number(p.ttc)) < 0.011) {
        s += 100;
        why.push('même montant');
      } else if (amts.some((v) => Math.abs(v - amt) < 0.011)) {
        s += 60;
        why.push("montant lu sur l'image");
      } else if (
        num(p.tva) > 0 &&
        TAUX_TVA.some((r) => Math.abs((amt * r) / (1 + r) - num(p.tva)) < 0.03)
      ) {
        s += 40;
        why.push('cohérent avec la TVA lue');
      }
      const bw = keyOf(b.libelle)
        .split(' ')
        .filter((w) => w.length > 3 && !GENERIC.has(w));
      if (bw.some((w) => pw.includes(w) || pws.includes(w))) {
        s += 45;
        why.push("nom lu sur l'image");
      }
      const k = keyOf(b.libelle);
      const lw = pw.filter((w) => L.get(w) === k);
      if (lw.length) {
        s += 35;
        why.push('« ' + lw[0] + ' » déjà vu chez ce fournisseur');
      }
      const dref = dateFilter || p.date;
      if (dref) {
        const jours = Math.abs(daysBetween(b.date, dref));
        if (jours === 0) {
          s += 30;
          why.push('payé le même jour');
        } else if (jours <= 3) {
          s += 20;
          why.push('payé à ' + jours + ' jour' + (jours > 1 ? 's' : ''));
        } else if (jours <= 10) s += 8;
        else if (dateFilter) return [];
      }
      return s > 0 ? [{ b, s, why }] : [];
    })
    .sort((a, b) => b.s - a.s || cmp(String(a.b.date), String(b.b.date)))
    .slice(0, 10);
}

/**
 * Tous les paiements possibles pour un justificatif, du meilleur au moins bon.
 * Rien pour une facture de vente.
 */
export function matchBankTous(d: Dossier, p: Piece): PaiementCandidat[] | null {
  // un avoir, une facture annulée ou une note de frais ne sont payés par aucune dépense (v2)
  if (p.sens === 'vente' || sansPaiementAttendu(d, p)) return null;
  const used = dejaPris(d, p);
  const appris = learnedWords(d);
  return d.banque
    .filter((b) => num(b.montant) < 0 && !used.has(b.id) && !b.justif)
    .flatMap((b) => scoreBank(d, p, b, appris) ?? [])
    .sort((a, b) => b.s - a.s);
}

/**
 * Le paiement d'un justificatif, s'il est sûr : note d'au moins 100, et pas
 * de second candidat à 5 points près (sauf si le montant est exactement le même).
 */
export function matchBank(d: Dossier, p: Piece): LigneBanque | null {
  // un paiement décoché à la main ne revient pas tout seul
  const C = matchBankTous(d, p)?.filter((x) => !p.ecartes?.includes(x.b.id));
  if (!C || !C.length) return null;
  const best = C[0] as PaiementCandidat;
  if (best.s < 100) return null;
  const second = C[1];
  if (
    second &&
    second.s >= best.s - 5 &&
    !(p.ttc && Math.abs(-num(best.b.montant) - Number(p.ttc)) < 0.011)
  ) {
    return null;
  }
  return best.b;
}

/** Vrai si ce nom de fournisseur lu sur le document n'en est sans doute pas un. */
export const badName = (n: string | null | undefined): boolean =>
  !n ||
  /document|facture|page|^[^a-zà-ÿ]*$/i.test(n) ||
  n.replace(/[^0-9]/g, '').length > n.length / 3;

/** Ce qu'il faut enregistrer pour rattacher un justificatif à un paiement. */
export interface Rattachement {
  /** Champs de la fiche du justificatif à modifier. */
  piece: Partial<Piece>;
  /** Champs de la ligne de banque à modifier. */
  banque: { justif: { id: string | undefined; name: string | undefined; pieceId: string } };
}

/**
 * Rattache un justificatif à un paiement : le montant payé fait foi, et le
 * nom ou la date manquants sont repris de la banque.
 */
export function attachPiece(p: Piece, b: LigneBanque): Rattachement {
  const amt = r2(-num(b.montant));
  const u: Partial<Piece> = { bankId: b.id };
  if (!p.ttc || Math.abs(Number(p.ttc) - amt) >= 0.011) {
    u.ttc = amt;
    u.ht = r2(amt - num(p.tva));
    u.status = 'lue';
    u.err = '';
  }
  if (badName(p.fournisseur)) {
    u.fournisseur = String(b.libelle)
      .replace(/^[A-Z]{2,5}\*/, '')
      .slice(0, 60);
  }
  if (!p.date) u.date = b.date;
  return { piece: u, banque: { justif: { id: p.fileId, name: p.name, pieceId: p.id } } };
}

/** Ce qu'il faut enregistrer pour créer l'achat d'un justificatif. */
export interface AchatDePiece {
  id: string;
  achat: Omit<Achat, 'id'>;
  piece: { achatId: string };
  /** Ligne de banque à relier à l'achat, s'il y en a une. */
  banque: { id: string; lien: { type: 'buy'; id: string } } | null;
}

/** Crée l'achat d'un justificatif (rien s'il existe déjà). */
export function pieceToAchat(p: Piece, aujourdhui: string): AchatDePiece | null {
  if (p.achatId) return null;
  const id = 'a' + p.id.slice(0, 18);
  return {
    id,
    achat: {
      type: 'france',
      cat: p.categorie && p.categorie !== 'marchandises' ? p.categorie : '',
      date: p.date || aujourdhui,
      fournisseur: p.fournisseur || p.name,
      libelle: [p.numero ? 'Facture ' + p.numero : '', p.description].filter(Boolean).join(' · '),
      ht: num(p.ht),
      tva: num(p.tva),
      droits: 0,
      base: 0,
      tvaImport: 0,
      justif: { id: p.fileId ?? '', name: p.name },
      produits: [],
    },
    piece: { achatId: id },
    banque: p.bankId ? { id: p.bankId, lien: { type: 'buy', id } } : null,
  };
}

/**
 * Quand on choisit un paiement dans la fenêtre de correction : le fournisseur,
 * la date et le montant sont repris du paiement. Les montants sont rendus
 * comme on les tape (virgule).
 *
 * @param tvaSaisie la TVA déjà tapée (gardée si elle est plausible)
 * @param categorie la catégorie déjà choisie
 */
export function reprendrePaiement(
  b: LigneBanque,
  tvaSaisie: string,
  categorie: string,
): { fournisseur: string; date: string; ttc: string; tva: string; ht: string; categorie: string } {
  const amt = r2(-num(b.montant));
  const tv = num(tvaSaisie);

  const tva = tv > 0 && tv < amt ? tvaSaisie : b.tva ? String(b.tva).replace('.', ',') : '';
  return {
    fournisseur: String(b.libelle)
      .replace(/^[A-Z]{2,5}\*/, '')
      .trim(),
    date: b.date ?? '',
    ttc: amt.toFixed(2).replace('.', ','),
    tva,
    ht: r2(amt - num(tva))
      .toFixed(2)
      .replace('.', ','),
    categorie:
      !categorie && b.lien && b.lien.type === 'other' && SHORT.includes(b.lien.id)
        ? b.lien.id
        : categorie,
  };
}

/** Un contrôle : gravité, texte, onglet où corriger, nombre d'éléments. */
export interface Controle {
  lvl: 'bad' | 'warn';
  txt: string;
  go: 'pieces' | 'banque' | 'achats' | 'ventes' | 'paie';
  n: number;
}

/** Ce qu'un contrôle regarde. */
export type CleControle =
  | 'sans-facture'
  | 'non-classees'
  | 'sans-paiement'
  | 'frais-a-valider'
  | 'a-saisir'
  | 'achats-impayes'
  | 'ventes-sans-encaissement'
  | 'retards'
  | 'paiements-doubles'
  | 'pieces-doubles'
  | 'tva'
  | 'achats-sans-justificatif'
  | 'salaires';

/** Un contrôle avec les éléments concernés, pour les montrer et les corriger (ajouté par la v2). */
export interface ControleDetaille extends Controle {
  cle: CleControle;
  /** Identifiants des éléments ; pour un doublon, tous ceux qui se ressemblent. */
  ids: string[];
}

export interface Controles {
  C: Controle[];
  /** Dépenses de l'année sans facture. */
  miss: LigneBanque[];
  /** Dépenses de l'année qui doivent avoir une facture. */
  exp: LigneBanque[];
  /** Mouvements pas encore classés (compte d'attente). */
  att: number;
}

const s = (n: number): string => (n > 1 ? 's' : '');

/** Contrôles de cohérence de l'année `y` : ce qui manque et ce qui ne concorde pas. */
export function checks(d: Dossier, y: number, aujourdhui: string): Controles {
  const { C, miss, exp } = controlesDetailles(d, y, aujourdhui);
  return {
    C: C.map(({ lvl, txt, go, n }) => ({ lvl, txt, go, n })),
    miss,
    exp,
    att: resultat(d, y).att,
  };
}

/** Les groupes d'éléments qui ont la même clé, à partir de deux. */
function doublons<T>(L: readonly T[], cle: (x: T) => string): T[][] {
  const groupes = new Map<string, T[]>();
  for (const x of L) {
    const k = cle(x);
    const g = groupes.get(k);
    if (g) g.push(x);
    else groupes.set(k, [x]);
  }
  return [...groupes.values()].filter((g) => g.length > 1);
}

/** Les mêmes contrôles que `checks`, avec les éléments concernés par chacun. */
export function controlesDetailles(
  d: Dossier,
  y: number,
  aujourdhui: string,
): { C: ControleDetaille[]; miss: LigneBanque[]; exp: LigneBanque[] } {
  const t = aujourdhui;
  const C: ControleDetaille[] = [];
  const add = (
    cle: CleControle,
    lvl: Controle['lvl'],
    txt: string,
    go: Controle['go'],
    n: number,
    elements: readonly { id: string }[],
  ): void => {
    if (n) C.push({ lvl, txt, go, n, cle, ids: elements.map((x) => x.id) });
  };
  const exp = d.banque.filter((b) => inYear(b.date, y) && needsJustif(b));
  const miss = exp.filter((b) => !bankJustified(d, b));
  add(
    'sans-facture',
    'bad',
    `${miss.length} dépense${s(miss.length)} sans facture en ${y} (${eur(miss.reduce((acc, b) => acc - num(b.montant), 0))})`,
    'pieces',
    miss.length,
    miss,
  );
  const unc = d.banque.filter((b) => inYear(b.date, y) && !b.lien);
  add(
    'non-classees',
    'bad',
    `${unc.length} ligne${s(unc.length)} de banque non classée${s(unc.length)}`,
    'banque',
    unc.length,
    unc,
  );
  const annulees = facturesAnnulees(d);
  const achats = new Map(d.achats.map((a) => [a.id, a]));
  const orph = d.pieces.filter((p) => {
    if (p.status !== 'lue' || p.sens === 'vente' || p.bankId) return false;
    // réglé autrement (v2) : facture annulée, avoir déduit, note de frais faite ou à valider
    if (payeParPersonne(p)) return false;
    const a = achats.get(p.achatId ?? '');
    return !factureAnnuleePar(d, p) && !annulees.has(p.id) && !(a && achatSansPaiement(d, a));
  });
  const nAvoirs = orph.filter(estAvoir).length;
  add(
    'sans-paiement',
    'warn',
    `${orph.length} facture${s(orph.length)} reçue${s(orph.length)} sans paiement trouvé dans la banque` +
      (nAvoirs ? `, dont ${nAvoirs} avoir${s(nAvoirs)}` : ''),
    'pieces',
    orph.length,
    orph,
  );
  const frais = d.pieces.filter((p) => fraisAValider(d, p));
  add(
    'frais-a-valider',
    'warn',
    `${frais.length} note${s(frais.length)} de frais à valider, envoyée${s(frais.length)} par lien`,
    'pieces',
    frais.length,
    frais,
  );
  const err = d.pieces.filter((p) => p.status === 'erreur' || p.status === 'a_saisir');
  add(
    'a-saisir',
    'warn',
    `${err.length} document${s(err.length)} dont il faut taper le montant`,
    'pieces',
    err.length,
    err,
  );
  const linkedBuy = new Set(
    d.banque.flatMap((b) => (b.lien && b.lien.type === 'buy' ? [b.lien.id] : [])),
  );
  const unpaidBuy = d.achats.filter(
    (a) =>
      inYear(a.date, y) &&
      !linkedBuy.has(a.id) &&
      daysBetween(t, a.date) > 30 &&
      !achatSansPaiement(d, a),
  );
  add(
    'achats-impayes',
    'warn',
    `${unpaidBuy.length} achat${s(unpaidBuy.length)} saisi${s(unpaidBuy.length)} sans paiement relié en banque depuis plus de 30 jours`,
    'achats',
    unpaidBuy.length,
    unpaidBuy,
  );
  const linkedInv = new Set(
    d.banque.flatMap((b) => (b.lien && b.lien.type === 'inv' ? [b.lien.id] : [])),
  );
  const paidNoBank = d.factures.filter((f) => f.payee && !linkedInv.has(f.id));
  add(
    'ventes-sans-encaissement',
    'warn',
    `${paidNoBank.length} facture${s(paidNoBank.length)} client marquée${s(paidNoBank.length)} payée${s(paidNoBank.length)} sans encaissement retrouvé en banque`,
    'ventes',
    paidNoBank.length,
    paidNoBank,
  );
  const late = d.factures.filter((f) => !f.payee && f.echeance && f.echeance < t);
  add(
    'retards',
    'bad',
    `${late.length} facture${s(late.length)} client en retard de paiement`,
    'ventes',
    late.length,
    late,
  );
  const memes = doublons(
    d.banque.filter((b) => inYear(b.date, y)),
    (b) => b.date + '|' + b.montant + '|' + b.libelle,
  );
  const dup = memes.length;
  add(
    'paiements-doubles',
    'warn',
    `${dup} paiement${s(dup)} en double possible${s(dup)} (même jour, même montant, même libellé)`,
    'banque',
    dup,
    memes.flat(),
  );
  const deposees = doublons(
    d.pieces.filter((p) => p.status === 'lue' && p.numero),
    // un avoir porte parfois le numéro de la facture qu'il annule : ce n'est pas un doublon (v2)
    (p) => keyOf(p.fournisseur) + '|' + p.numero + (estAvoir(p) ? '|avoir' : ''),
  );
  const dupP = deposees.length;
  add(
    'pieces-doubles',
    'warn',
    `${dupP} facture${s(dupP)} déposée${s(dupP)} deux fois`,
    'pieces',
    dupP,
    deposees.flat(),
  );
  const badTva = d.achats.filter(
    (a) =>
      inYear(a.date, y) && a.type !== 'import' && num(a.ht) > 0 && num(a.tva) > num(a.ht) * 0.205,
  );
  add(
    'tva',
    'warn',
    `${badTva.length} achat${s(badTva.length)} avec une TVA supérieure à 20 %`,
    'achats',
    badTva.length,
    badTva,
  );
  // ajouté par la v2 : un trajet en voiture n'a pas de facture
  const noJ = d.achats.filter((a) => inYear(a.date, y) && sansJustificatif(a));
  add(
    'achats-sans-justificatif',
    'warn',
    `${noJ.length} achat${s(noJ.length)} saisi${s(noJ.length)} sans justificatif`,
    'achats',
    noJ.length,
    noJ,
  );
  const payNo = d.paie.filter((x) => {
    const mois = x.mois;
    return mois && +mois.slice(0, 4) === y && !virementsBulletin(d, x).lignes.length;
  });
  add(
    'salaires',
    'warn',
    `${payNo.length} salaire${s(payNo.length)} sans virement retrouvé`,
    'paie',
    payNo.length,
    payNo,
  );
  return { C, miss, exp };
}

/** Le bandeau de l'onglet Justificatifs : part des dépenses justifiées et ce qui manque. */
export function justifResume(
  d: Dossier,
  y: number,
  aujourdhui: string,
): {
  K: ReturnType<typeof controlesDetailles>;
  /** Part des dépenses justifiées, en %. */
  pct: number;
  texte: string;
  /** Dépenses sans facture, les plus grosses d'abord. */
  manquantes: LigneBanque[];
} {
  const K = controlesDetailles(d, y, aujourdhui);
  const tot = K.exp.length;
  const ok = tot - K.miss.length;
  const pct = tot ? Math.round((ok / tot) * 100) : 100;
  return {
    K,
    pct,
    texte: `${ok} dépense${s(ok)} justifiée${s(ok)} sur ${tot} en ${y} · il manque ${K.miss.length} facture${s(K.miss.length)} pour ${eur(K.miss.reduce((acc, b) => acc - num(b.montant), 0))}`,
    manquantes: [...K.miss].sort((a, b) => num(a.montant) - num(b.montant)),
  };
}

/** Les justificatifs, les plus récents d'abord. */
export const piecesTriees = (d: Dossier): Piece[] =>
  [...d.pieces].sort((a, b) => cmp(b.date || b.ajoute || '', a.date || a.ajoute || ''));

/** Messages affichés pendant et après le dépôt de justificatifs. */
export const messagesDepot = {
  aucunFichier: 'Choisis des PDF, des photos ou des factures électroniques XML',
  enCours: (faits: number, total: number, rattachees: number): string =>
    `Factures : ${faits} / ${total} traitées · ${rattachees} rattachée${s(rattachees)} à la banque`,
  fini: (lues: number, total: number, rattachees: number): string =>
    `${lues} facture${s(lues)} lue${s(lues)} sur ${total} · ${rattachees} rattachée${s(rattachees)} à une ligne de banque`,
  /** Pour un client : ce que devient la facture ensuite est l'affaire de son comptable. */
  envoi: (faits: number, total: number): string => `Envoi : ${faits} / ${total}`,
  envoyes: (n: number): string =>
    n > 1 ? `${n} documents envoyés à ton comptable` : 'Document envoyé à ton comptable',
  rattachee: (date: string, libelle: string): string =>
    'Rattachée au paiement du ' + date + ' · ' + libelle,
  sansPaiement: 'Enregistré, mais aucun paiement correspondant',
} as const;
