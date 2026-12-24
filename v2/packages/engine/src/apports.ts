/**
 * Ce que chaque associé a apporté pour former le capital : de l'argent (apport
 * en numéraire) ou des biens (apport en nature : véhicule, matériel, stock…).
 *
 * Les deux ne se comptabilisent pas pareil. L'argent arrive en banque et solde
 * le compte 45615. Un bien entre directement dans ce que possède la société, en
 * face du compte 45611 (plan comptable général, comptes 456 et 4561) : il n'y a
 * aucun mouvement de banque à attendre. Il s'amortit ensuite sur sa valeur
 * d'apport, comme un bien acheté sur son prix d'achat (article 38 quinquies de
 * l'annexe III au CGI).
 *
 * Un bien durable apporté est une fiche d'immobilisation qui porte la clé de
 * l'associé (`apporteur`) : il n'est écrit qu'à un seul endroit.
 */
import { ouvYear } from './bilan';
import { estDate, frDate, inYear } from './dates';
import { type SaisieImmo, dureeProposee, enregistrerImmo } from './fin-annee';
import { formeEtCapital, nomAssocie } from './forme-societe';
import { immoLab } from './immobilisations';
import {
  type Modification,
  type ResultatSaisie,
  ajouter,
  modifier,
  regler,
  supprimer,
} from './modifications';
import { num, r2 } from './nombres';
import { compteDe } from './plan-comptable';
import { eur } from './texte';
import type { Associe, Dossier, Immobilisation, LigneBanque, Ouverture } from './types';

/** Le capital connu : celui du bilan de départ, sinon celui écrit sur les factures. */
export const capitalConnu = (d: Dossier): number =>
  num(d.ouv.capital) || (formeEtCapital(d.cfg.forme ?? '').capital ?? 0);

/** La société a été créée pendant le premier exercice suivi ici. */
const estNouvelle = (d: Dossier): boolean => d.ouv.nouvelle === 'oui';

// ───────────── Qui a apporté quoi ─────────────

/**
 * Les associés, chacun avec sa clé. Elle relie un bien à celui qui l'a apporté,
 * même si la liste change d'ordre : une clé déjà donnée ne change plus.
 */
export function associesAvecCle(d: Dossier): Associe[] {
  const numero = (c: string | undefined): number => Number((c ?? '').replace(/\D/g, '')) || 0;
  const L = d.fiscal.associes ?? [];
  let n = Math.max(0, ...L.map((a) => numero(a.cle)), ...d.immos.map((i) => numero(i.apporteur)));
  return L.map((a) => (a.cle ? a : { ...a, cle: 'a' + ++n }));
}

const valeurs = (L: readonly Immobilisation[]): number =>
  r2(L.reduce((s, i) => s + num(i.valeur), 0));

/** Les biens durables apportés, tous associés confondus. */
const biensApportes = (d: Dossier): Immobilisation[] => d.immos.filter((i) => i.apporteur);
const stockApporte = (L: readonly Associe[]): number =>
  r2(L.reduce((s, a) => s + num(a.apportStock), 0));

export interface ApportsAssocie {
  rang: number;
  cle: string;
  nom: string;
  parts: number;
  /** Ce que valent ses parts (`null` tant que le capital ou le nombre de parts manque). */
  valeurParts: number | null;
  argent: number;
  stock: number;
  biens: Immobilisation[];
  /** Biens durables et stock. */
  nature: number;
  total: number;
  /** Quelque chose a été rempli pour lui. */
  rempli: boolean;
}

export interface Apports {
  lignes: ApportsAssocie[];
  argent: number;
  stock: number;
  /** Valeur des biens durables, y compris ceux d'un associé parti depuis. */
  biens: number;
  /** Biens durables et stock. */
  nature: number;
  total: number;
  capital: number;
  /** Rien n'a encore été rempli. */
  vide: boolean;
  juste: boolean;
  /** Où on en est, en une phrase. */
  phrase: string;
}

