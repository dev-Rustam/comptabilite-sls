/**
 * Écran Banque (consultation) et classement des opérations bancaires dans
 * l'onglet Justificatifs (`renderBank`, `linkBank` et « Valider les
 * propositions » de la v1).
 */
import { frDate, inQ } from './dates';
import { modifier, type Modification, type ResultatSaisie } from './modifications';
import { num } from './nombres';
import {
  candidates,
  classementBanque,
  learned,
  sansVentilation,
  pickLab,
  pickVal,
  suggest,
  type Candidat,
  type Suggestion,
} from './plan-comptable';
import { eur } from './texte';
import type { Dossier, FichierJoint, LigneBanque } from './types';

export interface LigneEcranBanque {
  b: LigneBanque;
  /** Montant : négatif pour une dépense. */
  m: number;
  /** Fichier à ouvrir par « Voir la facture » : celui du paiement, de l'achat ou de la facture reliée. */
  voir: FichierJoint | null;
  /** Texte du classement, ou `null` si la ligne est à classer. */
  classement: string | null;
  /** Factures ou achats du même montant, proposés dans une liste. */
  candidats: Candidat[];
  /** Proposition de classement et sa raison. */
  suggestion: Suggestion | null;
  /** Vrai si la proposition est une facture ou un achat de la liste. */
  propositionListe: boolean;
  /** Texte proposé dans la recherche de compte (vide s'il n'y en a pas). */
  propose: string;
}

export interface EcranBanque {
  /** Lignes de la période, de la plus récente à la plus ancienne. */
  lignes: LigneEcranBanque[];
  /** Nombre de lignes à classer. */
  aClasser: number;
  /** Nombre de propositions prêtes. */
  propositions: number;
  /** Proposition de chaque ligne à classer : identifiant → « inv|id », « buy|id » ou « other|clé ». */
  sug: Record<string, string>;
  /** Phrase de l'onglet Banque. */
  phraseBanque: string;
  /** Phrase au-dessus du classement, dans Justificatifs. */
  phraseClassement: string;
  /** Texte du bouton qui valide toutes les propositions (vide s'il n'y en a pas). */
  boutonValider: string;
}

const pl = (n: number): string => (n > 1 ? 's' : '');

/** La facture d'une opération : la sienne, celle de son achat ou de la facture de vente reliée. */
export function fichierBanque(d: Dossier, b: LigneBanque): FichierJoint | null {
  const { lien } = b;
  return (
    b.justif ||
    (lien && lien.type === 'buy' && (d.achats.find((a) => a.id === lien.id) || {}).justif) ||
    (lien && lien.type === 'inv' && (d.factures.find((f) => f.id === lien.id) || {}).fichier) ||
    null
  );
}

/** Les opérations bancaires de la période et leur classement. */
export function ecranBanque(d: Dossier, y: number, q: number): EcranBanque {
  const L = d.banque
    .filter((b) => inQ(b.date, y, q))
    .sort((a, b) => (b.date as string).localeCompare(a.date as string, 'fr'));
  const LR = learned(d);
  const sug: Record<string, string> = {};
  let nS = 0;
  const lignes = L.map((b): LigneEcranBanque => {
    const lien = b.lien;
    const c = lien ? [] : candidates(d, b);
    const s = lien ? null : suggest(b, c, LR, d.cfg.regles);
    if (s) {
      sug[b.id] = s.v;
      nS++;
    }
    const isC = !!s && /^(inv|buy)\|/.test(s.v);
    return {
      b,
      m: num(b.montant),
      voir: fichierBanque(d, b),
      classement: lien ? classementBanque(d, b) : null,
      candidats: c,
      suggestion: s,
      propositionListe: isC,
      propose: s && !isC ? pickLab(s.v.split('|')[1] as string) : '',
    };
  });
  const todo = L.filter((b) => !b.lien).length;
  const tout = 'Toutes les lignes ' + (q ? 'du trimestre' : "de l'année") + ' sont classées.';
  return {
    lignes,
    aClasser: todo,
    propositions: nS,
    sug,
    phraseBanque: todo ? `${todo} ligne${pl(todo)} à classer` : tout,
    phraseClassement: todo
      ? `${todo} ligne${pl(todo)} à classer · ${nS} proposition${pl(nS)} prête${pl(nS)}`
      : tout,
    boutonValider: nS ? `Valider les ${nS} propositions` : '',
  };
}

/** Écran vide : titre et explication. */
export const aucuneLigneBancaire = (q: number): { titre: string; texte: string } => ({
  titre: 'Aucune ligne bancaire ' + (q ? 'ce trimestre' : 'cette année'),
  texte:
    "Importe le relevé de ta banque dans l'onglet Banque. Les lignes déjà importées ne seront pas ajoutées deux fois.",
});

export const messagesBanque = {
  aClasser: 'À classer',
  classer: 'Classer dans Justificatifs',
  choisir: 'Facture ou achat du même montant…',
  chercher: 'Chercher un compte : 6226, honoraires…',
  compteInconnu: 'Choisis un compte dans la liste',
  aide: "Tape un numéro de compte ou un mot (« honoraires », « loyer », « carburant ») : la liste suit le plan comptable général 2026. Les propositions viennent de tes classements précédents et du libellé bancaire. Pour récupérer la TVA d'une dépense, dépose aussi sa facture ci-dessous.",
} as const;

