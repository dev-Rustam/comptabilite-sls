/**
 * Qui est relié à quoi (nouveau, absent de la v1) : la chaîne d'un document
 * (« Justificatif → Achat → Paiement → Comptabilité »), et le schéma de toute
 * la société avec ce qui n'est pas encore relié.
 *
 * Rien n'est enregistré ni calculé ici : on lit les liens que posent les autres
 * écrans, et les contrôles de Justificatifs › À vérifier.
 */
import { achatAVerifier, venteAVerifier } from './articles';
import { etatAchatAvoir, etatAvoir, avoirDeFacture } from './avoirs';
import { MOIS, frDate, inYear } from './dates';
import { payT } from './ecritures';
import { achatSansPaiement } from './liens-paiements';
import { estAvoir, fraisAValider } from './nature-piece';
import { num } from './nombres';
import { comptesFrais, type CompteFrais } from './notes-frais';
import { etiquetteReglement, reglementAchat, reglementPiece } from './paiements-facture';
import { remboursementFrais } from './personnes';
import { classementBanque } from './plan-comptable';
import {
  bankJustified,
  controlesDetailles,
  daysBetween,
  needsJustif,
  type CleControle,
} from './rapprochement';
import { etatVente, facturesPayees, reglementVente } from './reglements-ventes';
import type { Etiquette } from './social';
import { cleTiers, cmp, eur } from './texte';
import { buyT, invT } from './totaux';
import { estTrajet, sansJustificatif } from './trajets';
import { bankSale, bankTva, pieceOf, recuperationBanque } from './tva';
import type { Achat, Bulletin, Dossier, Facture, LigneBanque, Piece } from './types';
import { resumeVentilation, ventilationAchat, ventilationVente } from './ventilation';
import { virementsBulletin } from './virements-paie';

// ───────────── Une fiche : un élément relié, et sa page ─────────────

/** Ce qu'une fiche ouvre : la page d'un document, d'un produit, d'un client… */
export type GenreFiche =
  'piece' | 'achat' | 'vente' | 'banque' | 'produit' | 'client' | 'salaire' | 'frais';

/** Un élément relié, prêt à afficher. */
export interface FicheReliee {
  genre: GenreFiche;
  /** Vide : rien à ouvrir. */
  id: string;
  titre: string;
  detail: string;
  montant: string;
  /** AAAA-MM-JJ, pour ranger une liste. */
  date: string;
}

const phrase = (...L: (string | undefined | false)[]): string => L.filter(Boolean).join(' · ');

export const fichePiece = (p: Piece): FicheReliee => ({
  genre: 'piece',
  id: p.id,
  titre: p.fournisseur || p.name || 'Document',
  detail: phrase(
    p.numero && 'n° ' + p.numero,
    p.date ? frDate(p.date) : p.ajoute && 'déposé le ' + frDate(p.ajoute),
  ),
  montant: p.ttc == null || p.ttc === '' ? '' : eur(p.ttc),
  date: p.date || p.ajoute || '',
});

export const ficheAchat = (a: Achat): FicheReliee => ({
  genre: 'achat',
  id: a.id,
  titre: a.fournisseur || 'Achat sans fournisseur',
  detail: phrase(a.libelle, a.date && frDate(a.date)),
  montant: eur(buyT(a).paye),
  date: a.date ?? '',
});

export const ficheVente = (f: Facture): FicheReliee => ({
  genre: 'vente',
  id: f.id,
  titre: 'Facture ' + (f.numero || 'sans numéro'),
  detail: phrase(f.client, f.date && frDate(f.date)),
  montant: eur(invT(f).ttc),
  date: f.date ?? '',
});

export const ficheBanque = (b: LigneBanque): FicheReliee => ({
  genre: 'banque',
  id: b.id,
  titre: b.libelle || 'Opération',
  detail: frDate(b.date),
  montant: eur(num(b.montant)),
  date: b.date ?? '',
});

const ficheSalaire = (x: Bulletin): FicheReliee => ({
  genre: 'salaire',
  id: x.id,
  titre: x.salarie || 'Salarié',
  detail:
    'Bulletin ' +
    String(x.mois ?? '')
      .split('-')
      .reverse()
      .join('/'),
  montant: eur(payT(x).net),
  date: x.mois ? x.mois + '-01' : '',
});

