/**
 * Banque bis : les paiements de l'onglet Situation (v2).
 *
 * Pour un comptable qui travaille sur papier. Chaque paiement est présumé avoir sa facture : sa TVA
 * compte sans document joint. Le logiciel propose un compte, un taux et une TVA d'après le nom ; le
 * comptable valide ou change. Banque et Banque bis vivent côte à côte : ce qui est fait dans l'une
 * ne change jamais l'autre.
 */
import type { OperationLue } from './banque-import';
import { MOIS, frDate, inQ } from './dates';
import { ajouter, modifier, type Modification, type ResultatSaisie } from './modifications';
import { num, r2, type Nombre } from './nombres';
import { canonAcc, compteDe, suggest } from './plan-comptable';
import { cmp, eur, normTxt } from './texte';
import { buyT, invT } from './totaux';
import { compteVente, pieceTva, recuperationBanque, utilitaires, ventilationBanque } from './tva';
import {
  RECUPS,
  TAUX_BIS,
  type RecupBis,
  tvaEnseigne,
  tvaParNom,
  tvaRecuperee,
} from './tva-proposee';
import type {
  Dossier,
  EtatBis,
  LigneBanque,
  LigneBis,
  PartBis,
  RegleBanque,
  VentilationBis,
} from './types';
import { ventilationAchat, ventilationVente } from './ventilation';

export type JournalBis = 'banque' | 'caisse';
export const JOURNAUX_BIS: readonly (readonly [JournalBis, string])[] = [
  ['banque', 'Banque'],
  ['caisse', 'Caisse'],
];
export const journalBis = (l: Pick<LigneBis, 'journal'>): JournalBis =>
  l.journal === 'caisse' ? 'caisse' : 'banque';

// ───────────── Numéros de pièce ─────────────

const PREFIXES: Readonly<Record<JournalBis, string>> = { banque: 'BQ', caisse: 'CA' };

/** Le début commun des numéros d'un journal pour une année : « BQ-2026- ». */
export const debutNumeroBis = (journal: JournalBis, annee: number): string =>
  `${PREFIXES[journal]}-${annee}-`;
/** « BQ-2026-0001 » : le numéro à recopier sur le papier. */
export const numeroBis = (journal: JournalBis, annee: number, rang: number): string =>
  debutNumeroBis(journal, annee) + String(rang).padStart(4, '0');

/** L'autre ligne qui porte déjà ce numéro de pièce, s'il y en a une. */
export const numeroPris = (
  d: Dossier,
  numero: string,
  sauf: string | null = null,
): LigneBis | undefined => {
  const n = normTxt(numero);
  return n ? d.banqueBis.find((l) => l.id !== sauf && normTxt(l.numero) === n) : undefined;
};

// ───────────── Une ligne et ses parts ─────────────

/** Une part de la répartition d'une ligne, en nombres. */
export interface PartSaisie {
  compte: string;
  libelle: string;
  /** Part du montant payé, TVA comprise (hors taxe si la TVA est autoliquidée). */
  ttc: number;
  taux: number;
  tva: number;
  recup: RecupBis;
}

const estRecup = (v: unknown): v is RecupBis => RECUPS.some(([r]) => r === v);

/** La TVA contenue dans un montant payé ; pour une TVA autoliquidée, celle qui s'y ajoute. */
export const tvaDe = (ttc: Nombre, taux: number, recup: RecupBis = 'oui'): number =>
  recup === 'auto' ? r2((num(ttc) * taux) / 100) : r2(num(ttc) - r2(num(ttc) / (1 + taux / 100)));

/** La répartition enregistrée d'une ligne, en nombres. */
export const partsSaisies = (V: readonly VentilationBis[] | null | undefined): PartSaisie[] =>
  (V ?? [])
    .filter((v) => v.compte)
    .map((v) => ({
      compte: String(v.compte),
      libelle: v.libelle ?? '',
      ttc: r2(num(v.ttc)),
      taux: num(v.taux),
      tva: r2(num(v.tva)),
      recup: estRecup(v.recup) ? v.recup : 'oui',
    }));