/**
 * Les apports de chaque associé, comparés au capital.
 *
 * @param capital le capital en train d'être tapé, s'il est différent de celui qui est enregistré
 */
export function apportsDe(d: Dossier, capital: number = capitalConnu(d)): Apports {
  const parts = num(d.fiscal.parts);
  const L = associesAvecCle(d);
  const lignes = L.map((a, rang): ApportsAssocie => {
    const biens = d.immos.filter((i) => i.apporteur === a.cle);
    const argent = num(a.apportArgent);
    const stock = num(a.apportStock);
    const nature = r2(valeurs(biens) + stock);
    return {
      rang,
      cle: a.cle as string,
      nom: nomAssocie(a) || 'Sans nom',
      parts: num(a.parts),
      valeurParts: parts > 0 && capital > 0 ? r2((num(a.parts) / parts) * capital) : null,
      argent,
      stock,
      biens,
      nature,
      total: r2(argent + nature),
      rempli: dit(a.apportArgent) || dit(a.apportStock) || biens.length > 0,
    };
  });
  const argent = r2(lignes.reduce((s, l) => s + l.argent, 0));
  const stock = stockApporte(L);
  const biens = valeurs(biensApportes(d));
  const nature = r2(stock + biens);
  const total = r2(argent + nature);
  const vide = !lignes.some((l) => l.rempli) && !nature;
  const ecart = r2(capital - total);
  const juste = !vide && capital > 0 && Math.abs(ecart) < 0.01;
  const phrase = vide
    ? 'Dis ce que chacun a apporté : de l’argent, ou des biens (véhicule, matériel, stock…).'
    : !capital
      ? `${eur(total)} apportés en tout. Il manque le capital pour comparer.`
      : juste
        ? `Ça tombe juste : ${composition(argent, nature)}, soit le capital de ${eur(capital)}.`
        : ecart > 0
          ? `${eur(total)} apportés sur un capital de ${eur(capital)} : il reste ${eur(ecart)} à répartir.`
          : `${eur(total)} apportés pour un capital de ${eur(capital)} : c'est ${eur(-ecart)} de trop.`;
  return { lignes, argent, stock, biens, nature, total, capital, vide, juste, phrase };
}

/** Une valeur a été donnée, même zéro. */
const dit = (v: unknown): boolean => v !== undefined && v !== null && v !== '';

/** « 5 000 € en argent et 5 000 € de biens » */
const composition = (argent: number, nature: number): string =>
  [argent && `${eur(argent)} en argent`, nature && `${eur(nature)} de biens`]
    .filter(Boolean)
    .join(' et ');

/**
 * Ce que l'associé ouvert dans sa fenêtre a apporté, comparé à la valeur de ses
 * parts pendant la saisie.
 */
export function controleAssocie(
  d: Dossier,
  s: { parts: string; apportArgent: string; apportStock: string },
  biens: readonly SaisieBien[],
): { phrase: string; juste: boolean; argent: number | null } {
  const nature = r2(num(s.apportStock) + biens.reduce((t, b) => t + num(b.valeur), 0));
  const total = r2(num(s.apportArgent) + nature);
  const toutes = num(d.fiscal.parts);
  const capital = capitalConnu(d);
  const debut = total ? `En tout : ${composition(num(s.apportArgent), nature)}.` : '';
  if (!toutes || !capital || !num(s.parts)) return { phrase: debut, juste: false, argent: null };
  const mot = d.fiscal.nature === 'parts' ? 'parts' : 'actions';
  const valeur = r2((num(s.parts) / toutes) * capital);
  const ecart = r2(valeur - total);
  const juste = Math.abs(ecart) < 0.01;
  const suite = juste
    ? `C'est bien la valeur de ses ${mot} (${eur(valeur)}).`
    : `Ses ${mot} valent ${eur(valeur)} : ${ecart > 0 ? 'il manque' : 'il y a en trop'} ${eur(Math.abs(ecart))}.`;
  const argent = r2(valeur - nature);
  return {
    phrase: [debut, suite].filter(Boolean).join(' '),
    juste,
    // un seul clic met en argent ce qui reste
    argent: !juste && argent >= 0 ? argent : null,
  };
}