// ───────────── La chaîne d'un document ─────────────

/** Les documents qui ont une page, et donc une chaîne. */
export type GenreDocument = 'piece' | 'achat' | 'vente' | 'banque';

export type CleMaillon =
  | 'client'
  | 'justificatif'
  | 'achat'
  | 'vente'
  | 'annulation'
  | 'personne'
  | 'bulletin'
  | 'paiement'
  | 'stock'
  | 'comptabilite';

/** Une étape de la chaîne : ce qui est relié, ou ce qui manque. */
export interface Maillon {
  cle: CleMaillon;
  nom: string;
  /** `ok` : relié ; `alerte` : il manque quelque chose ; `neutre` : rien à faire pour l'instant. */
  niveau: Etiquette['niveau'];
  /** Où en est cette étape, en quelques mots. */
  texte: string;
  fiches: FicheReliee[];
  /** Vrai pour le document qu'on regarde. */
  ici: boolean;
}

const maillon = (
  cle: CleMaillon,
  nom: string,
  e: Etiquette,
  fiches: FicheReliee[] = [],
  ici = false,
): Maillon => ({ cle, nom, niveau: e.niveau, texte: e.texte, fiches, ici });

const ok = (texte: string): Etiquette => ({ niveau: 'ok', texte });
const manque = (texte: string): Etiquette => ({ niveau: 'alerte', texte });
const neutre = (texte: string): Etiquette => ({ niveau: 'neutre', texte });

export const messagesConnexions = {
  joint: 'Joint',
  aJoindre: 'Facture à joindre',
  pasBesoin: 'Pas besoin de facture',
  enregistre: 'Enregistré',
  enregistree: 'Enregistrée',
  enBanque: 'En banque',
  sansPaiement: 'Aucun paiement relié',
  pasEncorePaye: 'Pas encore payé',
  marquee: 'Marquée payée, mais le virement n’est pas retrouvé',
  articles: 'Articles à ranger dans le stock',
  aClasser: 'Pas encore classé dans un compte',
  pasCompte: 'Pas encore compté : relie son paiement, ou crée l’achat',
  rienACompter: 'La facture et son avoir s’annulent : rien à compter',
  clientManquant: 'Client à compléter',
  sansTva: 'Sans TVA',
  tvaPerdue: 'TVA non récupérable',
} as const;

/** « mars 2026 », d'après une date. */
const moisDe = (date: string | undefined): string => {
  const m = MOIS[Number(date?.slice(5, 7)) - 1];
  return m ? `${m} ${date?.slice(0, 4)}` : '';
};

/** « TVA déduite 20,00 € en mars 2026 ». */
function phraseTva(nom: string, montant: number, date: string | undefined): string {
  if (!montant) return messagesConnexions.sansTva;
  const mois = moisDe(date);
  return `TVA ${nom} ${eur(montant)}${mois ? ' en ' + mois : ''}`;
}

/** Ce qu'un achat compte dans la comptabilité et la TVA. */
function comptaAchat(a: Achat): Maillon {
  const t = buyT(a);
  const tva = t.auto
    ? phraseTva('due et déduite', t.auto, a.date)
    : !t.tva && num(a.tvaFacture)
      ? messagesConnexions.tvaPerdue
      : phraseTva(t.tva < 0 ? 'déduite en moins' : 'déduite', Math.abs(t.tva), a.date);
  return maillon(
    'comptabilite',
    'Comptabilité et TVA',
    ok(phrase(resumeVentilation(ventilationAchat(a)), tva)),
  );
}

/** Ce qu'une opération classée à la main compte dans la comptabilité et la TVA. */
function comptaBanque(d: Dossier, b: LigneBanque): Maillon {
  const nom = 'Comptabilité et TVA';
  if (!b.lien) return maillon('comptabilite', nom, manque(messagesConnexions.aClasser));
  const vente = bankSale(b);
  const deduite = bankTva(d, b);
  const tva = vente
    ? phraseTva('collectée', vente.tva, b.date)
    : !deduite && recuperationBanque(d, b).lue
      ? messagesConnexions.tvaPerdue
      : phraseTva('déduite', deduite, b.date);
  return maillon('comptabilite', nom, ok(phrase(classementBanque(d, b), tva)));
}