/** Une part telle qu'elle passe en comptabilité : la TVA non récupérée reste dans la charge. */
export function partBis(p: PartSaisie): PartBis {
  const commun = { compte: p.compte, libelle: p.libelle, taux: p.taux };
  if (p.recup === 'auto') return { ...commun, ht: p.ttc, tva: 0, auto: p.tva };
  // une vente collecte toute sa TVA
  const tva = compteVente(p.compte) ? p.tva : tvaRecuperee(p.tva, p.recup);
  return { ...commun, ht: r2(p.ttc - tva), tva, auto: 0 };
}

/** Les comptes qui peuvent porter de la TVA. */
export const TVA_POSSIBLE_BIS = /^(2|409|419|60|61|62|647|65|67|70|75|77)/;

export const messagesBis = {
  date: 'Mets une date',
  libelle: 'Mets un nom : à qui, ou de qui',
  montant: 'Mets un montant, au centime près',
  numero: 'Le numéro de pièce est trop long',
  compte: 'Choisis un compte dans la liste pour chaque ligne',
  vide: 'Ajoute au moins une ligne',
  trop: 'Pas plus de 50 lignes',
  partMontant: 'Chaque ligne doit avoir un montant, au centime près',
  taux: `Le taux de TVA est l’un de ceux-ci : ${TAUX_BIS.join(', ').replace(/\./g, ',')}`,
  compteSansTva: (compte: string): string => `Pas de TVA sur le compte ${compte} : mets 0 %`,
  tvaTropForte: 'La TVA ne peut pas dépasser 20 % du hors taxe de sa ligne',
  tvaVente: (taux: number): string =>
    `Cette TVA ne correspond pas à ${String(taux).replace('.', ',')} % : fais une ligne par taux`,
  reste: (reste: number): string =>
    reste > 0 ? `Il reste ${eur(reste)} à répartir` : `Tu as réparti ${eur(-reste)} de trop`,
  enregistree: 'Ligne enregistrée',
  ajoutee: (n: number): string => `${n} ligne${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''}`,
  validees: (n: number): string =>
    n ? `${n} ligne${n > 1 ? 's' : ''} validée${n > 1 ? 's' : ''}` : 'Rien à valider',
  retiree: 'Ligne retirée : elle ne compte plus, et son numéro ne sera pas redonné',
  remise: 'Ligne remise',
  numeroPris: (numero: string, l: LigneBis): string =>
    `Le numéro ${numero} est déjà sur « ${l.libelle ?? ''} » du ${frDate(l.date)} (${eur(num(l.montant))}). Le garder quand même ? C’est normal si ce paiement règle la même facture.`,
} as const;

const auCentime = (v: unknown): boolean =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v - r2(v)) < 1e-9;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Ce qui empêche d'enregistrer cette répartition pour ce montant (vide : rien). */
export function refusPartsBis(montant: Nombre, V: unknown): string {
  if (!Array.isArray(V) || !V.length) return messagesBis.vide;
  if (V.length > 50) return messagesBis.trop;
  let total = 0;
  for (const v of V as (VentilationBis | null)[]) {
    if (!v || typeof v !== 'object') return messagesBis.partMontant;
    if (typeof v.compte !== 'string' || compteDe(canonAcc(v.compte)) !== v.compte)
      return messagesBis.compte;
    if (v.libelle != null && (typeof v.libelle !== 'string' || v.libelle.length > 300))
      return 'Le libellé est trop long';
    if (!auCentime(v.ttc) || !v.ttc || (v.tva != null && !auCentime(v.tva)))
      return messagesBis.partMontant;
    if (v.recup != null && !estRecup(v.recup)) return messagesBis.vide;
    if (v.taux != null && !TAUX_BIS.includes(v.taux as number)) return messagesBis.taux;
    const [p] = partsSaisies([v]) as [PartSaisie];
    total += p.ttc;
    if (!p.tva) continue;
    if (!TVA_POSSIBLE_BIS.test(p.compte)) return messagesBis.compteSansTva(p.compte);
    if (compteVente(p.compte)) {
      if (Math.abs(p.tva - tvaDe(p.ttc, p.taux)) > 0.05) return messagesBis.tvaVente(p.taux);
    } else {
      const ht = p.recup === 'auto' ? p.ttc : p.ttc - p.tva;
      if (p.tva * p.ttc < 0 || Math.abs(p.tva) > Math.abs(ht) * 0.2 + 0.05)
        return messagesBis.tvaTropForte;
    }
  }
  const reste = r2(Math.abs(num(montant)) - total);
  return reste ? messagesBis.reste(reste) : '';
}