/** Ce que deviennent l'argent et les biens apportés, selon l'âge de la société. */
export const aideApports = (d: Dossier): string =>
  d.ouv.annee && !estNouvelle(d)
    ? `Ta société existait déjà avant ${d.ouv.annee} : ces apports sont compris dans ton bilan de départ. Un bien ajouté ici rejoint aussi tes immobilisations, pour son amortissement.`
    : "L'argent arrive en banque. Un bien n'y passe pas : il entre directement dans les immobilisations de la société, et s'amortit sur la valeur écrite dans les statuts.";

/** Où vont les biens apportés quand on tape le bilan de départ à la main. */
export function aideBiensDepart(d: Dossier, nouvelle: boolean, annee: number): string {
  const biens = valeurs(biensApportes(d));
  if (!biens) return '';
  return nouvelle
    ? `Les biens apportés (${eur(biens)}) entrent tout seuls dans le bilan : ne les retape pas.`
    : `Les biens apportés (${eur(biens)}) doivent être compris dans la ligne « Matériel et logiciels, prix d’achat ». Si ta société a été créée en ${annee}, choisis plutôt « Ma société vient d'être créée » : ils se rangent tout seuls.`;
}

// ───────────── Société créée pendant l'exercice : son bilan de départ ─────────────

/** Ce qui fait le bilan de départ d'une société qui vient d'être créée. */
interface Composition {
  capital: number;
  stock: number;
  biens: number;
}

const compositionDe = (d: Dossier): Composition => ({
  capital: capitalConnu(d),
  stock: stockApporte(d.fiscal.associes ?? []),
  biens: valeurs(biensApportes(d)),
});

/** L'argent que les associés doivent verser : le capital moins les biens. */
const argentDe = (c: Composition): number => r2(c.capital - c.stock - c.biens);

/** L'argent des associés que le bilan de départ attend encore en banque. */
export const argentAttendu = (d: Dossier): number =>
  r2(num(d.ouv.capitalNonVerse) - (estNouvelle(d) ? valeurs(biensApportes(d)) : 0));

/**
 * Le bilan de départ d'une société créée pendant l'exercice : son capital, et
 * en face ce que les associés doivent (compte 456). Un bien durable y reste
 * jusqu'à son écriture d'apport, l'argent jusqu'à son arrivée en banque. Le
 * stock apporté est déjà compté : c'est le stock de départ des fiches produits.
 */
export function ouvertureNouvelle(d: Dossier, annee: number, dansReleves: boolean): Ouverture {
  const c = compositionDe(d);
  const argent = argentDe(c);
  const nonVerse = r2(dansReleves ? argent + c.biens : c.biens);
  return {
    annee,
    nouvelle: 'oui',
    capital: c.capital,
    ...(nonVerse ? { capitalNonVerse: nonVerse } : {}),
    ...(!dansReleves && argent ? { banque: argent } : {}),
  };
}

/** Le bilan de départ quand le capital ou les biens apportés changent. */
function ouvertureSuivie(
  O: Readonly<Ouverture>,
  avant: Composition,
  apres: Composition,
): Ouverture {
  const n: Ouverture = { ...O, capital: apres.capital };
  if (O.nouvelle !== 'oui') return n;
  const change = (f: (c: Composition) => number): number => r2(f(apres) - f(avant));
  const poser = (k: 'capitalNonVerse' | 'banque', plus: number): void => {
    const v = r2(num(O[k]) + plus);
    if (v) n[k] = v;
    else delete n[k];
  };
  // l'argent est déjà en banque au départ : c'est elle qui change ; sinon il est encore attendu
  if (num(O.banque) && r2(num(O.capitalNonVerse) - avant.biens) <= 0) {
    poser(
      'capitalNonVerse',
      change((c) => c.biens),
    );
    poser('banque', change(argentDe));
  } else {
    poser(
      'capitalNonVerse',
      change((c) => c.capital - c.stock),
    );
  }
  return n;
}