/** Les produits du stock où vont les articles, ou ce qui reste à ranger. */
function stock(d: Dossier, L: readonly (string | null | undefined)[], aRanger: boolean): Maillon[] {
  const ids = new Set(L);
  const fiches = d.produits
    .filter((p) => ids.has(p.id))
    .map((p): FicheReliee => ({
      genre: 'produit',
      id: p.id,
      titre: p.nom || 'Produit',
      detail: p.ref ?? '',
      montant: '',
      date: '',
    }));
  if (aRanger) return [maillon('stock', 'Stock', manque(messagesConnexions.articles), fiches)];
  const s = fiches.length > 1 ? 's' : '';
  return fiches.length
    ? [maillon('stock', 'Stock', ok(`${fiches.length} produit${s}`), fiches)]
    : [];
}

/** Le compte de frais d'une personne, sur une note ou un remboursement. */
const compteFrais = (d: Dossier, trouver: (c: CompteFrais) => boolean): CompteFrais | undefined =>
  comptesFrais(d).find(trouver);

function maillonPersonne(c: CompteFrais, e: Etiquette): Maillon {
  return maillon('personne', 'Payé par', e, [
    { genre: 'frais', id: c.cle, titre: c.personne.nom, detail: c.role, montant: '', date: '' },
  ]);
}

/** Ce qui paie un achat : ses paiements, un remboursement, une personne, ou ce qui manque. */
function paiementAchat(d: Dossier, a: Achat, p: Piece | undefined, aujourdhui: string): Maillon[] {
  const M = messagesConnexions;
  if (a.avance) {
    const c = compteFrais(d, (x) => x.notes.some((n) => n.a.id === a.id));
    const note = c?.notes.find((n) => n.a.id === a.id);
    if (!c || !note) return [];
    const lignes = note.reste < note.ttc ? c.remboursements.map(ficheBanque) : [];
    return [
      maillonPersonne(c, neutre('Note de frais')),
      maillon('paiement', 'Remboursement', note.etat, lignes),
    ];
  }
  const nom = a.avoir ? 'Remboursement' : 'Paiement';
  const R = reglementAchat(d, a);
  const fiches = R.lignes.map(ficheBanque);
  if (a.avoir) return [maillon('paiement', nom, etatAchatAvoir(d, a), fiches)];
  const e = etiquetteReglement(R);
  if (e) return [maillon('paiement', nom, e, fiches)];
  if (achatSansPaiement(d, a)) return [maillon('paiement', nom, ok('Rien à payer'))];
  // un achat récent attend son paiement ; une facture déposée, elle, est déjà à vérifier
  const recent = !p && daysBetween(aujourdhui, a.date) <= 30;
  return [maillon('paiement', nom, recent ? neutre(M.pasEncorePaye) : manque(M.sansPaiement))];
}

/** L'avoir d'une facture reçue, ou la facture qu'un avoir annule. */
function annulation(d: Dossier, p: Piece | undefined, a: Achat | undefined): Maillon[] {
  const piece = p && (avoirDeFacture(d, p) ?? d.pieces.find((x) => x.id === p.annule));
  const avoir = !!p && estAvoir(p);
  const achats = a
    ? d.achats.filter((x) => (a.avoir ? x.id === a.avoirDe : !!x.avoir && x.avoirDe === a.id))
    : [];
  const fiches = piece ? [fichePiece(piece)] : achats.map(ficheAchat);
  const sens = avoir || a?.avoir;
  return fiches.length
    ? [
        maillon(
          'annulation',
          sens ? 'Facture annulée' : 'Avoir reçu',
          ok(sens ? 'Annulée ou réduite' : 'Déduit'),
          fiches,
        ),
      ]
    : [];
}