/** Ce qui empêche d'enregistrer une ligne de Banque bis (vide : rien). L'API passe par ici aussi. */
export function refusLigneBis(l: Partial<LigneBis>): string {
  if (typeof l.date !== 'string' || !DATE.test(l.date)) return messagesBis.date;
  if (typeof l.libelle !== 'string' || !l.libelle.trim() || l.libelle.length > 500)
    return messagesBis.libelle;
  if (!auCentime(l.montant) || !l.montant) return messagesBis.montant;
  if (l.numero != null && (typeof l.numero !== 'string' || l.numero.length > 40))
    return messagesBis.numero;
  return l.ventilation == null || (Array.isArray(l.ventilation) && !l.ventilation.length)
    ? ''
    : refusPartsBis(l.montant, l.ventilation);
}

// ───────────── Reconnaître une enseigne ─────────────

const BRUIT = new Set(
  (
    'cb carte paiement paiements achat achats facture fact prlv prelevement prel sepa vir virement virt inst ' +
    'instantane recu emis web internet www com fr ref reference mandat numero no du de des la le les et au aux ' +
    'en par pour sur chez sas sarl sasu eurl sa sci ets societe ste monsieur madame mr mme mle eur euros echeance'
  ).split(' '),
);
/** Des mots qui ne suffisent pas à reconnaître une enseigne : on garde aussi le suivant. */
const COURANTS = new Set(
  (
    'restaurant resto hotel garage station boulangerie pharmacie cafe bar brasserie parking taxi super banque ' +
    'credit caisse assurance assurances groupe france paris lyon marseille cabinet agence mairie tresor saint ' +
    'grand petit remise cheque depot versement frais commission'
  ).split(' '),
);

/** L'enseigne d'un libellé bancaire, en majuscules : « CB BRICOMAN MASSY 12/03 » → « BRICOMAN ». */
export function enseigneDe(libelle: unknown): string {
  const mots = normTxt(libelle)
    .replace(/[^a-z ]+/g, ' ')
    .split(' ')
    .filter((m) => m.length > 1 && !BRUIT.has(m));
  const i = mots.findIndex((m) => !COURANTS.has(m) && m.length > 2);
  const fin = i < 0 ? 2 : i === 0 && (mots[0] as string).length < 4 ? 2 : i + 1;
  return mots.slice(0, fin).slice(-2).join(' ').toUpperCase();
}

/** Ce qui relie deux lignes de la même enseigne : un remboursement ne se range pas comme un achat. */
const cleEnseigne = (l: LigneBis): string => {
  const e = enseigneDe(l.libelle);
  return e && (num(l.montant) < 0 ? '-' : '+') + e;
};

// ───────────── Proposer ─────────────

/** Ce que le comptable a déjà choisi, enseigne par enseigne, et sa dernière vente. */
export interface MemoireBis {
  enseignes: ReadonlyMap<string, LigneBis>;
  vente: LigneBis | undefined;
  regles: readonly RegleBanque[];
  /** Les véhicules sont des utilitaires : la TVA du carburant se récupère en entier. */
  utilitaires: boolean;
  /** Les années qui ont des bulletins de paie : leurs salaires sont déjà des charges. */
  paies: ReadonlySet<string>;
}

const parDate = (a: LigneBis, b: LigneBis): number =>
  cmp(a.date ?? '', b.date ?? '') || cmp(a.numero ?? '', b.numero ?? '');