/** Le bilan de départ avec un nouveau capital. */
export const ouvertureAvecCapital = (d: Dossier, capital: number): Ouverture => {
  const c = compositionDe(d);
  return ouvertureSuivie(d.ouv, { ...c, capital: num(d.ouv.capital) }, { ...c, capital });
};

/** Le bilan de départ suit quand les biens apportés changent. */
function suivreBiens(d: Dossier, apres: { stock?: number; biens?: number }): Modification[] {
  const c = compositionDe(d);
  const n = { ...c, ...apres };
  return estNouvelle(d) && (n.stock !== c.stock || n.biens !== c.biens)
    ? [regler('ouverture', ouvertureSuivie(d.ouv, c, n))]
    : [];
}

/** Une liste d'associés remplacée d'un coup : le bilan de départ suit le stock qu'ils ont apporté. */
export function suivreAssocies(
  d: Dossier,
  M: readonly Modification[],
  associes: readonly Associe[],
): Modification[] {
  const estOuverture = (m: Modification): boolean => m.op === 'regler' && m.reglage === 'ouverture';
  const deja = M.find(estOuverture);
  const ouv = (deja && 'donnees' in deja ? deja.donnees : d.ouv) as Ouverture;
  const S = suivreBiens({ ...d, ouv }, { stock: stockApporte(associes) });
  return S.length ? [...M.filter((m) => !estOuverture(m)), ...S] : [...M];
}

/**
 * Les biens ne peuvent pas valoir plus que le capital d'une société qui vient
 * d'être créée : une prime d'apport se passe avec un comptable.
 */
export function refusBiens(
  d: Dossier,
  apres: { capital?: number; stock?: number; biens?: number } = {},
): string {
  const c = { ...compositionDe(d), ...apres };
  return c.capital > 0 && argentDe(c) < 0
    ? `Les biens apportés valent ${eur(r2(c.stock + c.biens))} : c'est plus que le capital (${eur(c.capital)}). Vérifie leur valeur dans les statuts ; s'ils parlent d'une prime d'apport, vois avec ton expert-comptable.`
    : '';
}

/** Un bien apporté avant le premier exercice d'une société nouvelle n'entrerait dans aucun compte. */
export function refusDateApport(annee: number, date: string, libelle: string): string {
  return date < `${annee}-01-01`
    ? `${libelle} : la date d'apport (${frDate(date)}) est avant le 1er janvier ${annee}, début du premier exercice suivi ici.`
    : '';
}

/** Ce qui empêche d'enregistrer la société comme créée pendant `annee`. */
export const refusNouvelle = (d: Dossier, annee: number): string =>
  refusBiens(d) ||
  (biensApportes(d)
    .map((i) => refusDateApport(annee, String(i.dateAcq ?? ''), String(i.libelle)))
    .find(Boolean) ??
    '');

/** Le stock apporté est compté dans le bilan de départ : il ne disparaît pas avec l'associé. */
export function refusRetrait(d: Dossier, a: Associe | undefined): string {
  const stock = num(a?.apportStock);
  return a && stock && estNouvelle(d)
    ? `${nomAssocie(a)} a apporté ${eur(stock)} de stock. Enlève d'abord ce montant de sa fiche, ou mets-le chez un autre associé.`
    : '';
}

/** « Société créée en 2026 : 5 000 € en argent et 5 000 € de biens ». */
export function phraseNouvelle(d: Dossier, annee: number): string {
  const c = compositionDe(d);
  return `Société créée en ${annee} : ${
    c.stock || c.biens ? composition(argentDe(c), r2(c.stock + c.biens)) : 'seulement le capital'
  }`;
}