/**
 * Classe une ligne bancaire : dans un compte, ou sur une facture ou un achat.
 * Reliée à une facture, celle-ci devient payée à la date de l'opération.
 *
 * @param val ce qui est tapé ou choisi : « 6226 », « Carburant (6061) », « inv|id »…
 */
export function linkBank(d: Dossier, id: string, val: unknown): ResultatSaisie {
  const v = pickVal(val);
  if (!v) return { ok: false, message: messagesBanque.compteInconnu };
  const [type, ref] = v.split('|') as [string, string];
  const b = d.banque.find((x) => x.id === id);
  if (!b) return { ok: false, message: '' };
  const modifications: Modification[] = [
    modifier('banque', id, { lien: { type, id: ref }, ...sansVentilation(b) }),
  ];
  if (type === 'inv')
    modifications.push(modifier('factures', ref, { payee: true, datePaiement: b.date }));
  return { ok: true, modifications, message: '' };
}

/**
 * Bouton « Valider les propositions » : classe chaque ligne qui a une
 * proposition, avec ce qui est affiché pour elle à l'écran.
 *
 * @param sug propositions de `ecranBanque`
 * @param affiche ce que l'écran montre pour une ligne (liste ou recherche de compte), vide si rien
 */
export function validerPropositions(
  d: Dossier,
  sug: Readonly<Record<string, string>>,
  affiche: (id: string) => string,
): { modifications: Modification[]; n: number; message: string } {
  const modifications: Modification[] = [];
  let n = 0;
  for (const id of Object.keys(sug).filter((x) => pickVal(affiche(x)))) {
    const r = linkBank(d, id, affiche(id) || sug[id]);
    if (r.ok) {
      modifications.push(...r.modifications);
      n++;
    }
  }
  return { modifications, n, message: n + ' ligne' + pl(n) + ' classée' + pl(n) };
}

// ───────────── Connexion Qonto ─────────────

/** « à l'instant », « il y a 5 min », « il y a 2 h » ou « le 12/06/2026 ». */
export function ago(iso: string, maintenant: number): string {
  const m = Math.round((maintenant - new Date(iso).getTime()) / 60000);
  return m < 1
    ? "à l'instant"
    : m < 60
      ? 'il y a ' + m + ' min'
      : m < 1440
        ? 'il y a ' + Math.round(m / 60) + ' h'
        : 'le ' + frDate(iso.slice(0, 10));
}

/** Ce que l'API dit de la connexion Qonto. */
export interface EtatQonto {
  configure?: boolean;
  enCours?: boolean;
  error?: string | null;
  /** Date et heure de la dernière synchronisation (ISO). */
  lastSync?: string | null;
  comptes?: { nom: string; solde?: number | null }[] | null;
  dernier?: { nouvelles: number; justificatifs: number; factures: number } | null;
}

/**
 * La phrase d'état de la connexion Qonto et son bouton (`null` : pas de
 * bouton tant que la connexion n'est pas configurée).
 */
export function etatQonto(
  j: EtatQonto,
  maintenant: number,
): { texte: string; bouton: string | null; occupe: boolean } {
  if (!j.configure) {
    return {
      texte:
        'Pas encore connectée. Dans Qonto : Paramètres › Intégrations et partenariats › Clé API, puis ajoute QONTO_LOGIN et QONTO_SECRET_KEY dans les variables de Coolify et redéploie. Tes paiements, justificatifs et factures fournisseurs arriveront alors tout seuls.',
      bouton: null,
      occupe: false,
    };
  }
  const d = j.dernier;
  const comptes = j.comptes || [];
  return {
    texte: j.error
      ? 'Erreur : ' + j.error
      : j.lastSync
        ? `Connectée · synchronisée ${ago(j.lastSync, maintenant)}${
            comptes.length
              ? ' · ' +
                comptes
                  .map((c) => c.nom + (c.solde != null ? ' : ' + eur(c.solde) : ''))
                  .join(' · ')
              : ''
          }${
            d
              ? ` · dernière synchro : ${d.nouvelles} nouvelle(s) opération(s), ${d.justificatifs} justificatif(s), ${d.factures} facture(s) fournisseur`
              : ''
          }. Synchronisation automatique toutes les 30 minutes.`
        : 'Connectée · première synchronisation en cours…',
    bouton: j.enCours ? 'Synchronisation…' : 'Synchroniser maintenant',
    occupe: !!j.enCours,
  };
}

/** Le message affiché après « Synchroniser maintenant ». */
export function messageSynchro(j: {
  ok?: boolean;
  nouvelles?: number;
  justificatifs?: number;
  factures?: number;
  erreurs?: unknown[] | null;
  error?: string | null;
}): string {
  return j.ok
    ? `Qonto : ${j.nouvelles} nouvelle(s) opération(s), ${j.justificatifs} justificatif(s), ${j.factures} facture(s) fournisseur${
        j.erreurs && j.erreurs.length ? ' · ' + j.erreurs.length + ' erreur(s)' : ''
      }`
    : 'Qonto : ' + j.error;
}

export const QONTO_INJOIGNABLE = 'Qonto injoignable';