export function memoireBis(d: Dossier): MemoireBis {
  const enseignes = new Map<string, LigneBis>();
  let vente: LigneBis | undefined;
  const validees = d.banqueBis.filter((l) => l.validee && !l.retiree && l.ventilation?.length);
  for (const l of validees.sort(parDate)) {
    const cle = cleEnseigne(l);
    if (cle) enseignes.set(cle, l);
    if (num(l.montant) > 0 && l.ventilation?.every((v) => /^70/.test(v.compte ?? ''))) vente = l;
  }
  return {
    enseignes,
    vente,
    regles: d.cfg.regles ?? [],
    utilitaires: utilitaires(d.cfg),
    paies: new Set(d.paie.flatMap((p) => (p.mois ? [p.mois.slice(0, 4)] : []))),
  };
}

/** La répartition à montrer pour une ligne, et ce qu'elle vaut. */
export interface PropositionBis {
  parts: PartSaisie[];
  etat: EtatBis;
  raison: string;
}

/** La même répartition pour un autre montant : mêmes comptes, mêmes taux, mêmes proportions. */
export function repartirComme(V: readonly VentilationBis[], montant: Nombre): PartSaisie[] {
  const L = partsSaisies(V);
  const total = r2(Math.abs(num(montant)));
  const avant = L.reduce((s, p) => s + p.ttc, 0);
  if (!L.length || !avant) return [];
  let reste = total;
  return L.map((p, i) => {
    const ttc = i === L.length - 1 ? reste : r2((total * p.ttc) / avant);
    reste = r2(reste - ttc);
    // le montant de TVA d'avant est repris s'il suit le montant payé, sinon recalculé avec le taux
    const tva = ttc === p.ttc ? p.tva : p.tva ? tvaDe(ttc, p.taux, p.recup) : 0;
    return { ...p, ttc, tva };
  });
}

const seule = (
  montant: Nombre,
  compte: string,
  taux: number,
  recup: RecupBis = 'oui',
): PartSaisie[] => {
  const ttc = r2(Math.abs(num(montant)));
  return [{ compte, libelle: '', ttc, taux, tva: tvaDe(ttc, taux, recup), recup }];
};

/** Sans bulletin dans le dossier, un salaire ou une cotisation est une charge au moment où elle est payée. */
const SANS_BULLETIN: Readonly<Record<string, string>> = {
  '421': '6411',
  '431': '6451',
  '437': '6452',
};

/** La répartition proposée pour une ligne qui n'en a pas encore, et la raison. */
export function proposerBis(l: LigneBis, M: MemoireBis): PropositionBis {
  const m = num(l.montant);
  const libelle = l.libelle ?? '';
  const connue = M.enseignes.get(cleEnseigne(l));
  if (connue?.ventilation) {
    const parts = repartirComme(connue.ventilation, m);
    if (parts.length)
      return {
        parts,
        etat: parts.length > 1 ? 'verifier' : 'sur',
        raison: parts.length > 1 ? 'répartie comme la dernière fois' : 'comme la dernière fois',
      };
  }
  const nom = tvaParNom(libelle);
  const b: LigneBanque = { id: l.id, libelle, montant: m, lien: null };
  const s = suggest(b, [], {}, M.regles);
  const salaire = m < 0 && /\bsalaires?\b|\bpaies?\b|\btese\b/i.test(libelle);
  const compte =
    s?.why === 'ta règle'
      ? compteDe(s.v.slice(6))
      : (nom?.compte ??
        (salaire ? '421' : s && s.why !== 'encaissement' ? compteDe(s.v.slice(6)) : undefined));
  if (!compte) {
    if (m < 0) {
      return {
        parts: seule(m, '471', 0),
        etat: 'inconnu',
        raison: 'je ne reconnais pas ce nom : choisis le compte',
      };
    }
    const parts = M.vente?.ventilation ? repartirComme(M.vente.ventilation, m) : [];
    return parts.length
      ? { parts, etat: 'verifier', raison: 'comme ta dernière vente' }
      : {
          parts: seule(m, '707', 20),
          etat: 'verifier',
          raison: 'encaissement : vente au taux normal, change-le si besoin',
        };
  }
  const charge = SANS_BULLETIN[compte];
  if (charge && !M.paies.has((l.date ?? '').slice(0, 4))) {
    return {
      parts: seule(m, charge, 0),
      etat: 'verifier',
      raison: 'aucun bulletin de paie dans le dossier : la charge est comptée quand elle est payée',
    };
  }
  const T = tvaEnseigne(libelle, compte, M.utilitaires);
  const rembourse = m > 0 && /^[26]/.test(compte);
  return {
    parts: seule(m, compte, T.taux, T.recup),
    etat: T.sur && !rembourse ? 'sur' : 'verifier',
    raison: rembourse ? 'remboursement : le compte et la TVA de l’achat, en moins' : T.note,
  };
}