// ───────────── L'argent arrivé en banque ─────────────

export interface Versement {
  id: string;
  date: string;
  montant: number;
  compte: string;
}

/**
 * L'arrivée de l'argent des associés sur les relevés de la première année : le
 * tout en une fois, sinon des opérations qui parlent du capital, sinon un
 * versement par associé, au montant de chacun.
 */
export function versementsCapital(d: Dossier, annee: number): Versement[] {
  const A = apportsDe(d);
  const argent = r2(A.capital - A.nature);
  if (!A.capital || argent <= 0) return [];
  const recus = d.banque
    .filter((b) => inYear(b.date, annee) && num(b.montant) > 0)
    .sort((x, y) => String(x.date).localeCompare(String(y.date)));
  const entier = recus.find((b) => r2(num(b.montant)) === argent);
  const nommes = recus.filter((b) => /capital/i.test(String(b.libelle)));
  let trouves: LigneBanque[] = entier ? [entier] : nommes;
  if (!trouves.length) {
    const L = A.lignes.filter((l) => l.argent > 0);
    const pris: LigneBanque[] = [];
    for (const l of L) {
      const b = recus.find((x) => r2(num(x.montant)) === l.argent && !pris.includes(x));
      if (b) pris.push(b);
    }
    // un seul montant retrouvé peut être le paiement d'un client : il les faut tous
    if (L.length && pris.length === L.length && A.argent === argent) trouves = pris;
  }
  return trouves.map((b) => ({
    id: b.id,
    date: String(b.date),
    montant: num(b.montant),
    compte: b.lien?.type === 'other' ? (compteDe(b.lien.id) ?? '') : '',
  }));
}

/** « 2 000 € reçus le 05/01/2026 et 3 000 € reçus le 06/01/2026 » */
export const phraseVersements = (V: readonly Versement[]): string =>
  V.map((v) => `${eur(v.montant)} reçus le ${frDate(v.date)}`).join(' et ');

// ───────────── Saisie ─────────────

/** Un bien durable tel que la fenêtre d'un associé le montre. */
export interface SaisieBien {
  /** L'immobilisation, si elle existe déjà. */
  id: string | null;
  libelle: string;
  compte: string;
  valeur: string;
  /** Date de l'apport, AAAA-MM-JJ. */
  date: string;
}

export interface SaisieApports {
  biens: readonly SaisieBien[];
  /** Les biens enlevés de la liste, et s'ils doivent aussi quitter les immobilisations. */
  retires: readonly { id: string; supprimer: boolean }[];
}

export const messagesApports = {
  montant: 'Un apport ne peut pas être négatif.',
  bien: 'Dis ce qu’est le bien apporté (ex. : camionnette).',
  valeur: (libelle: string): string =>
    `${libelle} : tape sa valeur, celle écrite dans les statuts.`,
  date: (libelle: string): string => `${libelle} : il manque la date d'apport.`,
  repartis: 'Apports en argent enregistrés',
} as const;

const enTexte = (v: number): string => (v ? v.toFixed(2).replace('.', ',') : '');

export const saisieBien = (i: Immobilisation): SaisieBien => ({
  id: i.id,
  libelle: String(i.libelle ?? ''),
  compte: String(i.compte ?? ''),
  valeur: enTexte(num(i.valeur)),
  date: String(i.dateAcq ?? ''),
});

/** Les biens déjà apportés par l'associé de ce rang. */
export const biensDe = (d: Dossier, rang: number | null): SaisieBien[] =>
  rang === null ? [] : (apportsDe(d).lignes[rang]?.biens ?? []).map(saisieBien);

/** Les immobilisations qu'on peut rattacher à un associé : ni payées par la banque, ni apportées par un autre. */
export function biensRattachables(d: Dossier): Immobilisation[] {
  const presents = new Set((d.fiscal.associes ?? []).map((a) => a.cle).filter(Boolean));
  return d.immos.filter((i) => !i.bankId && !(i.apporteur && presents.has(i.apporteur)));
}

