/**
 * Dépôt et lecture d'un justificatif, de bout en bout (`05-justificatifs` de
 * la v1) : facture électronique, sinon texte du PDF, sinon OCR, puis IA si
 * elle est configurée et que la lecture par règles ne suffit pas.
 *
 * Le moteur ne lit aucun fichier lui-même : l'application lui donne les
 * outils (lecture du fichier, texte du PDF, OCR, IA).
 */
import { etatAvoir, etatHorsBanque } from './avoirs';
import {
  ERREUR_LECTURE,
  LU_PAR,
  estPdf,
  estXml,
  fromEInvoice,
  mimeJustificatif,
  parseEInvoice,
  pieceDepuisIa,
  pieceDepuisTexte,
  type LecturePiece,
  type ReponseIa,
} from './lecture';
import { frDate } from './dates';
import {
  modifier,
  remplacer,
  supprimer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { estAvoir, facturesAnnulees, payeParPersonne, sansPaiementAttendu } from './nature-piece';
import { num, r2, type Nombre } from './nombres';
import {
  etiquetteReglement,
  paiementsDepuis,
  paiementsMultiples,
  reglementPiece,
  relierPaiementsPiece,
} from './paiements-facture';
import { SHORT, classementBanque } from './plan-comptable';
import {
  attachPiece,
  justifResume,
  matchBank,
  matchBankTous,
  messagesDepot,
  piecesTriees,
  suggestPayments,
  type ControleDetaille,
  type PaiementCandidat,
} from './rapprochement';
import type { Etiquette } from './social';
import { eur } from './texte';
import type { Achat, Dossier, Facture, LigneBanque, Piece } from './types';
import { achatDePiece, ventilerAchat } from './tva-achats';
import type { LigneVentilee } from './ventilation';

/** Ce que l'application fournit pour lire un fichier. */
export interface OutilsLecture {
  /** Le fichier lu comme du texte (pour une facture XML). */
  texteFichier(): Promise<string>;
  /** La facture XML cachée dans le PDF (pièce jointe ou bloc du fichier), ou `null`. */
  xmlDuPdf(): Promise<string | null>;
  /** Le texte des premières pages du PDF (vide pour un scan). */
  textePdf(): Promise<string>;
  /** Le texte lu par l'OCR. En cas d'échec, lève une erreur dont le message sera affiché. */
  ocr(): Promise<string>;
  /**
   * La lecture par l'IA, seulement si elle est configurée. En cas d'échec,
   * lève une erreur dont le message sera affiché.
   */
  ia?: () => Promise<ReponseIa>;
}

const messageDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Lit le texte d'un PDF ou d'une photo, avec l'OCR si le PDF n'a pas de texte. */
export async function readPieceText(
  p: Pick<Piece, 'mime' | 'name'>,
  outils: Pick<OutilsLecture, 'textePdf' | 'ocr'>,
): Promise<LecturePiece> {
  const isPdf = estPdf(p);
  let txt = '';
  let how: string = LU_PAR.pdf;
  try {
    if (isPdf) txt = await outils.textePdf();
  } catch {
    // PDF illisible : on passe à l'OCR
  }
  if (!txt.trim()) {
    try {
      txt = await outils.ocr();
      how = isPdf ? LU_PAR.scan : LU_PAR.photo;
    } catch (e) {
      return { status: 'a_saisir', err: ERREUR_LECTURE.ocr(messageDe(e)) };
    }
  }
  return pieceDepuisTexte(txt, how);
}

/**
 * Lit un justificatif et rend les champs à enregistrer dans sa fiche.
 *
 * L'IA n'est appelée que si la lecture par règles n'a pas trouvé le montant,
 * ou si aucun paiement de la banque ne correspond à ce qu'elle a lu.
 */
export async function readPiece(
  d: Dossier,
  p: Piece,
  outils: OutilsLecture,
): Promise<LecturePiece> {
  if (estXml(p)) {
    try {
      const e = parseEInvoice(await outils.texteFichier(), d.cfg.siret);
      if (e) return fromEInvoice(e, LU_PAR.xml(e.format));
    } catch {
      // fichier illisible : on le dit ci-dessous
    }
    return { status: 'a_saisir', err: ERREUR_LECTURE.xml };
  }
  if (estPdf(p)) {
    try {
      const x = await outils.xmlDuPdf();
      const e = x ? parseEInvoice(x, d.cfg.siret) : null;
      if (e) return fromEInvoice(e, LU_PAR.facturX);
    } catch {
      // pas de facture électronique dans ce PDF : on lit son texte
    }
  }
  const r = await readPieceText(p, outils);
  if (outils.ia && (r.status !== 'lue' || !matchBank(d, { ...p, ...r }))) {
    let a: LecturePiece;
    try {
      a = pieceDepuisIa(await outils.ia());
    } catch (e) {
      a = { err: messageDe(e) };
    }
    if (!a.err) return a;
    if (r.status !== 'lue') r.err = r.err + ' · IA : ' + a.err;
  }
  return r;
}

/** La fiche d'un justificatif qu'on vient de déposer, avant sa lecture. */
export const nouvellePiece = (
  fichier: { id: string; nom: string; type: string },
  aujourdhui: string,
  bankId?: string | null,
): Omit<Piece, 'id'> => ({
  fileId: fichier.id,
  name: fichier.nom,
  mime: mimeJustificatif(fichier.type, fichier.nom),
  ajoute: aujourdhui,
  status: 'a_lire',
  bankId: bankId || null,
});

/** Ce qui remplace la lecture quand le document est illisible. */
const MONTANT_TAPE = 'montant tapé au dépôt';

/**
 * La lecture d'un document envoyé par un lien : ce qui n'a pas pu être lu est
 * complété par ce que la personne a tapé (v2). Sans date lue, celle du dépôt
 * évite de le rattacher à un vieux paiement du même montant.
 */
export function avecDepot(p: Piece, r: LecturePiece): LecturePiece {
  if (!p.depot || r.status === 'lue') return r;
  return {
    ...r,
    status: 'lue',
    err: '',
    sens: r.sens || 'achat',
    ttc: r2(num(p.depot.ttc)),
    date: r.date || p.ajoute || '',
    par: MONTANT_TAPE,
    fiable: false,
  };
}

/**
 * Après la lecture d'un justificatif déposé, le paiement auquel le rattacher :
 * celui depuis lequel il a été déposé, sinon celui que l'IA a reconnu (s'il
 * n'a pas déjà de justificatif), sinon celui retrouvé par le rapprochement.
 *
 * @param p la fiche du justificatif, lecture comprise
 */
export function paiementApresLecture(
  d: Dossier,
  p: Piece,
  bankId?: string | null,
): LigneBanque | null {
  if (bankId) return d.banque.find((x) => x.id === bankId) ?? null;
  if (payeParPersonne(p)) return null;
  const iaB = p.iaPaiement ? d.banque.find((x) => x.id === p.iaPaiement && !x.justif) : null;
  return iaB || matchBank(d, p);
}

/**
 * Anciens justificatifs à relire une fois avec la lecture actuelle (30 au
 * plus) : ceux qui n'ont ni paiement ni texte gardé.
 */
export const piecesARelire = (d: Dossier): Piece[] =>
  d.pieces
    .filter((p) => !p.bankId && p.sens !== 'vente' && p.texte == null && p.fileId)
    .slice(0, 30);

/** Message affiché après la relecture des anciens justificatifs. */
export const messageRelues = (n: number): string => {
  const s = n > 1 ? 's' : '';
  return `${n} ancienne${s} facture${s} relue${s} avec la nouvelle lecture`;
};

// ───────────── Écran Justificatifs ─────────────

/** La phrase d'en-tête : comment les documents sont lus, et combien sont en cours de lecture. */
export function phraseLecture(o: { serveur: boolean; ia: boolean; enCours: number }): string {
  const st = o.serveur
    ? 'Les PDF et les photos sont lus automatiquement par ton serveur (montant, TVA, date, fournisseur) puis rattachés à ta banque.' +
      (o.ia
        ? " Quand la lecture classique échoue, l'IA (Claude) prend le relais et compare avec tes paiements."
        : '') +
      ' Vérifie les montants marqués « à vérifier ».'
    : 'Les PDF sont lus automatiquement et rattachés à ta banque. Pour une photo ou un PDF scanné, tape juste le montant.';
  return st + (o.enCours > 0 ? ' · ' + o.enCours + ' en cours de lecture…' : '');
}

export interface LignePiece {
  p: Piece;
  /** « lu par … » et « à vérifier » si la lecture n'est pas sûre (vide si inconnu). */
  lecture: string;
  /** Lecture en cours ou à compléter ; `null` quand le document est lu. */
  etat: Etiquette | null;
  /** Fournisseur et numéro de facture, quand le document est lu. */
  fournisseur: string;
  numero: string;
  date: string;
  ttc: string;
  tva: string;
  /** Le paiement auquel le document est rattaché. */
  paiement: LigneBanque | undefined;
  /** Paiements proposés quand il n'est pas rattaché (8 au plus). */
  candidats: { id: string; texte: string }[];
  /** Étiquette du paiement ; `null` quand une liste de paiements est proposée. */
  etiquette: Etiquette | null;
  /** À la place de l'étiquette pour une facture payée en plusieurs fois ou en partie (v2). */
  reglement: Etiquette | null;
  achatCree: boolean;
  /** Le bouton de correction : « Taper le montant » (mis en avant) ou « Corriger ». */
  corriger: string;
  aSaisir: boolean;
  /** Boutons « Créer l'achat » et « Relire ». */
  creerAchat: boolean;
  relire: boolean;
  /** C'est un avoir, ou un document réglé sans dépense en banque : pas de paiement à chercher (v2). */
  avoir: boolean;
  horsBanque: boolean;
}

export interface EcranPieces {
  /** Part des dépenses justifiées, en %. */
  pct: number;
  resume: string;
  /** Ce qui ne concorde pas (vide : tout concorde). */
  controles: ControleDetaille[];
  /** Dépenses sans facture, les plus grosses d'abord (200 au plus). */
  manquantes: { b: LigneBanque; classement: string }[];
  /** Vrai s'il y en a plus de 200. */
  manquantesCoupees: boolean;
  pieces: LignePiece[];
}

export const textesPieces = {
  toutConcorde: 'Tout concorde : rien à signaler.',
  coupees: 'Les 200 plus grosses sont affichées.',
  aucuneManquante: {
    titre: 'Aucune facture ne manque',
    texte: "Toutes les dépenses de l'année ont leur justificatif.",
  },
  aucunePiece: {
    titre: 'Aucune facture déposée',
    texte:
      "Dépose tes factures d'achat : elles seront lues et rattachées à ta banque automatiquement.",
  },
  rattacherA: 'Rattacher à…',
  aucunPaiement:
    'Aucun paiement sans facture ne correspond. Choisis une autre date ci-dessus, ou tape le montant.',
  memePeriode: 'même période',
  repris: 'Fournisseur, date et montant repris du paiement. Vérifie la TVA puis enregistre.',
  rattachee: 'Facture rattachée',
  achatCree: 'Achat créé avec sa facture',
  retire: 'Document retiré',
  confirmer: 'Confirmer',
  iaLit: "L'IA lit le document…",
} as const;

/** L'étiquette d'une facture payée en plusieurs fois, ou en partie (`null` : un seul paiement, juste). */
function reglee(d: Dossier, p: Piece): Etiquette | null {
  const R = reglementPiece(d, p);
  return R.lignes.length > 1 || (p.achatId && R.ecart > 0) ? etiquetteReglement(R) : null;
}

/** L'onglet Justificatifs : ce qui manque, ce qui ne concorde pas, et les documents déposés. */
export function ecranPieces(d: Dossier, y: number, aujourdhui: string): EcranPieces {
  const R = justifResume(d, y, aujourdhui);
  const annulees = facturesAnnulees(d);
  return {
    pct: R.pct,
    resume: R.texte,
    controles: R.K.C,
    manquantes: R.manquantes.slice(0, 200).map((b) => ({ b, classement: classementBanque(d, b) })),
    manquantesCoupees: R.manquantes.length > 200,
    pieces: piecesTriees(d).map((p): LignePiece => {
      const b = p.bankId ? d.banque.find((x) => x.id === p.bankId) : undefined;
      const cand =
        !b && p.sens !== 'vente' ? (matchBankTous(d, p) || []).slice(0, 8).map((c) => c.b) : [];
      const aSaisir = p.status === 'a_saisir';
      // un avoir pris pour une facture et déjà relié à une dépense reste comme il est
      const avoir =
        p.status === 'lue' &&
        estAvoir(p) &&
        (!b || d.achats.some((a) => a.id === p.achatId && !!a.avoir));
      return {
        p,
        lecture: p.par
          ? (p.par === MONTANT_TAPE ? p.par : 'lu par ' + p.par) +
            (p.fiable === false ? ' · à vérifier' : '')
          : '',
        etat:
          p.status === 'a_lire'
            ? { niveau: 'neutre', texte: 'Lecture…' }
            : p.status === 'erreur' || aSaisir
              ? { niveau: 'alerte', texte: p.err || 'À compléter' }
              : null,
        fournisseur: String(p.fournisseur ?? ''),
        numero: p.numero ? 'n° ' + p.numero : '',
        date: frDate(p.date),
        ttc: p.ttc == null ? '—' : eur(p.ttc),
        tva: p.tva ? eur(p.tva) : '—',
        paiement: b,
        candidats: cand.map((x) => ({
          id: x.id,
          texte: frDate(x.date) + ' · ' + String(x.libelle).slice(0, 28),
        })),
        etiquette: avoir
          ? etatAvoir(d, p)
          : b
            ? {
                niveau: 'ok',
                texte: frDate(b.date) + ' · ' + String(b.libelle).slice(0, 24),
              }
            : cand.length
              ? null
              : p.sens === 'vente'
                ? { niveau: 'neutre', texte: 'Facture de vente' }
                : (etatHorsBanque(d, p) ?? { niveau: 'alerte', texte: 'Non trouvé' }),
        reglement: b && !estAvoir(p) ? reglee(d, p) : null,
        achatCree: !!p.achatId,
        corriger: aSaisir ? 'Taper le montant' : 'Corriger',
        aSaisir,
        creerAchat:
          p.status === 'lue' &&
          !p.achatId &&
          p.sens !== 'vente' &&
          !payeParPersonne(p) &&
          !estAvoir(p) &&
          !annulees.has(p.id),
        relire: p.status !== 'a_lire',
        avoir,
        horsBanque: !b && sansPaiementAttendu(d, p),
      };
    }),
  };
}

// ───────────── Corriger un justificatif ─────────────

/** Ce qu'il faut enregistrer pour rattacher un justificatif à un paiement. */
export function modificationsRattachement(p: Piece, b: LigneBanque): Modification[] {
  const R = attachPiece(p, b);
  return [modifier('pieces', p.id, R.piece), modifier('banque', b.id, R.banque)];
}

/**
 * Rattache une facture qu'on vient de lire à ce qui la paie. Un paiement du bon
 * montant suit la règle de la v1. Sinon, des paiements du fournisseur qui font
 * exactement le total sont reliés ensemble ; et une facture jointe depuis un
 * paiement plus petit garde son montant, pour qu'on voie ce qui manque.
 *
 * @param b le paiement retrouvé ou désigné, s'il y en a un
 * @param designe vrai si c'est toi qui as désigné ce paiement
 * @returns `null` si aucun paiement ne correspond ; un message seulement s'il n'est pas celui de la v1
 */
export function rattachementApresLecture(
  d: Dossier,
  p: Piece,
  b: LigneBanque | null | undefined,
  designe: boolean,
): { modifications: Modification[]; lignes: LigneBanque[]; message: string } | null {
  const exact = !!b && !!p.ttc && Math.abs(-num(b.montant) - num(p.ttc)) < 0.011;
  if (!exact) {
    const suite = b ? paiementsDepuis(d, p, b) : null;
    const L =
      suite && (designe || suite.length > 1) ? suite : designe ? null : paiementsMultiples(d, p);
    const R =
      L &&
      relierPaiementsPiece(
        d,
        p,
        L.map((x) => x.id),
      );
    if (L && R?.ok) return { modifications: R.modifications, lignes: L, message: R.message ?? '' };
  }
  return b ? { modifications: modificationsRattachement(p, b), lignes: [b], message: '' } : null;
}

/** Rattache un justificatif au paiement choisi dans la liste. */
export const rattacherPiece = (p: Piece, b: LigneBanque): ResultatSaisie => ({
  ok: true,
  modifications: modificationsRattachement(p, b),
  message: textesPieces.rattachee,
});

/** En tête de la fenêtre de correction : rappel si aucun texte n'a été lu. */
export const rappelSansTexte = (p: Piece): string =>
  p.texte ? '' : ' · aucun texte lu sur ce document';

/**
 * Les paiements proposés dans la fenêtre de correction, d'après ce qui est
 * déjà tapé (montant, TVA, date) et la date qu'on veut regarder.
 */
export function paiementsProposes(
  d: Dossier,
  p: Piece,
  saisie: { ttc: string; tva: string; date: string },
  dateVue: string,
): { c: PaiementCandidat; raison: string }[] {
  return suggestPayments(
    d,
    {
      ...p,
      ttc: saisie.ttc.trim() ? num(saisie.ttc) : p.ttc,
      tva: saisie.tva.trim() ? num(saisie.tva) : p.tva,
      date: saisie.date || p.date,
    },
    dateVue && dateVue !== p.date ? dateVue : null,
  ).map((c) => ({ c, raison: c.why.join(' · ') || textesPieces.memePeriode }));
}

export interface SaisiePiece {
  fournisseur: string;
  numero: string;
  date: string;
  categorie: string;
  ht: Nombre;
  tva: Nombre;
  /** Vide : montant inconnu. */
  ttc: string;
  /** achat, avoir, vente ou autre. */
  sens: string;
}

/**
 * Enregistre la correction d'un justificatif, puis le rattache au paiement
 * choisi, ou à celui que le rapprochement retrouve.
 *
 * @param choisi identifiant du paiement désigné (« C'est celui-là »), s'il y en a un
 */
export function enregistrerPiece(
  d: Dossier,
  p: Piece,
  s: SaisiePiece,
  choisi?: string | null,
): ResultatSaisie {
  const u: Partial<Piece> = {
    status: 'lue',
    err: '',
    fournisseur: s.fournisseur.trim(),
    numero: s.numero.trim(),
    date: s.date,
    categorie: s.categorie,
    ht: num(s.ht),
    tva: num(s.tva),
    ttc: s.ttc.trim() === '' ? null : num(s.ttc),
    sens: s.sens,
    // ta réponse passe avant ce qui est écrit sur le document (v2)
    ...(s.sens === 'achat' && estAvoir({ ...p, sens: 'achat' }) ? { pasAvoir: true } : {}),
    fiable: true,
    par: p.par || 'toi',
  };
  const modifications: Modification[] = [modifier('pieces', p.id, u)];
  const np: Piece = { ...p, ...u };
  if (np.bankId || estAvoir(np)) return { ok: true, modifications, message: 'Enregistré' };
  const b = choisi ? d.banque.find((x) => x.id === choisi) : matchBank(d, np);
  const R = rattachementApresLecture(d, np, b, !!choisi);
  if (!R) return { ok: true, modifications, message: messagesDepot.sansPaiement };
  modifications.push(...R.modifications);
  return {
    ok: true,
    modifications,
    message:
      R.message || messagesDepot.rattachee(frDate(R.lignes[0]?.date), String(R.lignes[0]?.libelle)),
  };
}

/**
 * Après « Lire avec l'IA » dans la fenêtre de correction : les champs à
 * remplir, le justificatif enrichi du texte lu, et le paiement que l'IA a reconnu.
 */
export function apresLectureIa(
  d: Dossier,
  p: Piece,
  a: LecturePiece,
): {
  champs: Partial<
    Record<'fournisseur' | 'numero' | 'date' | 'ttc' | 'tva' | 'ht' | 'categorie', string>
  >;
  piece: Piece;
  choisi: string | null;
  /** Date à regarder dans les paiements (celle du paiement reconnu). */
  dateVue: string | null;
  message: string;
} {
  const champs: ReturnType<typeof apresLectureIa>['champs'] = {};

  const virgule = (v: unknown): string => String(v).replace('.', ',');
  if (a.fournisseur) champs.fournisseur = a.fournisseur;
  if (a.numero) champs.numero = a.numero;
  if (a.date) champs.date = a.date;
  if (a.ttc != null) champs.ttc = virgule(a.ttc);
  if (a.tva != null) champs.tva = virgule(a.tva);
  if (a.ht != null) champs.ht = virgule(a.ht);
  if (a.categorie) champs.categorie = SHORT.includes(a.categorie) ? a.categorie : '';
  const b = a.iaPaiement ? d.banque.find((x) => x.id === a.iaPaiement) : undefined;
  return {
    champs,
    piece: {
      ...p,
      texte: (p.texte || '') + ' ' + String(a.texte),
      montants: [...(p.montants || []), ...(a.montants || [])],
    },
    choisi: a.iaPaiement || null,
    dateVue: b && b.date ? b.date : null,
    message: a.iaPaiement
      ? "L'IA a trouvé le paiement correspondant : vérifie et enregistre"
      : "L'IA a lu le document, choisis le paiement",
  };
}

// ───────────── Relire, retirer, créer l'achat, déposer ─────────────

/**
 * Après la relecture d'un justificatif : la nouvelle lecture est enregistrée,
 * et s'il n'avait pas de paiement il est rattaché à celui que l'IA a reconnu
 * ou que le rapprochement retrouve.
 */
export function apresRelecture(d: Dossier, p: Piece, r: LecturePiece): ResultatSaisie {
  r = avecDepot(p, r);
  const modifications: Modification[] = [modifier('pieces', p.id, r)];
  const np: Piece = { ...p, ...r };
  let message = r.status === 'lue' ? 'Document relu' : String(r.err);
  if (!p.bankId && !payeParPersonne(p)) {
    const b =
      (r.iaPaiement && d.banque.find((x) => x.id === r.iaPaiement && !x.justif)) ||
      matchBank(d, np);
    const R = rattachementApresLecture(d, np, b, false);
    if (R) {
      modifications.push(...R.modifications);
      message = R.message
        ? 'Document relu · ' + R.message
        : 'Document relu et rattaché au paiement du ' + frDate(R.lignes[0]?.date);
    } else message += ' · aucun paiement correspondant trouvé';
  }
  return { ok: true, modifications, message };
}

/** Retire un justificatif : le paiement qui le portait redevient sans facture. */
export function retirerPiece(d: Dossier, p: Piece): ResultatSaisie {
  const modifications: Modification[] = [];
  for (const b of reglementPiece(d, p).lignes) {
    if (b.justif?.pieceId === p.id) modifications.push(modifier('banque', b.id, { justif: null }));
  }
  modifications.push(supprimer('pieces', p.id));
  return { ok: true, modifications, message: textesPieces.retire };
}

/** Crée l'achat d'un justificatif lu (rien à enregistrer s'il existe déjà). */
export function creerAchatDePiece(d: Dossier, p: Piece, aujourdhui: string): ResultatSaisie {
  const A = achatDePiece(d, p, aujourdhui);
  const modifications: Modification[] = [];
  if (A) {
    modifications.push(remplacer('achats', A.id, A.achat), modifier('pieces', p.id, A.piece));
    if (A.banque) modifications.push(modifier('banque', A.banque.id, { lien: A.banque.lien }));
  }
  return { ok: true, modifications, message: textesPieces.achatCree };
}

/** Ce qu'on ventile quand on ventile un justificatif. */
export type CibleVentilation =
  | { genre: 'vente'; facture: Facture }
  | { genre: 'achat'; achat: Achat; nouveau: boolean }
  | { genre: 'banque'; banque: LigneBanque };

/**
 * Où se range la ventilation d'un justificatif : dans l'achat créé à partir de
 * lui, sinon dans le paiement auquel il est rattaché, sinon dans l'achat qu'on
 * va créer. `null` s'il n'y a rien à ventiler (montant inconnu, autre document).
 */
export function cibleVentilation(
  d: Dossier,
  p: Piece,
  aujourdhui: string,
): CibleVentilation | null {
  const achat = d.achats.find((a) => a.id === p.achatId);
  if (achat) return { genre: 'achat', achat, nouveau: false };
  const banque = d.banque.find((b) => b.id === p.bankId);
  if (banque) {
    const { lien } = banque;
    if (lien?.type === 'buy') {
      const relie = d.achats.find((a) => a.id === lien.id);
      return relie ? { genre: 'achat', achat: relie, nouveau: false } : null;
    }
    if (lien?.type === 'inv') {
      const facture = d.factures.find((f) => f.id === lien.id);
      return facture ? { genre: 'vente', facture } : null;
    }
    return { genre: 'banque', banque };
  }
  if (p.sens === 'vente' || p.sens === 'autre' || estAvoir(p) || !num(p.ttc)) return null;
  const A = achatDePiece(d, p, aujourdhui);
  return A ? { genre: 'achat', achat: { id: A.id, ...A.achat }, nouveau: true } : null;
}

/** Crée l'achat d'un justificatif avec sa ventilation, en une fois. */
export function creerAchatVentile(
  d: Dossier,
  p: Piece,
  aujourdhui: string,
  L: readonly LigneVentilee[],
): ResultatSaisie {
  const r = creerAchatDePiece(d, p, aujourdhui);
  if (!r.ok) return r;
  const modifications: Modification[] = [];
  for (const m of r.modifications) {
    if (m.op !== 'remplacer' || m.collection !== 'achats') {
      modifications.push(m);
      continue;
    }
    const v = ventilerAchat(d, { ...(m.donnees as Achat), id: m.id }, L);
    if (!v.ok) return v;
    const [ajout] = v.modifications;
    modifications.push(
      ajout?.op === 'modifier' ? { ...m, donnees: { ...m.donnees, ...ajout.donnees } } : m,
    );
  }
  return { ...r, modifications };
}

/**
 * Après la lecture d'un justificatif qu'on vient de déposer : la lecture est
 * enregistrée, puis le document est rattaché à son paiement (celui depuis
 * lequel il a été déposé, celui que l'IA a reconnu, ou celui du rapprochement).
 *
 * @param p la fiche créée au dépôt (`nouvellePiece`, avec son identifiant)
 */
export function apresDepot(
  d: Dossier,
  p: Piece,
  r: LecturePiece,
  bankId?: string | null,
): { modifications: Modification[]; lue: boolean; rattachee: boolean } {
  const lu = avecDepot(p, r);
  const np: Piece = { ...p, ...lu };
  const modifications: Modification[] = [modifier('pieces', p.id, lu)];
  // un avoir n'est payé par aucune dépense : son remboursement se confirme à la main (v2)
  const paiement = estAvoir(np) && !bankId ? null : paiementApresLecture(d, np, bankId);
  const R = rattachementApresLecture(d, np, paiement, !!bankId);
  if (R) modifications.push(...R.modifications);
  return { modifications, lue: lu.status === 'lue', rattachee: !!R };
}
