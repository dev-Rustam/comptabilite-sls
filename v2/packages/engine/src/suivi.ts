/**
 * Suivi des documents (nouveauté de la v2) : boîte de réception, à réviser,
 * prêt, à valider, archives.
 *
 * Le suivi sert à s'organiser. Il ne change aucun calcul : un document archivé
 * ou à réviser reste compté dans la comptabilité et la TVA.
 */
import { inYear } from './dates';
import { autreMonnaie } from './lecture';
import {
  modifier,
  regler,
  type Collection,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { num, r2 } from './nombres';
import { canonAcc, compteDe } from './plan-comptable';
import type { Etiquette } from './social';
import { normTxt } from './texte';
import { buyT, invT } from './totaux';
import { estTrajet, sansJustificatif } from './trajets';
import { ventilationPerimee } from './ventilation';
import { bankJustified, needsJustif } from './rapprochement';
import type {
  Achat,
  ConfigSociete,
  Dossier,
  Facture,
  LigneBanque,
  Piece,
  RegleBanque,
} from './types';

/** Ce qu'on peut enregistrer dans `suivi` (vide : de retour dans la boîte de réception). */
export const SUIVIS = ['', 'pret', 'a_valider', 'archive'] as const;
export type Suivi = (typeof SUIVIS)[number];

/** Où un document est rangé. */
export type EtatSuivi = 'en_cours' | 'a_reviser' | 'pret' | 'a_valider' | 'archive';

export const NOMS_SUIVI: Readonly<Record<EtatSuivi, string>> = {
  en_cours: 'En cours',
  a_reviser: 'À réviser',
  pret: 'Prêt',
  a_valider: 'À valider',
  archive: 'Archivé',
};

/** Collections dont les documents ont un suivi. */
export type CollectionSuivie = Extract<Collection, 'factures' | 'achats' | 'banque' | 'pieces'>;
export const COLLECTIONS_SUIVIES: readonly CollectionSuivie[] = [
  'factures',
  'achats',
  'banque',
  'pieces',
];

export interface SuiviLu {
  etat: EtatSuivi;
  /** Ce qui manque ou qui est à vérifier (vide : rien). */
  alertes: string[];
}

const lire = (suivi: string | undefined, alertes: string[], enCours = false): SuiviLu => ({
  etat:
    suivi === 'archive' || suivi === 'a_valider' || suivi === 'pret'
      ? suivi
      : enCours
        ? 'en_cours'
        : alertes.length
          ? 'a_reviser'
          : 'pret',
  alertes,
});

const PERIMEE = 'La ventilation ne correspond plus au montant';

export function suiviFacture(f: Facture): SuiviLu {
  const t = invT(f);
  const A: string[] = [];
  if (!String(f.client ?? '').trim() || /compléter/i.test(String(f.client)))
    A.push('Client à compléter');
  if (!f.date) A.push('Date manquante');
  if (!t.ttc) A.push('Montant à zéro');
  if (ventilationPerimee(f.ventilation, t.ht)) A.push(PERIMEE);
  return lire(f.suivi, A);
}

export function suiviAchat(a: Achat): SuiviLu {
  const t = buyT(a);
  const A: string[] = [];
  if (sansJustificatif(a)) A.push('Justificatif manquant');
  if (!String(a.fournisseur ?? '').trim()) A.push('Fournisseur manquant');
  if (!a.date) A.push('Date manquante');
  if (!t.paye) A.push('Montant à zéro');
  if (ventilationPerimee(a.ventilation, t.ht)) A.push(PERIMEE);
  return lire(a.suivi, A);
}

export function suiviPiece(p: Piece): SuiviLu {
  const A: string[] = [];
  if (p.status === 'erreur' || p.status === 'a_saisir') A.push(p.err || 'À compléter');
  else if (p.status === 'lue') {
    if (p.fiable === false) {
      const monnaie = autreMonnaie(p.devise);
      A.push(
        monnaie ? `Facture en ${monnaie} : vérifie les montants en euros` : 'Lecture à vérifier',
      );
    }
    if (p.ttc == null) A.push('Montant manquant');
  }
  return lire(p.suivi, A, p.status === 'a_lire');
}

/** Une opération de la banque : son compte, et sa facture quand il en faut une. */
export function suiviBanque(d: Dossier, b: LigneBanque): SuiviLu {
  const A: string[] = [];
  if (!b.lien) A.push('À classer dans un compte');
  if (needsJustif(b) && !bankJustified(d, b)) A.push('Facture manquante');
  // en banque, seules les archives se rangent à la main
  return lire(b.suivi === 'archive' ? b.suivi : '', A);
}

/** Les onglets d'une liste de documents. */
export type OngletSuivi = 'boite' | EtatSuivi;

/** Les onglets et leur compteur. « En cours » n'apparaît que là où des documents sont lus. */
export function ongletsSuivi(
  etats: readonly EtatSuivi[],
  avecLecture = false,
): { cle: OngletSuivi; nom: string; n: number }[] {
  const n = (e: EtatSuivi): number => etats.filter((x) => x === e).length;
  return [
    { cle: 'boite', nom: 'Boîte de réception', n: etats.length - n('archive') },
    ...(avecLecture ? [{ cle: 'en_cours' as const, nom: 'En cours', n: n('en_cours') }] : []),
    { cle: 'a_reviser', nom: 'À réviser', n: n('a_reviser') },
    { cle: 'pret', nom: 'Prêt', n: n('pret') },
    { cle: 'a_valider', nom: 'À valider', n: n('a_valider') },
    { cle: 'archive', nom: 'Archives', n: n('archive') },
  ];
}

export const dansOnglet = (etat: EtatSuivi, onglet: OngletSuivi): boolean =>
  onglet === 'boite' ? etat !== 'archive' : etat === onglet;

export const etiquetteSuivi = (s: SuiviLu): Etiquette => ({
  niveau: s.etat === 'pret' ? 'ok' : s.etat === 'a_reviser' ? 'alerte' : 'neutre',
  texte: NOMS_SUIVI[s.etat],
});

/** Range des documents : prêt, à valider, archivé, ou de retour dans la boîte de réception. */
export const ranger = (
  collection: CollectionSuivie,
  ids: readonly string[],
  suivi: Suivi,
): Modification[] => ids.map((id) => modifier(collection, id, { suivi }));

/** « 3 documents archivés ». */
export function messageRange(n: number, suivi: Suivi): string {
  const s = n > 1 ? 's' : '';
  const ou = {
    '': `remis dans la boîte de réception`,
    pret: `déplacé${s} vers Prêt`,
    a_valider: `envoyé${s} à la validation`,
    archive: `archivé${s}`,
  }[suivi];
  return `${n} document${s} ${ou}`;
}

// ───────────── Fournisseurs ─────────────

export interface LigneFournisseur {
  nom: string;
  /** Nombre d'achats de l'année, et leurs totaux. */
  n: number;
  ht: number;
  paye: number;
  /** Achats de l'année sans justificatif. */
  manquants: number;
  dernier: string;
}

/** Les fournisseurs des achats de l'année, du plus gros au plus petit. */
export function fournisseurs(d: Dossier, y: number): LigneFournisseur[] {
  const M = new Map<string, LigneFournisseur>();
  for (const a of d.achats) {
    // l'indemnité d'un trajet est due à la personne : il n'y a pas de fournisseur
    if (!inYear(a.date, y) || estTrajet(a)) continue;
    const nom = String(a.fournisseur ?? '').trim() || 'Sans nom';
    const cle = normTxt(nom);
    const l = M.get(cle) ?? { nom, n: 0, ht: 0, paye: 0, manquants: 0, dernier: '' };
    const t = buyT(a);
    l.n++;
    l.ht = r2(l.ht + t.ht);
    l.paye = r2(l.paye + t.paye);
    if (!a.justif) l.manquants++;
    if (String(a.date) > l.dernier) l.dernier = String(a.date);
    M.set(cle, l);
  }
  return [...M.values()].sort((a, b) => b.paye - a.paye || a.nom.localeCompare(b.nom, 'fr'));
}

// ───────────── Banque : relevés par mois et règles ─────────────

export interface MoisBanque {
  /** AAAA-MM. */
  mois: string;
  n: number;
  debit: number;
  credit: number;
  aRapprocher: number;
}

/** Les opérations importées, mois par mois, du plus récent au plus ancien. */
export function relevesParMois(d: Dossier, y: number): MoisBanque[] {
  const M = new Map<string, MoisBanque>();
  for (const b of d.banque) {
    if (!inYear(b.date, y)) continue;
    const mois = String(b.date).slice(0, 7);
    const l = M.get(mois) ?? { mois, n: 0, debit: 0, credit: 0, aRapprocher: 0 };
    const m = num(b.montant);
    l.n++;
    if (m < 0) l.debit = r2(l.debit - m);
    else l.credit = r2(l.credit + m);
    if (!b.lien) l.aRapprocher++;
    M.set(mois, l);
  }
  return [...M.values()].sort((a, b) => b.mois.localeCompare(a.mois));
}

/** Nombre de règles de classement au plus. */
export const MAX_REGLES = 200;

/** Ajoute une règle : « si le libellé contient ce mot, propose ce compte ». */
export function ajouterRegle(cfg: ConfigSociete, mot: string, compte: string): ResultatSaisie {
  const m = mot.trim();
  const regles: RegleBanque[] = cfg.regles ?? [];
  if (normTxt(m).length < 3)
    return { ok: false, message: 'Écris au moins 3 lettres du libellé bancaire' };
  if (!compte || compteDe(canonAcc(compte)) !== compte)
    return { ok: false, message: 'Choisis un compte dans la liste' };
  if (regles.length >= MAX_REGLES) return { ok: false, message: 'Trop de règles' };
  const autres = regles.filter((r) => normTxt(r.mot) !== normTxt(m));
  return {
    ok: true,
    modifications: [regler('societe', { ...cfg, regles: [...autres, { mot: m, compte }] })],
    message: 'Règle enregistrée',
  };
}

export const retirerRegle = (cfg: ConfigSociete, mot: string): ResultatSaisie => ({
  ok: true,
  modifications: [
    regler('societe', { ...cfg, regles: (cfg.regles ?? []).filter((r) => r.mot !== mot) }),
  ],
  message: 'Règle retirée',
});