/** La chaîne d'un achat, avec sa facture, son paiement, son stock et ses comptes. */
function chaineAchat(d: Dossier, a: Achat, ici: GenreDocument, aujourdhui: string): Maillon[] {
  const pieces = d.pieces.filter((p) => p.achatId === a.id || p.id === a.pieceId);
  const [p] = pieces;
  return [
    maillon(
      'justificatif',
      a.avoir ? 'Avoir reçu' : 'Justificatif',
      a.justif || p
        ? ok(messagesConnexions.joint)
        : estTrajet(a)
          ? ok('Trajet en voiture : aucune facture attendue')
          : manque(messagesConnexions.aJoindre),
      pieces.length
        ? pieces.map(fichePiece)
        : a.justif
          ? [
              {
                genre: 'piece',
                id: '',
                titre: a.justif.name || 'Facture jointe',
                detail: '',
                montant: '',
                date: '',
              },
            ]
          : [],
      ici === 'piece',
    ),
    maillon(
      'achat',
      a.avoir ? 'Achat en moins' : a.avance ? 'Note de frais' : 'Achat',
      ok(a.avance ? messagesConnexions.enregistree : messagesConnexions.enregistre),
      [ficheAchat(a)],
      ici === 'achat',
    ),
    ...annulation(d, p, a),
    ...paiementAchat(d, a, p, aujourdhui).map((m) =>
      m.cle === 'paiement' && ici === 'banque' ? { ...m, ici: true } : m,
    ),
    ...(a.avoir
      ? []
      : stock(
          d,
          (a.produits ?? []).map((x) => x.pid),
          achatAVerifier(a),
        )),
    comptaAchat(a),
  ];
}

/** La chaîne d'une ou plusieurs ventes : client, facture, argent reçu, stock et comptes. */
function chaineVente(
  d: Dossier,
  F: readonly Facture[],
  ici: GenreDocument,
  aujourdhui: string,
  b?: LigneBanque,
): Maillon[] {
  const [f] = F;
  if (!f) return [];
  const client = String(f.client ?? '').trim();
  const inconnu = !client || /compléter/i.test(client);
  const existe = new Set(d.produits.map((p) => p.id));
  const R = reglementVente(d, f);
  const lignes = b ? [b] : R.lignes.map((l) => l.b);
  const e =
    !b && f.payee && !lignes.length
      ? manque(messagesConnexions.marquee)
      : b
        ? ok(F.length > 1 ? `Paie ${F.length} factures` : etatVente(f, R, aujourdhui).texte)
        : etatVente(f, R, aujourdhui);
  const tva = F.reduce((s, x) => s + invT(x).tva, 0);
  return [
    maillon(
      'client',
      'Client',
      inconnu ? manque(messagesConnexions.clientManquant) : ok('Compte client'),
      inconnu
        ? []
        : [
            {
              genre: 'client',
              id: cleTiers(client) || client,
              titre: client,
              detail: '',
              montant: '',
              date: '',
            },
          ],
    ),
    maillon(
      'vente',
      F.length > 1 ? 'Factures de vente' : 'Facture de vente',
      ok(messagesConnexions.enregistree + (F.length > 1 ? 's' : '')),
      F.map(ficheVente),
      ici === 'vente',
    ),
    maillon('paiement', 'Argent reçu', e, lignes.map(ficheBanque), ici === 'banque'),
    ...stock(
      d,
      F.flatMap((x) => (x.lignes ?? []).map((l) => l.pid)),
      F.some((x) => venteAVerifier(x, (pid) => existe.has(pid))),
    ),
    maillon(
      'comptabilite',
      'Comptabilité et TVA',
      ok(phrase(resumeVentilation(ventilationVente(f)), phraseTva('collectée', tva, f.date))),
    ),
  ];
}

/** Le justificatif d'une opération qui n'est reliée ni à un achat, ni à une vente. */
function justificatifBanque(d: Dossier, b: LigneBanque, p: Piece | null | undefined): Maillon[] {
  const nom = 'Justificatif';
  if (p) return [maillon('justificatif', nom, ok(messagesConnexions.joint), [fichePiece(p)])];
  if (b.justif)
    return [
      maillon('justificatif', nom, ok(messagesConnexions.joint), [
        {
          genre: 'piece',
          id: '',
          titre: b.justif.name || 'Facture jointe',
          detail: '',
          montant: '',
          date: '',
        },
      ]),
    ];
  if (!(num(b.montant) < 0)) return [];
  return needsJustif(b) && !bankJustified(d, b)
    ? [maillon('justificatif', nom, manque(messagesConnexions.aJoindre))]
    : [maillon('justificatif', nom, neutre(messagesConnexions.pasBesoin))];
}