/** La date proposée pour un bien : celle d'un autre bien apporté, sinon celle du versement ou de la création. */
export function dateApport(d: Dossier): string {
  const autre = biensApportes(d)[0]?.dateAcq;
  if (autre) return autre;
  const creation = String(d.cfg.creation ?? '');
  if (estDate(creation)) return creation;
  return versementsCapital(d, ouvYear(d, 0))[0]?.date ?? '';
}

/**
 * Les biens d'un associé vers les immobilisations.
 *
 * @param stock le stock apporté par tous les associés, après enregistrement
 */
export function modificationsBiens(
  d: Dossier,
  cle: string,
  s: SaisieApports,
  stock: number,
): { refus: string } | { modifications: Modification[] } {
  const M: Modification[] = [];
  const nouvelle = estNouvelle(d);
  let biens = valeurs(biensApportes(d));
  for (const b of s.biens) {
    const libelle = b.libelle.trim();
    if (!libelle && !b.valeur.trim() && !b.id) continue;
    if (!libelle) return { refus: messagesApports.bien };
    const valeur = r2(num(b.valeur));
    if (!(valeur > 0)) return { refus: messagesApports.valeur(libelle) };
    if (!estDate(b.date)) return { refus: messagesApports.date(libelle) };
    const tard = nouvelle ? refusDateApport(ouvYear(d, 0), b.date, libelle) : '';
    if (tard) return { refus: tard };
    const avant = b.id ? d.immos.find((i) => i.id === b.id) : undefined;
    biens = r2(biens + valeur - (avant?.apporteur ? num(avant.valeur) : 0));
    const duree = num(dureeProposee(b.compte).duree);
    const donnees = {
      libelle,
      compte: b.compte,
      valeur,
      dateAcq: b.date,
      horsBanque: false,
      tva: 0,
      apporteur: cle,
    };
    if (!avant) {
      M.push(
        ajouter('immos', {
          ...donnees,
          dateService: b.date,
          duree,
          mode: 'lineaire',
          bankId: '',
          sortie: null,
        }),
      );
      continue;
    }
    const pareil =
      libelle === avant.libelle &&
      b.compte === avant.compte &&
      valeur === num(avant.valeur) &&
      b.date === avant.dateAcq &&
      cle === avant.apporteur;
    if (pareil) continue;
    M.push(
      modifier('immos', avant.id, {
        ...donnees,
        // la mise en service et la durée corrigées à la main sont gardées
        ...(!avant.dateService || avant.dateService === avant.dateAcq
          ? { dateService: b.date }
          : {}),
        ...(b.compte !== avant.compte ? { duree } : {}),
      }),
    );
  }
  for (const r of s.retires) {
    const avant = d.immos.find((i) => i.id === r.id);
    if (!avant) continue;
    if (avant.apporteur) biens = r2(biens - num(avant.valeur));
    M.push(r.supprimer ? supprimer('immos', r.id) : modifier('immos', r.id, { apporteur: '' }));
  }
  const refus = nouvelle ? refusBiens(d, { stock, biens }) : '';
  if (refus) return { refus };
  return { modifications: [...M, ...suivreBiens(d, { stock, biens })] };
}

/**
 * Ce qu'il faut savoir après avoir rattaché un bien à un associé d'une société
 * qui existait déjà : il doit être dans son bilan de départ, le logiciel ne l'y
 * ajoute pas.
 */
export function alerteBienAncien(d: Dossier): string {
  const O = d.ouv;
  return biensApportes(d).length && O.annee && !estNouvelle(d) && !num(O.immoBrut)
    ? `Ta société existait avant ${O.annee} : les biens apportés doivent être compris dans la ligne « Matériel et logiciels, prix d’achat » du bilan de départ, et elle est vide.`
    : '';
}