/** La répartition d'une ligne : la sienne, sinon celle que le logiciel propose. */
export function lireBis(l: LigneBis, M: MemoireBis): PropositionBis {
  const parts = partsSaisies(l.ventilation);
  const juste = r2(parts.reduce((s, p) => s + p.ttc, 0)) === r2(Math.abs(num(l.montant)));
  if (parts.length && juste) {
    if (l.validee) return { parts, etat: 'validee', raison: '' };
    if (l.origine !== 'banque') return { parts, etat: 'sur', raison: 'TVA de la facture' };
    // seul le compte vient de Banque : la TVA est celle que le logiciel propose
    const T = tvaEnseigne(l.libelle ?? '', parts[0]?.compte ?? '', M.utilitaires);
    return { parts, etat: T.sur ? 'sur' : 'verifier', raison: 'classée dans Banque · ' + T.note };
  }
  return proposerBis(l, M);
}

// ───────────── Écran ─────────────

export interface LigneEcranBis extends PropositionBis {
  l: LigneBis;
  m: number;
  journal: JournalBis;
  enseigne: string;
}
export interface EcranBis {
  /** Les lignes de la période, de la plus récente à la plus ancienne. */
  lignes: LigneEcranBis[];
  encaissements: number;
  depenses: number;
  /** Combien de lignes dans chaque état. */
  etats: Readonly<Record<EtatBis, number>>;
  manquants: number;
  /** « 12 lignes à valider » ou « Toutes les lignes … sont validées. » */
  phrase: string;
  /** Les lignes retirées de la période. */
  retirees: LigneBis[];
}

/** Les lignes de Banque bis de la période, avec leur répartition. */
export function ecranBis(d: Dossier, y: number, q: number): EcranBis {
  const M = memoireBis(d);
  const periode = d.banqueBis.filter((l) => inQ(l.date, y, q)).sort((a, b) => parDate(b, a));
  const lignes = periode
    .filter((l) => !l.retiree)
    .map((l) => ({
      ...lireBis(l, M),
      l,
      m: num(l.montant),
      journal: journalBis(l),
      enseigne: enseigneDe(l.libelle),
    }));
  const etats: Record<EtatBis, number> = { validee: 0, sur: 0, verifier: 0, inconnu: 0 };
  for (const x of lignes) etats[x.etat]++;
  const reste = lignes.length - etats.validee;
  const somme = (f: (m: number) => boolean): number =>
    r2(lignes.reduce((s, x) => (f(x.m) ? s + Math.abs(x.m) : s), 0));
  return {
    lignes,
    encaissements: somme((m) => m > 0),
    depenses: somme((m) => m < 0),
    etats,
    manquants: lignes.filter((x) => x.l.papierManquant).length,
    phrase: !lignes.length
      ? 'Aucune ligne ' + (q ? 'ce trimestre' : 'cette année')
      : reste
        ? `${reste} ligne${reste > 1 ? 's' : ''} à valider sur ${lignes.length}`
        : 'Toutes les lignes ' + (q ? 'du trimestre' : 'de l’année') + ' sont validées',
    retirees: periode.filter((l) => l.retiree),
  };
}