/** La chaîne d'une opération de la banque. */
function chaineBanque(d: Dossier, b: LigneBanque, aujourdhui: string): Maillon[] {
  const { lien } = b;
  if (lien?.type === 'buy') {
    const a = d.achats.find((x) => x.id === lien.id);
    if (a) return chaineAchat(d, a, 'banque', aujourdhui);
  }
  if (lien?.type === 'inv') {
    const ids = facturesPayees(b);
    const F = d.factures.filter((f) => ids.includes(f.id));
    if (F.length) return chaineVente(d, F, 'banque', aujourdhui, b);
  }
  const recette = num(b.montant) > 0;
  const operation = maillon(
    'paiement',
    recette ? 'Argent reçu' : 'Paiement',
    ok(messagesConnexions.enBanque),
    [ficheBanque(b)],
    true,
  );
  if (b.frais && remboursementFrais(b)) {
    const c = compteFrais(d, (x) => x.remboursements.some((r) => r.id === b.id));
    if (c)
      return [
        maillonPersonne(c, ok('Remboursé')),
        maillon(
          'achat',
          'Notes de frais',
          ok(c.etiquette.texte),
          c.notes.map((n) => ficheAchat(n.a)),
        ),
        operation,
        comptaBanque(d, b),
      ];
  }
  const bulletins = recette
    ? []
    : d.paie.filter((x) => virementsBulletin(d, x).lignes.some((v) => v.id === b.id));
  if (bulletins.length)
    return [
      maillon('bulletin', 'Bulletin de paie', ok('Payé'), bulletins.map(ficheSalaire)),
      operation,
      comptaBanque(d, b),
    ];
  return [...justificatifBanque(d, b, pieceOf(d, b)), operation, comptaBanque(d, b)];
}

/** La chaîne d'un document déposé. */
function chainePiece(d: Dossier, p: Piece, aujourdhui: string): Maillon[] {
  const banque = p.bankId ? d.banque.find((b) => b.id === p.bankId) : undefined;
  const lien = banque?.lien;
  const achat =
    d.achats.find((a) => a.id === p.achatId) ??
    (lien?.type === 'buy' ? d.achats.find((a) => a.id === lien.id) : undefined);
  if (achat) return chaineAchat(d, achat, 'piece', aujourdhui);
  const lue = p.status === 'lue';
  const document = maillon(
    'justificatif',
    lue && estAvoir(p) ? 'Avoir reçu' : 'Justificatif',
    lue
      ? ok('Lu')
      : p.status === 'a_lire'
        ? neutre('Lecture en cours')
        : manque(p.err || 'À compléter'),
    [fichePiece(p)],
    true,
  );
  if (lien?.type === 'inv' && banque) {
    const ids = facturesPayees(banque);
    const F = d.factures.filter((f) => ids.includes(f.id));
    if (F.length) return [document, ...chaineVente(d, F, 'piece', aujourdhui, banque)];
  }
  if (p.sens === 'vente' || p.sens === 'autre') {
    if (!banque) return [{ ...document, ...neutre('Aucun lien à faire') }];
  }
  const liens = annulation(d, p, undefined);
  if (banque) {
    const R = reglementPiece(d, p);
    return [
      document,
      ...liens,
      maillon(
        'paiement',
        'Paiement',
        etiquetteReglement(R) ?? ok('Relié'),
        R.lignes.map(ficheBanque),
      ),
      comptaBanque(d, banque),
    ];
  }
  const nom = 'Comptabilité et TVA';
  if (liens.length)
    return [
      document,
      ...liens,
      maillon('comptabilite', nom, neutre(messagesConnexions.rienACompter)),
    ];
  if (lue && estAvoir(p))
    return [
      document,
      maillon('paiement', 'Remboursement ou facture annulée', etatAvoir(d, p)),
      maillon('comptabilite', nom, manque('Pas encore compté : relie d’abord cet avoir')),
    ];
  if (fraisAValider(d, p))
    return [
      document,
      maillon('achat', 'Note de frais', manque('À valider · ' + (p.depot?.qui.nom ?? ''))),
      maillon('comptabilite', nom, manque('Pas encore compté : valide d’abord cette note')),
    ];
  return [
    document,
    maillon('paiement', 'Paiement', manque(messagesConnexions.sansPaiement)),
    maillon('comptabilite', nom, manque(messagesConnexions.pasCompte)),
  ];
}

/**
 * Tout ce qui est relié à un document, dans l'ordre où l'argent passe : la
 * facture, l'achat ou la vente, le paiement, le stock, puis la comptabilité.
 * Vide si le document n'existe plus.
 */