/** Un seul clic : ce qui manque à chaque associé pour valoir ses parts a été apporté en argent. */
export function proposerArgent(d: Dossier): { associes: Associe[]; montant: number } | null {
  const A = apportsDe(d);
  if (!A.lignes.length || A.juste) return null;
  const associes = associesAvecCle(d);
  let montant = 0;
  for (const l of A.lignes) {
    if (l.valeurParts === null) return null;
    const argent = r2(l.valeurParts - l.nature);
    if (argent < 0) return null;
    montant = r2(montant + argent - l.argent);
    associes[l.rang] = { ...(associes[l.rang] as Associe), apportArgent: argent };
  }
  // la proposition doit arriver pile au capital
  const total = r2(associes.reduce((s, a) => s + num(a.apportArgent), 0) + A.nature);
  return total === A.capital ? { associes, montant } : null;
}

export function accepterArgent(d: Dossier): ResultatSaisie {
  const P = proposerArgent(d);
  if (!P) return { ok: false, message: apportsDe(d).phrase };
  return {
    ok: true,
    modifications: [regler('fiscal', { ...d.fiscal, associes: P.associes })],
    message: messagesApports.repartis,
  };
}

// ───────────── Depuis Comptabilité › Immobilisations ─────────────

/** Le nom de l'associé qui a apporté ce bien (vide si la société l'a acheté). */
export function apporteurDe(d: Dossier, im: Immobilisation): string {
  if (!im.apporteur) return '';
  const a = associesAvecCle(d).find((x) => x.cle === im.apporteur);
  return (a && nomAssocie(a)) || 'un ancien associé';
}

/**
 * Enregistre la fiche d'une immobilisation, achetée ou apportée par un associé.
 *
 * @param apporteur la clé de l'associé, vide pour un achat
 */
export function enregistrerFicheImmo(
  d: Dossier,
  im: Immobilisation | null | undefined,
  s: SaisieImmo,
  bankId: string,
  apporteur: string,
): ResultatSaisie {
  // apporté : ni fournisseur à payer, ni TVA à récupérer
  const R = enregistrerImmo(im, apporteur ? { ...s, horsBanque: false, tva: 0 } : s, bankId);
  if (!R.ok || (!apporteur && !im?.apporteur)) return R;
  const valeur = r2(num(s.valeur));
  const biens = r2(
    valeurs(biensApportes(d)) - (im?.apporteur ? num(im.valeur) : 0) + (apporteur ? valeur : 0),
  );
  if (apporteur && estNouvelle(d)) {
    const refus =
      refusDateApport(ouvYear(d, 0), s.dateAcq, s.libelle.trim()) || refusBiens(d, { biens });
    if (refus) return { ok: false, message: refus };
  }
  const associes = associesAvecCle(d);
  const cleNeuve = apporteur && !d.fiscal.associes?.some((a) => a.cle === apporteur);
  return {
    ...R,
    modifications: [
      ...R.modifications.map((m) =>
        'donnees' in m ? { ...m, donnees: { ...m.donnees, apporteur } } : m,
      ),
      ...(cleNeuve ? [regler('fiscal', { ...d.fiscal, associes })] : []),
      ...suivreBiens(d, { biens }),
    ],
  };
}

/** Supprime une immobilisation ; si elle avait été apportée, le bilan de départ suit. */
export function supprimerImmo(d: Dossier, id: string): Modification[] {
  const im = d.immos.find((i) => i.id === id);
  return [
    supprimer('immos', id),
    ...(im?.apporteur
      ? suivreBiens(d, { biens: r2(valeurs(biensApportes(d)) - num(im.valeur)) })
      : []),
  ];
}

/** « Matériel de transport, 5 000 € » : un bien apporté en une ligne. */
export const bienEnClair = (i: Immobilisation): string =>
  `${i.libelle || immoLab(String(i.compte ?? ''))} (${eur(num(i.valeur))})`;