/** Ce qu'il reste à faire dans Banque bis, pour la liste des clients d'un comptable. */
export function pointsBis(
  d: Dossier,
  y: number,
): { lvl: 'bad' | 'warn'; txt: string; go: 'situation'; n: number }[] {
  const { lignes, etats, manquants } = ecranBis(d, y, 0);
  const s = (n: number): string => (n > 1 ? 's' : '');
  const points = [
    { lvl: 'bad', n: etats.inconnu, txt: `ligne${s(etats.inconnu)} de Banque bis sans compte` },
    {
      lvl: 'warn',
      n: etats.sur + etats.verifier,
      txt: `ligne${s(etats.sur + etats.verifier)} de Banque bis à valider`,
    },
    { lvl: 'warn', n: manquants, txt: `papier${s(manquants)} manquant${s(manquants)}` },
  ] as const;
  return lignes.length
    ? points.filter((p) => p.n).map((p) => ({ ...p, txt: `${p.n} ${p.txt}`, go: 'situation' }))
    : [];
}

/** Les autres lignes de la même enseigne, dans le même sens, qui attendent encore d'être validées. */
export function memeEnseigne(d: Dossier, l: LigneBis): LigneBis[] {
  const cle = cleEnseigne(l);
  return cle
    ? d.banqueBis.filter((x) => x.id !== l.id && !x.validee && !x.retiree && cleEnseigne(x) === cle)
    : [];
}

/** La liste d'un mois à cocher avec les papiers : numéro, date, nom, montant. */
export function listeBis(
  d: Dossier,
  mois: string,
): { titre: string; lignes: (string | number)[][] } {
  const L = d.banqueBis
    .filter((l) => !l.retiree && (l.date ?? '').startsWith(mois))
    .sort((a, b) => cmp(a.numero ?? '', b.numero ?? ''));
  return {
    titre: `Pièces de ${MOIS[+mois.slice(5, 7) - 1] ?? ''} ${mois.slice(0, 4)}`,
    lignes: [
      ['N° de pièce', 'Date', 'Nom', 'Montant', 'Papier'],
      ...L.map((l) => [
        l.numero ?? '',
        frDate(l.date),
        l.libelle ?? '',
        r2(num(l.montant)),
        l.papierManquant ? 'MANQUANT' : '',
      ]),
    ],
  };
}

// ───────────── Saisir et valider ─────────────

const aEnregistrer = (parts: readonly PartSaisie[]): VentilationBis[] =>
  parts.map((p) => ({
    compte: p.compte,
    ...(p.libelle.trim() ? { libelle: p.libelle.trim() } : {}),
    ttc: p.ttc,
    taux: p.taux,
    tva: p.tva,
    // une vente n'a pas de TVA à récupérer
    recup: compteVente(p.compte) ? 'oui' : p.recup,
  }));

/** Ce que tape le comptable pour une ligne. */
export interface SaisieBis {
  date: string;
  libelle: string;
  /** Négatif pour une dépense. */
  montant: number;
  journal: JournalBis;
  parts: PartSaisie[];
  /** Vide : le logiciel donne le suivant. */
  numero?: string;
  note?: string;
}

/** Enregistre une ligne tapée ou corrigée par le comptable : elle est validée. */
export function enregistrerBis(avant: LigneBis | null, s: SaisieBis): ResultatSaisie {
  const numero = (s.numero ?? '').trim();
  const donnees = {
    date: s.date,
    libelle: s.libelle.trim(),
    montant: s.montant,
    journal: s.journal,
    ventilation: aEnregistrer(s.parts),
    validee: true,
    ...(numero ? { numero } : {}),
    ...(s.note === undefined ? {} : { note: s.note.trim() }),
  };
  const refus = refusLigneBis(donnees);
  if (refus) return { ok: false, message: refus };
  return {
    ok: true,
    modifications: [
      avant ? modifier('banqueBis', avant.id, donnees) : ajouter('banqueBis', donnees),
    ],
    message: messagesBis.enregistree,
  };
}