export function chaineDocument(
  d: Dossier,
  genre: GenreDocument,
  id: string,
  aujourdhui: string,
): Maillon[] {
  if (genre === 'piece') {
    const p = d.pieces.find((x) => x.id === id);
    return p ? chainePiece(d, p, aujourdhui) : [];
  }
  if (genre === 'achat') {
    const a = d.achats.find((x) => x.id === id);
    return a ? chaineAchat(d, a, 'achat', aujourdhui) : [];
  }
  if (genre === 'vente') {
    const f = d.factures.find((x) => x.id === id);
    return f ? chaineVente(d, [f], 'vente', aujourdhui) : [];
  }
  const b = d.banque.find((x) => x.id === id);
  return b ? chaineBanque(d, b, aujourdhui) : [];
}

// ───────────── Le schéma de la société ─────────────

export type CleBloc =
  'factures' | 'achats' | 'stock' | 'salaires' | 'banque' | 'ventes' | 'frais' | 'comptabilite';

/** Un bloc du schéma : une partie du logiciel, et ce qu'elle contient. */
export interface BlocSchema {
  cle: CleBloc;
  nom: string;
  /** « 12 achats en 2026 ». */
  detail: string;
}

export type CleLiaison =
  | 'factures-achats'
  | 'factures-banque'
  | 'achats-banque'
  | 'achats-stock'
  | 'ventes-stock'
  | 'ventes-banque'
  | 'salaires-banque'
  | 'frais-banque'
  | 'banque-comptabilite';

/** Ce qu'on compte sur une liaison : par exemple les dépenses, et celles qui ont leur facture. */
export interface VueLiaison {
  /** « Dépenses avec leur facture ». */
  titre: string;
  total: number;
  relies: number;
  /** Ce qui n'est pas relié, du plus récent au plus ancien. */
  manquants: FicheReliee[];
  /** Pas encore relié, mais c'est normal : un achat récent, une facture pas encore due. */
  attente: number;
  /** Ce qui manque dans les autres années. */
  ailleurs: number;
}

/** Un trait du schéma, entre deux blocs. */
export interface Liaison {
  cle: CleLiaison;
  de: CleBloc;
  a: CleBloc;
  /** « Achats et banque ». */
  nom: string;
  /** Ce qu'il faut faire pour relier ce qui manque. */
  faire: string;
  vues: VueLiaison[];
  /** Combien ne sont pas reliés. */
  manque: number;
  /** `ok` : tout est relié ; `alerte` : il en manque ; `neutre` : rien à relier. */
  etat: Etiquette;
}

export interface EcranConnexions {
  blocs: BlocSchema[];
  liaisons: Liaison[];
  /** « 12 liens à compléter en 2026 ». */
  resume: Etiquette;
}

const nombre = (n: number, un: string, plusieurs: string): string =>
  n
    ? `${n} ${n > 1 ? plusieurs : un}`
    : 'Aucun' + (/^(facture|opération|note)/.test(un) ? 'e ' : ' ') + un;

