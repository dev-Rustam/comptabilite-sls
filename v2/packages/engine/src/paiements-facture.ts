/**
 * Une facture d'achat payée en plusieurs fois : retrouver ses paiements, les
 * relier, et dire l'écart (ajouté par la v2 ; la v1 ne reliait qu'un paiement).
 *
 * Une facture payée en plusieurs fois devient un achat relié à chacun de ses
 * paiements, ce que la v1 sait déjà compter : la charge et la TVA sont prises
 * une seule fois, d'après la facture, et ce qui reste dû se lit au compte 401.
 */
import { addDays, frDate } from './dates';
import { messagesAchat } from './achats';
import { LU_PAR } from './lecture';
import {
  duAchat,
  ecartAchat,
  ecarter,
  noterPaiements,
  paiementsAchat,
  paiementsPossiblesAchat,
  relierPaiementsAchat,
} from './liens-paiements';
import {
  modifier,
  remplacer,
  supprimer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { estAvoir, sansPaiementAttendu } from './nature-piece';
import { num, r2 } from './nombres';
import {
  ecartPaiements,
  paye,
  presque,
  type EcartPaiements,
  type PaiementPropose,
} from './paiements';
import { compteDe, sansVentilation } from './plan-comptable';
import { attachPiece, GENERIC } from './rapprochement';
import { achatDePiece, ventilerAchat } from './tva-achats';
import type { Etiquette } from './social';
import { cmp, normTxt } from './texte';
import type { Achat, Dossier, LigneBanque, Piece } from './types';

/** Paiements d'une même facture cherchés ensemble, comme pour les ventes en v1. */
const MAXIMUM = 4;
/** Au-delà de ce nombre de paiements du même fournisseur, le total juste n'est plus une preuve. */
const CANDIDATS = 20;

const parDate = (L: readonly LigneBanque[]): LigneBanque[] =>
  [...L].sort((a, b) => cmp(String(a.date), String(b.date)));

// ───────────── Ce qui est relié ─────────────

/** Une facture (ou un achat) et ce qui la paie. */
export interface Reglement extends EcartPaiements {
  lignes: LigneBanque[];
  /** Le montant de la facture. */
  du: number;
}

/**
 * Où en est le paiement, en une étiquette : « Payé le … », « 2 paiements »,
 * « Payé en partie · il manque 40,03 € ». `null` si rien n'est relié.
 */
export function etiquetteReglement(R: Reglement): Etiquette | null {
  const n = R.lignes.length;
  if (!n) return null;
  const partiel = R.ecart > 0 && !presque(R.du, R.total);
  const debut = partiel
    ? 'Payé en partie'
    : n > 1
      ? `Payé en ${n} fois`
      : 'Payé le ' + frDate(R.lignes[0]?.date);
  return {
    niveau: partiel ? 'alerte' : 'ok',
    texte: R.ecart ? debut + ' · ' + R.etiquette.texte.toLowerCase() : debut,
  };
}

/** Ce qui paie un achat, et ce qui manque. */
export function reglementAchat(d: Dossier, a: Achat): Reglement {
  const lignes = parDate(paiementsAchat(d, a));
  return { lignes, du: duAchat(d, a), ...ecartAchat(d, a, lignes) };
}

const achatDe = (d: Dossier, p: Piece): Achat | undefined =>
  p.achatId ? d.achats.find((a) => a.id === p.achatId) : undefined;

/** Ce qui paie un justificatif : les paiements de son achat, sinon son paiement. */
export function reglementPiece(d: Dossier, p: Piece): Reglement {
  const a = achatDe(d, p);
  const lignes = a ? paiementsAchat(d, a) : [];
  const seul = p.bankId ? d.banque.find((b) => b.id === p.bankId) : undefined;
  if (seul && !lignes.includes(seul)) lignes.push(seul);
  if (a) return { lignes: parDate(lignes), du: duAchat(d, a), ...ecartAchat(d, a, lignes) };
  const du = r2(num(p.ttc));
  return { lignes: parDate(lignes), du, ...ecartPaiements(du, lignes) };
}

// ───────────── Chercher les paiements ─────────────

/** Vrai pour une facture reçue dont on peut chercher les paiements. */
export const payable = (p: Piece): boolean =>
  p.status === 'lue' &&
  !['vente', 'autre'].includes(String(p.sens)) &&
  !estAvoir(p) &&
  num(p.ttc) > 0;

/** Les paiements décochés à la main pour cette facture ou son achat. */
const decoches = (...L: (Pick<Achat, 'ecartes'> | undefined)[]): string[] =>
  L.flatMap((x) => x?.ecartes ?? []);

/** Les dépenses libres : sans facture, sans achat, et pas ventilées à la main. */
function libres(d: Dossier, pris: ReadonlySet<string>): LigneBanque[] {
  const deja = new Set(d.pieces.flatMap((p) => (p.bankId ? [p.bankId] : [])));
  return d.banque.filter(
    (b) =>
      num(b.montant) < 0 &&
      !b.justif &&
      !deja.has(b.id) &&
      !pris.has(b.id) &&
      (b.ventilation?.length ?? 0) < 2 &&
      (!b.lien || b.lien.type === 'other'),
  );
}

/** Vrai si un mot du libellé de la banque se lit sur la facture. */
function fournisseurReconnu(b: LigneBanque, texte: string): boolean {
  const serre = texte.replace(/\s+/g, '');
  return normTxt(b.libelle)
    .split(/[^a-z]+/)
    .some((m) => m.length > 3 && !GENERIC.has(m) && (texte.includes(m) || serre.includes(m)));
}

/** Les groupes de paiements qui font exactement ce total (deux au plus : au-delà, il y a un doute). */
function groupes(L: readonly LigneBanque[], du: number, min: number): LigneBanque[][] {
  const centimes = L.map((b) => Math.round(paye(b) * 100));
  const trouves: LigneBanque[][] = [];
  const chercher = (debut: number, reste: number, acc: LigneBanque[]): void => {
    if (reste === 0) {
      if (acc.length >= min) trouves.push(acc);
      return;
    }
    if (reste < 0 || acc.length >= MAXIMUM) return;
    for (let i = debut; i < L.length && trouves.length < 2; i++)
      chercher(i + 1, reste - (centimes[i] ?? 0), [...acc, L[i] as LigneBanque]);
  };
  chercher(0, Math.round(du * 100), []);
  return trouves;
}

/**
 * Les paiements qui font exactement ce total, au nom du fournisseur, autour de
 * la date de la facture (120 jours avant, 180 après, comme les ventes en v1).
 * Rien au moindre doute : plusieurs groupes possibles, ou des paiements déjà
 * classés dans des comptes différents.
 */
function paiementsExacts(
  L: readonly LigneBanque[],
  o: { du: number; texte: string; date: string | undefined },
  min: number,
): LigneBanque[] | null {
  if (!(o.du > 0) || !o.date) return null;
  const debut = addDays(o.date, -120);
  const fin = addDays(o.date, 180);
  const texte = normTxt(o.texte);
  const C = L.filter(
    (b) =>
      String(b.date) >= debut &&
      String(b.date) <= fin &&
      paye(b) <= o.du + 0.001 &&
      fournisseurReconnu(b, texte),
  );
  if (C.length > CANDIDATS) return null;
  const G = groupes(C, o.du, min);
  const [seul] = G;
  if (!seul || G.length > 1) return null;
  return new Set(seul.flatMap((b) => (b.lien ? [b.lien.id] : []))).size > 1 ? null : seul;
}

const texteDe = (p: Piece): string => [p.fournisseur, p.texte].filter(Boolean).join(' ');

/** Plusieurs paiements qui font exactement le montant de cette facture, s'il n'y a pas de doute. */
export function paiementsMultiples(
  d: Dossier,
  p: Piece,
  pris: ReadonlySet<string> = new Set(),
): LigneBanque[] | null {
  const a = achatDe(d, p);
  if (!payable(p) || p.bankId || (a && paiementsAchat(d, a).length)) return null;
  if (sansPaiementAttendu(d, p)) return null;
  const du = num(p.ttc);
  const L = libres(d, new Set([...pris, ...decoches(p, a)]));
  // un seul paiement du bon montant : c'est le rapprochement habituel qui décide
  if (L.some((b) => Math.abs(paye(b) - du) < 0.011)) return null;
  return paiementsExacts(L, { du, texte: texteDe(p), date: p.date }, 2);
}

/** Les paiements proposés pour une facture, à cocher. */
export function proposerPaiementsPiece(d: Dossier, p: Piece): PaiementPropose[] {
  return noterPaiements(paiementsPossiblesPiece(d, p), {
    du: reglementPiece(d, p).du,
    nom: p.fournisseur,
    date: p.date,
    montant: paye,
    raisonNom: 'nom du fournisseur',
  });
}

/** Les dépenses qu'on peut relier à une facture : celles qui ne paient pas déjà autre chose. */
export const paiementsPossiblesPiece = (d: Dossier, p: Piece): LigneBanque[] => {
  const ailleurs = new Set(d.pieces.flatMap((x) => (x.bankId && x.id !== p.id ? [x.bankId] : [])));
  return paiementsPossiblesAchat(d, { id: p.achatId ?? '' }).filter(
    (b) => !ailleurs.has(b.id) && (!b.justif || b.justif.pieceId === p.id),
  );
};

/**
 * Le groupe de paiements le plus vraisemblable quand rien n'est encore relié :
 * ceux au nom du fournisseur dont le total tombe juste, ou à quelques centimes.
 */
export function groupePropose(
  propositions: readonly PaiementPropose[],
  du: number,
  raisonNom = 'nom du fournisseur',
  montant: (b: LigneBanque) => number = paye,
): LigneBanque[] | null {
  if (propositions.some((x) => Math.abs(montant(x.b) - du) < 0.011)) return null;
  const L = propositions.filter((x) => x.raisons.includes(raisonNom)).map((x) => x.b);
  let mieux: { L: LigneBanque[]; ecart: number } | null = null;
  const chercher = (debut: number, total: number, acc: LigneBanque[]): void => {
    const ecart = Math.abs(r2(du - total));
    if (acc.length > 1 && presque(du, total) && (!mieux || ecart < mieux.ecart))
      mieux = { L: acc, ecart };
    if (acc.length >= MAXIMUM) return;
    for (let i = debut; i < L.length; i++) {
      const b = L[i] as LigneBanque;
      chercher(i + 1, r2(total + montant(b)), [...acc, b]);
    }
  };
  chercher(0, 0, []);
  return (mieux as { L: LigneBanque[] } | null)?.L ?? null;
}

// ───────────── Relier ─────────────

/** La catégorie de charge où ces paiements étaient déjà classés, s'ils ont tous le même compte. */
function categorieCommune(L: readonly LigneBanque[]): string {
  const C = new Set(L.flatMap((b) => (b.lien?.type === 'other' ? [b.lien.id] : [])));
  const [premiere = ''] = C;
  const comptes = new Set([...C].map((c) => compteDe(c) ?? ''));
  return comptes.size === 1 && /^[26]/.test(compteDe(premiere) ?? '') ? premiere : '';
}

/** L'achat d'une facture, avec le compte déjà choisi pour ses paiements. */
function nouvelAchat(d: Dossier, p: Piece, L: readonly LigneBanque[]): Achat | null {
  // sans date lue, celle du premier paiement
  const A = achatDePiece(d, { ...p, achatId: undefined }, L[0]?.date ?? '');
  if (!A) return null;
  const achat: Achat = { id: A.id, ...A.achat };
  const cle = p.categorie ? '' : categorieCommune(L);
  const compte = compteDe(cle);
  if (!compte) return achat;
  const v = ventilerAchat(d, achat, [{ compte, cle, libelle: '', ht: 0, tva: 0 }]);
  const [m] = v.ok ? v.modifications : [];
  return m?.op === 'modifier' ? { ...achat, ...m.donnees } : achat;
}

/**
 * Relie ces paiements, et seulement eux, à une facture reçue.
 *
 * Un seul paiement du bon montant est rattaché comme en v1. Sinon (plusieurs
 * paiements, ou un écart), la facture garde son montant et devient un achat
 * relié à chaque paiement.
 */
export function relierPaiementsPiece(d: Dossier, p: Piece, ids: readonly string[]): ResultatSaisie {
  const possibles = paiementsPossiblesPiece(d, p);
  if (ids.some((id) => !possibles.some((b) => b.id === id)))
    return { ok: false, message: 'Un de ces paiements paie déjà autre chose' };
  const existant = achatDe(d, p);
  const avant = reglementPiece(d, p).lignes;
  const choisis = parDate(possibles.filter((b) => ids.includes(b.id)));
  const [premier] = choisis;
  const detacher = avant
    .filter((b) => !ids.includes(b.id) && b.justif?.pieceId === p.id)
    .map((b) => modifier('banque', b.id, { justif: null }));

  if (!existant) {
    if (!premier)
      return {
        ok: true,
        modifications: [
          ...detacher,
          modifier('pieces', p.id, { bankId: null, ...ecarter(p, avant, ids) }),
        ],
        message: 'Lien retiré',
      };
    if (choisis.length === 1 && Math.abs(paye(premier) - num(p.ttc)) < 0.011) {
      const R = attachPiece(p, premier);
      return {
        ok: true,
        modifications: [
          ...detacher,
          modifier('pieces', p.id, { ...R.piece, ...ecarter(p, avant, ids) }),
          modifier('banque', premier.id, R.banque),
        ],
        message: 'Paiement relié à la facture',
      };
    }
  }
  if (!existant && !payable(p))
    return { ok: false, message: 'Tape d’abord le montant TTC de la facture' };
  const achat = existant ?? nouvelAchat(d, p, choisis);
  if (!achat) return { ok: false, message: 'Cette facture ne peut pas devenir un achat' };

  const R = relierPaiementsAchat(d, achat, ids);
  if (!R.ok) return R;
  const { id, ...fiche } = achat;
  const justif = { id: p.fileId, name: p.name, pieceId: p.id };
  return {
    ok: true,
    modifications: fusionner([
      ...(existant ? [] : [remplacer('achats', id, fiche)]),
      modifier('pieces', p.id, {
        achatId: id,
        bankId: premier?.id ?? null,
        ...(p.date || !premier ? {} : { date: premier.date }),
        ...ecarter(p, avant, ids),
      }),
      ...R.modifications,
      ...detacher,
      ...choisis
        .filter((b) => b.justif?.pieceId !== p.id)
        .map((b) => modifier('banque', b.id, { justif, ...sansVentilation(b) })),
    ]),
    message: R.message.replace("à l'achat", 'à la facture'),
  };
}

/**
 * Supprime un achat partout : sa facture déposée s'en va des justificatifs, et
 * ses paiements restent en banque mais redeviennent à classer.
 */
export function supprimerAchat(d: Dossier, a: Achat): ResultatSaisie {
  const pieces = d.pieces.filter((x) => x.achatId === a.id);
  const partis = new Set(pieces.map((p) => p.id));
  const payes = new Set(paiementsAchat(d, a).map((b) => b.id));
  const jointe = (b: LigneBanque): boolean => partis.has(b.justif?.pieceId ?? '');
  return {
    ok: true,
    modifications: [
      ...d.banque
        .filter((b) => payes.has(b.id) || jointe(b))
        .map((b) =>
          modifier('banque', b.id, {
            ...(payes.has(b.id) ? { lien: null, ...sansVentilation(b) } : {}),
            ...(jointe(b) ? { justif: null } : {}),
          }),
        ),
      ...pieces.map((p) => supprimer('pieces', p.id)),
      supprimer('achats', a.id),
    ],
    message: [
      messagesAchat.supprime,
      ...(pieces.length ? ['son justificatif aussi'] : []),
      ...(payes.size
        ? [payes.size > 1 ? 'ses paiements sont à reclasser' : 'son paiement est à reclasser']
        : []),
    ].join(' · '),
  };
}

/** Une seule écriture par ligne de banque. */
function fusionner(L: readonly Modification[]): Modification[] {
  const F: Modification[] = [];
  for (const m of L) {
    const i =
      m.op === 'modifier'
        ? F.findIndex((x) => x.op === 'modifier' && x.collection === m.collection && x.id === m.id)
        : -1;
    const x = F[i];
    if (m.op === 'modifier' && x?.op === 'modifier')
      F[i] = { ...x, donnees: { ...x.donnees, ...m.donnees } };
    else F.push(m);
  }
  return F;
}

// ───────────── Tout seul ─────────────

/** Vrai si le montant lu est sûr : saisi, électronique, IA sûre d'elle, ou texte d'un PDF. */
export const montantSur = (p: Piece): boolean =>
  payable(p) && (p.fiable === true || p.par === LU_PAR.pdf);

/**
 * Facture jointe depuis un de ses paiements, plus petit que le montant lu :
 * les autres paiements qui complètent exactement le total, s'il n'y a pas de
 * doute ; sinon ce seul paiement, et le reste est à trouver. `null` si la
 * règle de la v1 convient (le montant payé fait foi).
 */
export function paiementsDepuis(d: Dossier, p: Piece, b: LigneBanque): LigneBanque[] | null {
  const reste = r2(num(p.ttc) - paye(b));
  if (!montantSur(p) || p.achatId || reste <= 0 || presque(num(p.ttc), paye(b))) return null;
  const autres = paiementsExacts(
    libres(d, new Set([b.id, ...decoches(p)])),
    { du: reste, texte: texteDe(p), date: p.date },
    1,
  );
  return [b, ...(autres ?? [])];
}

/**
 * Relie les paiements que la banque dit rattachés à cette facture (Qonto le
 * fait quand on les y rapproche). Rien s'il n'y en a pas au moins deux de
 * libres, ou si plusieurs paiements sont déjà reliés : ton choix est gardé.
 */
export function relierPaiementsSignales(
  d: Dossier,
  p: Piece,
  ids: readonly string[],
): ResultatSaisie | null {
  const { lignes } = reglementPiece(d, p);
  if (!payable(p) || lignes.length > 1) return null;
  const refuses = decoches(p, achatDe(d, p));
  const possibles = new Set(
    paiementsPossiblesPiece(d, p).flatMap((b) => (refuses.includes(b.id) ? [] : [b.id])),
  );
  const voulus = [...new Set([...lignes.map((b) => b.id), ...ids])].filter((id) =>
    possibles.has(id),
  );
  return voulus.length > 1 ? relierPaiementsPiece(d, p, voulus) : null;
}

/**
 * Relie tout seul ce qui tombe juste : les factures payées en plusieurs fois,
 * puis le paiement qui solde un achat payé en partie.
 */
export function relierPlusieursPaiements(d: Dossier): {
  modifications: Modification[];
  reliees: number;
} {
  const pris = new Set<string>();
  const modifications: Modification[] = [];
  let reliees = 0;
  const garder = (R: ResultatSaisie, L: readonly LigneBanque[]): void => {
    if (!R.ok) return;
    modifications.push(...R.modifications);
    L.forEach((b) => pris.add(b.id));
    reliees++;
  };
  for (const p of d.pieces) {
    const L = paiementsMultiples(d, p, pris);
    if (!L) continue;
    garder(
      relierPaiementsPiece(
        d,
        p,
        L.map((b) => b.id),
      ),
      L,
    );
  }
  for (const a of d.achats) {
    // le reste d'un avoir n'est pas une dépense, une note de frais n'est pas payée au fournisseur
    if (a.avoir || a.avance) continue;
    const R = reglementAchat(d, a);
    if (!R.lignes.length || R.ecart <= 0) continue;
    const p = d.pieces.find((x) => x.achatId === a.id);
    const L = paiementsExacts(
      libres(d, new Set([...pris, ...decoches(a, p)])),
      {
        du: R.ecart,
        texte: [a.fournisseur, p && texteDe(p)].filter(Boolean).join(' '),
        date: a.date,
      },
      1,
    );
    if (!L) continue;
    const ids = [...R.lignes, ...L].map((b) => b.id);
    garder(p ? relierPaiementsPiece(d, p, ids) : relierPaiementsAchat(d, a, ids), L);
  }
  return { modifications, reliees };
}