/** Valide des lignes telles qu'elles sont proposées. Une ligne sans compte attend le comptable. */
export function validerBis(d: Dossier, ids: readonly string[]): Modification[] {
  const M = memoireBis(d);
  const choisis = new Set(ids);
  return d.banqueBis
    .filter((l) => choisis.has(l.id) && !l.validee && !l.retiree)
    .flatMap((l) => {
      const { parts, etat } = lireBis(l, M);
      return etat === 'inconnu'
        ? []
        : [modifier('banqueBis', l.id, { ventilation: aEnregistrer(parts), validee: true })];
    });
}

/** Range et valide d'un coup d'autres lignes comme celle-ci : mêmes comptes, mêmes taux. */
export const validerComme = (
  parts: readonly PartSaisie[],
  lignes: readonly LigneBis[],
): Modification[] =>
  lignes.map((l) =>
    modifier('banqueBis', l.id, {
      ventilation: aEnregistrer(repartirComme(aEnregistrer(parts), l.montant)),
      validee: true,
    }),
  );

export const retirerBis = (l: LigneBis): Modification[] => [
  modifier('banqueBis', l.id, { retiree: true }),
];
export const remettreBis = (l: LigneBis): Modification[] => [
  modifier('banqueBis', l.id, { retiree: false }),
];

// ───────────── Relevé bancaire ─────────────

export const empreinteBis = (l: { date?: string; montant?: Nombre; libelle?: string }): string =>
  [l.date, r2(num(l.montant)), normTxt(l.libelle)].join('|');

type Ressemblante = { date?: string; montant?: Nombre; libelle?: string };
/** Range les lignes qui se ressemblent : deux achats identiques le même jour sont deux lignes. */
export function semblables<T extends Ressemblante>(L: readonly T[]): Map<string, T[]> {
  const C = new Map<string, T[]>();
  for (const l of L) {
    const cle = empreinteBis(l);
    const suite = C.get(cle);
    if (suite) suite.push(l);
    else C.set(cle, [l]);
  }
  return C;
}

/** Ajoute les opérations d'un relevé, dans l'ordre des dates ; celles déjà là sont ignorées. */
export function importerBis(
  d: Dossier,
  operations: readonly OperationLue[],
  journal: JournalBis = 'banque',
): { modifications: Modification[]; doublons: number } {
  const deja = semblables(d.banqueBis.filter((l) => journalBis(l) === journal));
  const nouvelles = operations.filter((o) => !deja.get(empreinteBis(o))?.pop());
  return {
    modifications: [...nouvelles]
      .sort((a, b) => cmp(a.date, b.date))
      .map((o) =>
        ajouter('banqueBis', {
          date: o.date,
          libelle: o.libelle.trim() || 'Sans libellé',
          montant: o.montant,
          journal,
        }),
      ),
    doublons: operations.length - nouvelles.length,
  };
}

// ───────────── De Banque à Banque bis ─────────────

/** Le taux qui explique une TVA, à quelques centimes près. */
const tauxDe = (ht: number, tva: number): number =>
  !tva
    ? 0
    : ([...TAUX_BIS].sort(
        (a, b) => Math.abs((ht * a) / 100 - tva) - Math.abs((ht * b) / 100 - tva),
      )[0] as number);

type Repris = Pick<LigneBis, 'ventilation' | 'origine'>;