/** Le schéma de l'année : les blocs, les traits, et ce qui n'est pas relié sur chacun. */
export function ecranConnexions(d: Dossier, y: number, aujourdhui: string): EcranConnexions {
  const existe = new Set(d.produits.map((p) => p.id));
  // un document sans date appartient à toutes les années : on ne le cache jamais
  const dans = (x: { date?: string }): boolean => !x.date || inYear(x.date, y);
  const { C } = controlesDetailles(d, y, aujourdhui);
  const signales = (cle: CleControle): ReadonlySet<string> =>
    new Set(C.find((c) => c.cle === cle)?.ids);

  /** Compte ce qui est relié, ce qui manque et ce qui attend, dans l'année et ailleurs. */
  function vue<T extends { id: string; date?: string }>(
    titre: string,
    tous: readonly T[],
    fiche: (x: T) => FicheReliee,
    etat: (x: T) => 'relie' | 'manque' | 'attente',
  ): VueLiaison {
    const L = tous.map((x) => ({ x, e: etat(x), ici: dans(x) }));
    const ici = L.filter((l) => l.ici);
    return {
      titre,
      total: ici.length,
      relies: ici.filter((l) => l.e === 'relie').length,
      manquants: ici
        .filter((l) => l.e === 'manque')
        .map((l) => fiche(l.x))
        .sort((a, b) => cmp(b.date, a.date)),
      attente: ici.filter((l) => l.e === 'attente').length,
      ailleurs: L.filter((l) => !l.ici && l.e === 'manque').length,
    };
  }
  const si = (x: boolean): 'relie' | 'manque' => (x ? 'relie' : 'manque');

  const sansPaiement = signales('sans-paiement');
  const aSaisir = signales('a-saisir');
  const fraisOuverts = signales('frais-a-valider');
  const recues = d.pieces.filter((p) => p.sens !== 'vente' && p.sens !== 'autre');
  const paies = new Set(d.banque.flatMap((b) => (b.lien?.type === 'buy' ? [b.lien.id] : [])));
  const encaissees = new Set(d.banque.flatMap(facturesPayees));
  const notes = comptesFrais(d).flatMap((c) => c.notes);
  const notesOuvertes = new Set(notes.filter((n) => n.reste > 0).map((n) => n.a.id));
  const bulletins = d.paie.map((x) => ({ ...x, date: x.mois ? x.mois + '-01' : undefined }));
  const enAttente = (a: Achat): boolean => daysBetween(aujourdhui, a.date) <= 30;

  const L: Omit<Liaison, 'manque' | 'etat'>[] = [
    {
      cle: 'factures-achats',
      de: 'factures',
      a: 'achats',
      nom: 'Achats et leurs factures',
      faire: 'Ouvre l’achat et joins sa facture (PDF ou photo).',
      vues: [
        vue('Achats avec leur facture', d.achats, ficheAchat, (a) => si(!sansJustificatif(a))),
      ],
    },
    {
      cle: 'factures-banque',
      de: 'factures',
      a: 'banque',
      nom: 'Factures reçues et banque',
      faire:
        'Pour une facture, cherche son paiement ou crée une note de frais. Pour une dépense, joins sa facture.',
      vues: [
        vue('Factures reçues avec leur paiement', recues, fichePiece, (p) =>
          p.status === 'a_lire'
            ? 'attente'
            : si(
                !sansPaiement.has(p.id) &&
                  !fraisOuverts.has(p.id) &&
                  !(aSaisir.has(p.id) && !p.bankId),
              ),
        ),
        vue('Dépenses avec leur facture', d.banque.filter(needsJustif), ficheBanque, (b) =>
          si(bankJustified(d, b)),
        ),
      ],
    },
    {
      cle: 'achats-banque',
      de: 'achats',
      a: 'banque',
      nom: 'Achats et leurs paiements',
      faire: 'Ouvre l’achat et clique sur « Chercher le paiement ».',
      vues: [
        vue(
          'Achats payés',
          // une note de frais est payée par une personne : elle a son propre trait
          d.achats.filter((a) => !a.avance),
          ficheAchat,
          (a) =>
            paies.has(a.id) || achatSansPaiement(d, a)
              ? 'relie'
              : enAttente(a)
                ? 'attente'
                : 'manque',
        ),
      ],
    },
    {
      cle: 'achats-stock',
      de: 'achats',
      a: 'stock',
      nom: 'Achats et stock',
      faire: 'Ouvre l’achat et range ses articles, ou réponds « Rien pour le stock ».',
      vues: [
        vue(
          'Achats de marchandises rangés dans le stock',
          d.achats.filter(
            (a) => achatAVerifier(a) || a.produits?.some((x) => existe.has(x.pid ?? '')),
          ),
          ficheAchat,
          (a) => si(!achatAVerifier(a)),
        ),
      ],
    },
    {
      cle: 'ventes-stock',
      de: 'ventes',
      a: 'stock',
      nom: 'Ventes et stock',
      faire: 'Ouvre la facture et range ses articles, ou réponds « Rien pour le stock ».',
      vues: [
        vue(
          'Ventes dont les articles sont dans le stock',
          d.factures.filter(
            (f) =>
              venteAVerifier(f, (pid) => existe.has(pid)) ||
              f.lignes?.some((l) => existe.has(l.pid ?? '')),
          ),
          ficheVente,
          (f) => si(!venteAVerifier(f, (pid) => existe.has(pid))),
        ),
      ],
    },
    {
      cle: 'ventes-banque',
      de: 'ventes',
      a: 'banque',
      nom: 'Ventes et argent reçu',
      faire: 'Ouvre la facture et relie le virement du client. S’il n’a pas payé, relance-le.',
      vues: [
        vue('Ventes encaissées', d.factures, ficheVente, (f) =>
          encaissees.has(f.id)
            ? 'relie'
            : f.payee || (!!f.echeance && f.echeance < aujourdhui)
              ? 'manque'
              : 'attente',
        ),
      ],
    },
    {
      cle: 'salaires-banque',
      de: 'salaires',
      a: 'banque',
      nom: 'Salaires et virements',
      faire: 'Dans Social › Paie, relie le virement au bulletin.',
      vues: [
        vue('Bulletins avec leur virement', bulletins, ficheSalaire, (x) =>
          si(virementsBulletin(d, x).lignes.length > 0),
        ),
      ],
    },
    {
      cle: 'frais-banque',
      de: 'frais',
      a: 'banque',
      nom: 'Notes de frais et remboursements',
      faire: 'Dans Social › Notes de frais, relie le virement qui rembourse la personne.',
      vues: [
        vue(
          'Notes de frais remboursées',
          notes.map((n) => n.a),
          ficheAchat,
          (a) => si(!notesOuvertes.has(a.id)),
        ),
      ],
    },
    {
      cle: 'banque-comptabilite',
      de: 'banque',
      a: 'comptabilite',
      nom: 'Banque et comptabilité',
      faire: 'Ouvre l’opération et choisis son compte, ou relie-la à sa facture.',
      vues: [vue('Opérations classées dans un compte', d.banque, ficheBanque, (b) => si(!!b.lien))],
    },
  ];
  const liaisons = L.map((l): Liaison => {
    const n = l.vues.reduce((s, v) => s + v.manquants.length, 0);
    const total = l.vues.reduce((s, v) => s + v.total, 0);
    const attente = l.vues.reduce((s, v) => s + v.attente, 0);
    return {
      ...l,
      manque: n,
      etat: n
        ? manque(`${n} à relier`)
        : !total
          ? neutre('Rien à relier')
          : attente
            ? neutre(`${attente} en attente`)
            : ok('Tout est relié'),
    };
  });
  // le même manque se voit de deux côtés : une facture déposée et son achat attendent un seul
  // paiement, un achat et sa dépense attendent une seule facture
  const manquants = (cle: CleLiaison): ReadonlySet<string> =>
    new Set(liaisons.find((l) => l.cle === cle)?.vues.flatMap((v) => v.manquants.map((f) => f.id)));
  const [entreFactures, impayes, sansFacture] = [
    manquants('factures-banque'),
    manquants('achats-banque'),
    manquants('factures-achats'),
  ];
  const deuxFois =
    recues.filter((p) => entreFactures.has(p.id) && impayes.has(p.achatId ?? '')).length +
    d.banque.filter(
      (b) => entreFactures.has(b.id) && b.lien?.type === 'buy' && sansFacture.has(b.lien.id),
    ).length;
  const n = liaisons.reduce((s, l) => s + l.manque, 0) - deuxFois;
  const s = n > 1 ? 's' : '';
  return {
    blocs: [
      {
        cle: 'factures',
        nom: 'Factures reçues',
        detail: nombre(recues.filter(dans).length, 'facture', 'factures'),
      },
      {
        cle: 'achats',
        nom: 'Achats',
        detail: nombre(d.achats.filter(dans).length, 'achat', 'achats'),
      },
      { cle: 'stock', nom: 'Stock', detail: nombre(d.produits.length, 'produit', 'produits') },
      {
        cle: 'salaires',
        nom: 'Salaires',
        detail: nombre(bulletins.filter(dans).length, 'bulletin', 'bulletins'),
      },
      {
        cle: 'banque',
        nom: 'Banque',
        detail: nombre(d.banque.filter(dans).length, 'opération', 'opérations'),
      },
      {
        cle: 'ventes',
        nom: 'Ventes',
        detail: nombre(d.factures.filter(dans).length, 'facture', 'factures'),
      },
      {
        cle: 'frais',
        nom: 'Notes de frais',
        detail: nombre(notes.filter((x) => dans(x.a)).length, 'note', 'notes'),
      },
      { cle: 'comptabilite', nom: 'Comptabilité', detail: 'TVA, résultat, bilan' },
    ],
    liaisons,
    resume: n ? manque(`${n} lien${s} à compléter en ${y}`) : ok(`Tout est relié en ${y}`),
  };
}
