/**
 * Un avoir reçu d'un fournisseur (nouveau, absent de la v1) : retrouver le
 * remboursement arrivé en banque, ou la facture qu'il annule.
 *
 * En comptabilité, un avoir est un achat en moins : la charge baisse, et la TVA
 * déduite aussi. Le client « est tenu […] d'atténuer le montant de cette
 * déduction à concurrence de la taxe figurant sur la note d'avoir »
 * (BOI-TVA-DED-40-10-20, § 80,
 * https://bofip.impots.gouv.fr/bofip/1100-PGP.html/identifiant=BOI-TVA-DED-40-10-20-20170405).
 */
import { frDate } from './dates';
import {
  achatSansPaiement,
  ecartAchat,
  motsDuNom,
  noterPaiements,
  paiementsAchat,
  suiteAvoir,
} from './liens-paiements';
import {
  modifier,
  remplacer,
  supprimer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import {
  estAvoir,
  factureAnnuleePar,
  facturesAnnulees,
  fraisAValider,
  tvaLue,
} from './nature-piece';
import { num, r2 } from './nombres';
import { paye, presque, recu, type PaiementPropose } from './paiements';
import { compteDe, sansVentilation } from './plan-comptable';
import { daysBetween, pieceToAchat } from './rapprochement';
import type { Etiquette } from './social';
import { cleTiers, eur, normTxt } from './texte';
import { buyT } from './totaux';
import { bankTva, recuperationBanque } from './tva';
import { achatDePiece, avecMontants, recuperationAchat } from './tva-achats';
import type { Achat, Dossier, LigneBanque, Piece } from './types';
import { proposerCompteAchat, ventilationAchat } from './ventilation';

export const messagesAvoirs = {
  montant: "Tape d'abord le montant TTC de l'avoir",
  pris: 'Ce virement est déjà relié à autre chose',
  facture: 'Cette facture ne peut plus être annulée par cet avoir',
  facturier: 'C’est noté : ce document est une facture',
  avoir: 'C’est noté : ce document est un avoir',
  annulee: 'La facture et son avoir s’annulent : il n’y a plus rien à payer',
  delie: 'Lien retiré : l’avoir est à relier',
  attendu: 'Avoir enregistré · le remboursement est encore attendu',
} as const;

const jours = (n: number): string => `${n} jour${n > 1 ? 's' : ''}`;

/** Les montants d'un avoir, toujours positifs : selon les documents, ils sont écrits avec un moins. */
export function montantsAvoir(p: Piece): { ht: number; tva: number; ttc: number } {
  const ttc = r2(Math.abs(num(p.ttc)));
  const tva = Math.min(ttc, r2(Math.abs(tvaLue(p))));
  return { ttc, tva, ht: r2(ttc - tva) };
}

const achatDe = (d: Dossier, p: Piece): Achat | undefined =>
  p.achatId ? d.achats.find((a) => a.id === p.achatId) : undefined;

// ───────────── L'argent revenu sur le compte ─────────────

const NOM = 'nom du fournisseur';

/** L'argent reçu qui n'est pas déjà le paiement d'une facture. */
export const remboursementsPossibles = (d: Dossier, p: Piece): LigneBanque[] =>
  d.banque.filter(
    (b) =>
      num(b.montant) > 0 &&
      (!b.lien || b.lien.type === 'other' || (b.lien.type === 'buy' && b.lien.id === p.achatId)) &&
      (!b.justif || b.justif.pieceId === p.id),
  );

/** Un virement qui peut être le remboursement, et s'il est à conseiller. */
export interface RemboursementPropose extends PaiementPropose {
  conseille: boolean;
}

/**
 * Les virements reçus qui peuvent rembourser cet avoir, le meilleur en premier.
 * Il n'est conseillé que s'il a le nom du fournisseur et le même montant, à peu
 * près ; ou le même montant seul, si rien ne dit d'où il vient et qu'il est encore
 * à classer (un virement classé en vente est sans doute celui d'un client).
 */
export function proposerRemboursements(d: Dossier, p: Piece): RemboursementPropose[] {
  const { ttc } = montantsAvoir(p);
  if (!ttc) return [];
  const loin = (b: LigneBanque): number => (p.date ? Math.abs(daysBetween(b.date, p.date)) : 0);
  const L = noterPaiements(remboursementsPossibles(d, p), {
    du: ttc,
    nom: p.fournisseur,
    date: p.date,
    montant: recu,
    raisonNom: NOM,
    enRetard: true,
  })
    .map((x) => {
      if (!p.date) return x;
      const n = Math.round(daysBetween(x.b.date, p.date));
      return {
        ...x,
        raisons: [
          ...x.raisons,
          n === 0 ? 'le même jour' : `${jours(Math.abs(n))} ${n > 0 ? 'après' : 'avant'}`,
        ],
      };
    })
    .sort((a, b) => b.note - a.note || loin(a.b) - loin(b.b));
  return L.map((x, i) => ({
    ...x,
    conseille: i === 0 && x.note >= (x.raisons.includes(NOM) || !x.b.lien ? 100 : Infinity),
  }));
}

// ───────────── La facture qu'il annule ─────────────

/** Une facture reçue que l'avoir peut annuler, ou réduire. */
export interface FactureAnnulable {
  /** Un justificatif pas encore passé en achat, ou un achat. */
  genre: 'piece' | 'achat';
  id: string;
  titre: string;
  date: string;
  ttc: number;
  /** Ce qui reste à payer avant cet avoir. */
  reste: number;
  /** Vrai si trop est déjà payé pour cet avoir : le fournisseur devra rendre de l'argent. */
  payee: boolean;
  raisons: string[];
  conseille: boolean;
}

/** Ce qui est déjà payé d'un achat. */
const reglementDe = (d: Dossier, a: Achat): number =>
  r2(paiementsAchat(d, a).reduce((s, b) => s + paye(b), 0));

/**
 * Vrai si ce numéro de facture est écrit dans le texte. Un numéro fait seulement
 * de chiffres doit suivre « facture » ou « n° » : sinon un montant suffirait.
 */
function citeLeNumero(texte: string, numero: string | undefined): boolean {
  const morceaux = cleTiers(numero).split(' ').filter(Boolean);
  const cle = morceaux.join('');
  if (cle.length < 3 || !/\d/.test(cle)) return false;
  const avant = /^\d+$/.test(cle)
    ? '(?:facture|n ?[°º]|\\bno|numero|\\bref[a-z]*)[^a-z0-9]{0,4}'
    : '(?:^|[^a-z0-9])';
  return new RegExp(`${avant}${morceaux.join('[^a-z0-9]*')}(?![a-z0-9])`).test(texte);
}

/** Ce que les autres avoirs retirent déjà à chaque achat, remboursés ou non. */
function dejaRetire(d: Dossier, p: Piece): ReadonlyMap<string, number> {
  const M = new Map<string, number>();
  for (const a of d.achats)
    if (a.avoir && a.avoirDe && a.id !== p.achatId)
      M.set(a.avoirDe, r2((M.get(a.avoirDe) ?? 0) - buyT(a).paye));
  return M;
}

/**
 * Les factures que l'avoir peut annuler, la plus probable en premier : celles
 * qu'il cite et celles du même fournisseur, ou `toutes` pour chercher à la main.
 */
export function facturesAnnulables(d: Dossier, p: Piece, toutes = false): FactureAnnulable[] {
  const { ttc } = montantsAvoir(p);
  if (!ttc) return [];
  const texte = normTxt([p.texte, p.description].join(' '));
  const numeroAvoir = cleTiers(p.numero);
  const noms = motsDuNom(p.fournisseur);
  const deja = facturesAnnulees(d);
  const retires = dejaRetire(d, p);
  const noter = (
    o: Omit<FactureAnnulable, 'raisons' | 'conseille'>,
    fournisseur: string | undefined,
    numero: string | undefined,
    /** Ce que l'avoir peut encore retirer de la facture. */
    annulable: number,
  ): (FactureAnnulable & { note: number }) | [] => {
    const cite = citeLeNumero(texte, numero) || (!!numeroAvoir && cleTiers(numero) === numeroAvoir);
    const mots = motsDuNom(fournisseur);
    const meme = noms.length > 0 && noms.some((m) => mots.includes(m));
    const exact = Math.abs(o.ttc - ttc) < 0.011;
    // une facture plus petite que l'avoir, ou émise après lui, n'est pas celle qu'il annule
    if (annulable < ttc - 0.011 || (p.date && o.date && o.date > p.date)) return [];
    if (!cite && !meme && !toutes) return [];
    const raisons = [
      ...(cite ? ['citée sur l’avoir'] : []),
      ...(exact ? ['même montant'] : []),
      ...(meme ? ['même fournisseur'] : []),
    ];
    const note = (cite ? 100 : 0) + (exact ? 60 : 0) + (meme ? 40 : 0) + (o.payee ? 0 : 10);
    return { ...o, raisons, conseille: note >= 100, note };
  };
  const L = [
    ...d.pieces
      .filter(
        (x) =>
          x.id !== p.id &&
          x.status === 'lue' &&
          x.sens !== 'vente' &&
          x.sens !== 'autre' &&
          !estAvoir(x) &&
          !deja.has(x.id) &&
          !achatDe(d, x),
      )
      .flatMap((x) =>
        noter(
          {
            genre: 'piece',
            id: x.id,
            titre: `${x.fournisseur || x.name || 'Facture'}${x.numero ? ' · n° ' + x.numero : ''}`,
            date: x.date ?? '',
            ttc: r2(num(x.ttc)),
            reste: x.bankId ? 0 : r2(num(x.ttc)),
            payee: !!x.bankId,
          },
          x.fournisseur,
          x.numero,
          r2(num(x.ttc)),
        ),
      ),
    ...d.achats
      .filter((a) => !a.avoir && a.id !== p.achatId)
      .flatMap((a) => {
        const total = buyT(a).paye;
        const retire = retires.get(a.id) ?? 0;
        const verse = a.avance ? total : reglementDe(d, a);
        const piece = d.pieces.find((x) => x.achatId === a.id);
        return noter(
          {
            genre: 'achat',
            id: a.id,
            titre: [a.fournisseur || 'Achat', a.libelle].filter(Boolean).join(' · '),
            date: a.date ?? '',
            ttc: total,
            reste: Math.max(0, r2(total - retire - verse)),
            payee: verse > 0 && verse + retire + ttc > total + 0.011,
          },
          a.fournisseur,
          piece?.numero ?? /Facture (\S+)/.exec(a.libelle ?? '')?.[1],
          r2(total - retire),
        );
      }),
  ];
  let premier = true;
  return L.sort((a, b) => b.note - a.note || b.date.localeCompare(a.date)).map(
    ({ note: _note, ...f }) => {
      const conseille = f.conseille && premier;
      premier = false;
      return { ...f, conseille };
    },
  );
}

/**
 * Ce que le logiciel conseille pour un avoir, une chose au plus : le virement au
 * nom du fournisseur, sinon la facture, sinon un virement du même montant. Un
 * avoir déjà déduit d'une facture n'attend plus que son remboursement.
 */
export function conseilAvoir(
  d: Dossier,
  p: Piece,
): { remboursement: RemboursementPropose | null; facture: FactureAnnulable | null } {
  const remboursement = proposerRemboursements(d, p).find((x) => x.conseille) ?? null;
  const facture = achatDe(d, p)?.avoir
    ? null
    : (facturesAnnulables(d, p).find((x) => x.conseille) ?? null);
  return remboursement && (!facture || remboursement.raisons.includes(NOM))
    ? { remboursement, facture: null }
    : { remboursement: null, facture };
}

// ───────────── Enregistrer ─────────────

/** La part de sa TVA qu'une facture avait déduite, ou `null` si on ne peut pas le savoir. */
function partDeduite(d: Dossier, annule?: Achat, paiement?: LigneBanque): number | null {
  if (annule) {
    const { lue, deduite } = recuperationAchat(d.cfg, annule);
    return lue ? deduite / lue : null;
  }
  const lue = paiement ? recuperationBanque(d, paiement).lue : 0;
  return paiement && lue ? bankTva(d, paiement) / lue : null;
}

/**
 * L'achat en moins qui porte un avoir en comptabilité. Il rend la part de TVA que sa facture avait
 * déduite : rien pour un billet de train.
 *
 * @param annule l'achat annulé, s'il est connu
 */
function achatAvoir(d: Dossier, p: Piece, facture: FactureAnnulable | null, annule?: Achat): Achat {
  const { ht, tva } = montantsAvoir(p);
  const existant = achatDe(d, p);
  const base = existant ?? {
    ...pieceToAchat({ ...p, achatId: undefined }, p.date || p.ajoute || '')?.achat,
    id: 'a' + p.id.slice(0, 18),
  };
  const paiement =
    facture?.genre === 'piece'
      ? d.banque.find((b) => b.id === d.pieces.find((x) => x.id === facture.id)?.bankId)
      : undefined;
  // l'avoir retire la charge du compte où la facture l'avait mise
  const compte =
    (annule && ventilationAchat(annule)[0]?.compte) ||
    (paiement?.lien?.type === 'other' && /^[26]/.test(compteDe(paiement.lien.id) ?? '')
      ? compteDe(paiement.lien.id)
      : '') ||
    proposerCompteAchat(d, base).compte;
  const { ventilation: _v, avoirDe: _a, tvaFacture: _t, ...reste } = base;
  const fiche: Achat = {
    ...reste,
    type: 'france',
    libelle: ['Avoir', p.numero].filter(Boolean).join(' '),
    ht: r2(-ht),
    tva: r2(-tva),
    droits: 0,
    base: 0,
    tvaImport: 0,
    produits: [],
    avoir: true,
    ...(annule ? { avoirDe: annule.id } : {}),
    ventilation: [{ compte, ht: r2(-ht) }],
  };
  const R = recuperationAchat(d.cfg, fiche);
  const part = partDeduite(d, annule, paiement);
  const suite = avecMontants(fiche, R, part === null ? R.permise : 0 - r2(tva * part));
  return { ...suite, ventilation: [{ compte, ht: suite.ht }] };
}

/** Un document pris pour une facture était relié à une dépense : ce lien n'a plus de sens. */
const detacher = (d: Dossier, p: Piece, garde = ''): Modification[] =>
  d.banque
    .filter(
      (b) =>
        b.id !== garde &&
        (b.id === p.bankId ||
          b.justif?.pieceId === p.id ||
          (!!p.achatId && b.lien?.type === 'buy' && b.lien.id === p.achatId)),
    )
    .map((b) =>
      modifier('banque', b.id, {
        ...(b.justif?.pieceId === p.id ? { justif: null } : {}),
        ...(!!p.achatId && b.lien?.type === 'buy' && b.lien.id === p.achatId
          ? { lien: null, ...sansVentilation(b) }
          : {}),
      }),
    );

/** Relie un avoir au virement qui l'a remboursé. */
export function relierRemboursement(d: Dossier, p: Piece, bankId: string): ResultatSaisie {
  if (!montantsAvoir(p).ttc) return { ok: false, message: messagesAvoirs.montant };
  const b = remboursementsPossibles(d, p).find((x) => x.id === bankId);
  if (!b) return { ok: false, message: messagesAvoirs.pris };
  const garde = achatDe(d, p)?.avoirDe;
  const annule = garde ? d.achats.find((a) => a.id === garde) : undefined;
  const { id, ...fiche } = achatAvoir(d, p, null, annule);
  const ecart = r2(montantsAvoir(p).ttc - recu(b));
  return {
    ok: true,
    modifications: [
      ...detacher(d, p, b.id),
      remplacer('achats', id, { ...fiche, ...(garde ? { avoirDe: garde } : {}) }),
      modifier('pieces', p.id, { sens: 'avoir', achatId: id, bankId: b.id, annule: '' }),
      modifier('banque', b.id, {
        lien: { type: 'buy', id },
        justif: { id: p.fileId ?? '', name: p.name, pieceId: p.id },
        ...sansVentilation(b),
      }),
    ],
    message:
      `Remboursement du ${frDate(b.date)} relié à l'avoir` +
      (ecart ? ` · ${eur(Math.abs(ecart))} ${ecart > 0 ? 'manquent encore' : 'de trop'}` : ''),
  };
}

/**
 * L'avoir annule cette facture, ou la réduit.
 *
 * Si ni l'une ni l'autre n'est dans les achats et que leurs montants sont les
 * mêmes, rien n'est écrit en comptabilité : elles s'annulent. Sinon l'avoir est
 * un achat en moins. Une facture déjà payée laisse un remboursement attendu.
 */
export function annulerFacture(
  d: Dossier,
  p: Piece,
  cible: Pick<FactureAnnulable, 'genre' | 'id'>,
): ResultatSaisie {
  const { ttc } = montantsAvoir(p);
  if (!ttc) return { ok: false, message: messagesAvoirs.montant };
  const f = facturesAnnulables(d, p, true).find(
    (x) => x.genre === cible.genre && x.id === cible.id,
  );
  if (!f) return { ok: false, message: messagesAvoirs.facture };
  const piece = f.genre === 'piece' ? d.pieces.find((x) => x.id === f.id) : undefined;
  if (piece && !f.payee && !p.achatId && Math.abs(f.ttc - ttc) < 0.011) {
    return {
      ok: true,
      modifications: [
        ...detacher(d, p),
        modifier('pieces', p.id, { sens: 'avoir', annule: piece.id, bankId: null }),
      ],
      message: messagesAvoirs.annulee,
    };
  }
  // une facture pas encore passée en achat le devient : on voit ainsi ce qui reste à payer
  const A = piece && !f.payee ? achatDePiece(d, piece, piece.date || (p.date ?? '')) : null;
  const annule = f.genre === 'achat' ? d.achats.find((a) => a.id === f.id) : undefined;
  const { id, ...fiche } = achatAvoir(
    d,
    p,
    f,
    annule ?? (A ? { ...A.achat, id: A.id } : undefined),
  );
  const avoirDe = A?.id ?? fiche.avoirDe;
  return {
    ok: true,
    modifications: [
      ...detacher(d, p),
      ...(A && piece
        ? [remplacer('achats', A.id, A.achat), modifier('pieces', piece.id, A.piece)]
        : []),
      remplacer('achats', id, { ...fiche, ...(avoirDe ? { avoirDe } : {}) }),
      modifier('pieces', p.id, { sens: 'avoir', achatId: id, bankId: null, annule: '' }),
    ],
    message: f.payee
      ? messagesAvoirs.attendu
      : f.reste - ttc < 0.011
        ? messagesAvoirs.annulee
        : `Avoir déduit de la facture · il reste ${eur(r2(f.reste - ttc))} à payer`,
  };
}

/** « Ce n'est pas un avoir », ou « C'est un avoir » : ta réponse passe avant ce qui est lu. */
export const direNature = (p: Piece, avoir: boolean): ResultatSaisie => ({
  ok: true,
  modifications: [
    modifier('pieces', p.id, avoir ? { sens: 'avoir' } : { sens: 'achat', pasAvoir: true }),
  ],
  message: avoir ? messagesAvoirs.avoir : messagesAvoirs.facturier,
});

// ───────────── Où en est un avoir ─────────────

/** Où en est l'achat en moins d'un avoir : remboursé, déduit, ou remboursement attendu. */
export function etatAchatAvoir(d: Dossier, a: Achat): Etiquette {
  const suite = suiteAvoir(d, a);
  if (suite === 'deduit') return { niveau: 'ok', texte: 'Déduit de la facture' };
  if (suite === 'attendu') return { niveau: 'alerte', texte: 'Remboursement attendu' };
  const L = paiementsAchat(d, a);
  const { ecart } = ecartAchat(d, a, L);
  return ecart > 0 && !presque(buyT(a).paye * -1, r2(-buyT(a).paye - ecart))
    ? { niveau: 'alerte', texte: `Remboursé en partie · il manque ${eur(ecart)}` }
    : { niveau: 'ok', texte: 'Remboursé le ' + frDate(L.at(-1)?.date) };
}

/** L'état d'un avoir, en une étiquette. */
export function etatAvoir(d: Dossier, p: Piece): Etiquette {
  const f = factureAnnuleePar(d, p);
  if (f) return { niveau: 'ok', texte: `Annule la facture${f.numero ? ' ' + f.numero : ' reçue'}` };
  const a = achatDe(d, p);
  return a?.avoir ? etatAchatAvoir(d, a) : { niveau: 'alerte', texte: 'Avoir à relier' };
}

/** L'avoir qui annule cette facture sans passer par les achats. */
export const avoirDeFacture = (d: Dossier, p: Piece): Piece | undefined =>
  d.pieces.find((x) => x.annule === p.id && estAvoir(x));

/** Ce qui règle un document sans dépense en banque : un avoir, une facture annulée, une note de frais. */
export function etatHorsBanque(d: Dossier, p: Piece): Etiquette | null {
  if (estAvoir(p)) return etatAvoir(d, p);
  if (avoirDeFacture(d, p)) return { niveau: 'ok', texte: 'Annulée par un avoir' };
  const a = achatDe(d, p);
  if (a?.avance) return { niveau: 'ok', texte: 'Note de frais · ' + a.avance.nom };
  if (a && achatSansPaiement(d, a)) return { niveau: 'ok', texte: 'Annulée par un avoir' };
  return fraisAValider(d, p)
    ? { niveau: 'alerte', texte: 'Note de frais à valider · ' + (p.depot?.qui.nom ?? '') }
    : null;
}

/** « Retirer le lien » : l'avoir redevient à relier, et la facture à payer. */
export function delierAvoir(d: Dossier, p: Piece): ResultatSaisie {
  const a = achatDe(d, p);
  return {
    ok: true,
    modifications: [
      ...detacher(d, p),
      ...(a?.avoir ? [supprimer('achats', a.id)] : []),
      modifier('pieces', p.id, {
        sens: 'avoir',
        annule: '',
        bankId: null,
        ...(a?.avoir ? { achatId: '' } : {}),
      }),
    ],
    message: messagesAvoirs.delie,
  };
}