/** Ce que Banque sait déjà d'une opération : la vraie TVA de sa facture, ou seulement son compte. */
function classementRepris(d: Dossier, b: LigneBanque): Repris {
  const m = num(b.montant);
  const total = r2(Math.abs(m));
  const part = (compte: string, ht: number, tva: number, recup: RecupBis = 'oui'): PartSaisie => ({
    compte,
    libelle: '',
    ttc: r2(ht + tva),
    taux: tauxDe(ht, tva),
    tva: r2(tva),
    recup,
  });
  /** La TVA d'un document se répartit entre ses comptes, au prorata de leur hors taxe. */
  const document = (V: { compte: string; ht: number }[], tva: number): PartSaisie[] => {
    const ht = V.reduce((s, v) => s + v.ht, 0);
    let reste = tva;
    return V.map((v, i) => {
      const t = i === V.length - 1 ? reste : ht ? r2((tva * v.ht) / ht) : 0;
      reste = r2(reste - t);
      return part(v.compte, v.ht, t);
    });
  };
  /** Un paiement partiel, ou l'acompte d'une facture, prend sa part de chaque compte. */
  const pour = (parts: PartSaisie[], origine: 'facture' | 'banque' = 'facture'): Repris => {
    const V = aEnregistrer(repartirComme(aEnregistrer(parts), total));
    return V.length && !refusPartsBis(m, V) ? { ventilation: V, origine } : {};
  };
  const lien = b.lien;
  if (lien?.type === 'buy') {
    const a = d.achats.find((x) => x.id === lien.id);
    if (!a || a.type === 'import' || m >= 0) return {};
    return pour(document(ventilationAchat(a), buyT(a).tva));
  }
  if (lien?.type === 'inv') {
    const ids = lien.ids?.length ? lien.ids : [lien.id];
    const F = d.factures.filter((f) => ids.includes(f.id));
    if (!F.length || m <= 0) return {};
    return pour(F.flatMap((f) => document(ventilationVente(f), invT(f).tva)));
  }
  if (lien?.type === 'other') {
    const V = ventilationBanque(d, b);
    if (V) return pour(V.map((v) => part(v.compte, v.ht, v.tva)));
    const compte = compteDe(lien.id);
    if (!compte || compte === '471') return {};
    const T = tvaEnseigne(b.libelle ?? '', compte, utilitaires(d.cfg));
    // la vraie TVA quand la facture est dans le dossier, sinon la proposition ; et ce qu'on en récupère
    const R = recuperationBanque(d, b);
    const lue = m < 0 ? R.lue || pieceTva(d, b) : 0;
    if (!lue) return pour(seule(m, compte, T.taux, T.recup), 'banque');
    const recup = R.recup !== 'oui' ? R.recup : T.recup === 'auto' ? 'oui' : T.recup;
    return pour([part(compte, total - lue, lue, recup)], recup === 'oui' ? 'facture' : 'banque');
  }
  return {};
}

/** Ce que Banque bis reprend de Banque. */
export interface RepriseBis {
  modifications: Modification[];
  /** Lignes ajoutées. */
  ajoutees: number;
}

/**
 * Les opérations de Banque qui ne sont pas encore dans Banque bis, avec ce qui y est déjà classé.
 * Une opération déjà saisie à la main, ou déjà lue dans un relevé, est reconnue et pas ajoutée deux
 * fois. Rien d'autre n'est touché : ni Banque, ni les lignes déjà là.
 */
export function depuisBanque(d: Dossier): RepriseBis {
  const prises = new Set(d.banqueBis.flatMap((l) => (l.banqueId ? [l.banqueId] : [])));
  const libres = semblables(d.banqueBis.filter((l) => !l.banqueId && journalBis(l) === 'banque'));
  const modifications: Modification[] = [];
  let ajoutees = 0;
  const nouvelles = d.banque
    .filter((b) => !prises.has(b.id) && DATE.test(b.date ?? '') && r2(num(b.montant)))
    .sort((a, b) => cmp(a.date ?? '', b.date ?? '') || cmp(a.id, b.id));
  for (const b of nouvelles) {
    const deja = libres.get(empreinteBis(b))?.shift();
    if (deja) {
      modifications.push(modifier('banqueBis', deja.id, { banqueId: b.id }));
      continue;
    }
    ajoutees++;
    modifications.push(
      ajouter('banqueBis', {
        date: b.date,
        libelle: (b.libelle ?? '').trim().slice(0, 500) || 'Sans libellé',
        montant: r2(num(b.montant)),
        journal: 'banque',
        banqueId: b.id,
        ...classementRepris(d, b),
        ...(b.justif ? { justif: { id: b.justif.id, name: b.justif.name } } : {}),
      }),
    );
  }
  return { modifications, ajoutees };
}
