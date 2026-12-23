/**
 * Suivi de la paie d'un salarié, ajouté par la v2 : matricule, numéro du
 * bulletin, congés payés, cumuls de l'année, champs définitifs de la fiche.
 *
 * Rien ici ne change le calcul du salaire : ce sont des mentions en plus sur
 * le bulletin, tirées des bulletins déjà enregistrés.
 */
import { CCN, ccnFor } from './conventions';
import { frDate } from './dates';
import { payT } from './ecritures';
import { num, r2, type Nombre } from './nombres';
import type { Bulletin, Dossier, FicheBulletin, Salarie } from './types';

// ───────────── Matricule ─────────────

/** Le modèle proposé : EMP001, EMP002… Les zéros de la fin sont la place du numéro. */
export const MODELE_MATRICULE = 'EMP000';

const MODELE = /^([\p{L}\p{N} _./-]*?)(0{1,8})$/u;

/** Le modèle à partir d'un préfixe (vide : le numéro seul) et du nombre de chiffres. */
export const modeleMatricule = (prefixe: string, chiffres: number): string =>
  prefixe.trim() + '0'.repeat(Math.min(8, Math.max(1, Math.trunc(chiffres) || 1)));

/** Le préfixe et le nombre de chiffres d'un modèle. */
export function lireModele(modele: string | null | undefined): {
  prefixe: string;
  chiffres: number;
} {
  const m = MODELE.exec(modele ?? '') ?? MODELE.exec(MODELE_MATRICULE);
  return { prefixe: m?.[1] ?? '', chiffres: m?.[2]?.length ?? 1 };
}

/** Le matricule numéro `n` : « EMP007 », ou « 7 » si la société a choisi le numéro seul. */
export function matricule(modele: string | null | undefined, n: number): string {
  const { prefixe, chiffres } = lireModele(modele);
  return prefixe + String(n).padStart(chiffres, '0');
}

/**
 * Le prochain matricule : après le plus grand déjà donné, y compris celui d'un
 * salarié supprimé dont il reste des bulletins. Un matricule ne sert qu'une fois.
 */
export function matriculeSuivant(d: Dossier): string {
  const { prefixe } = lireModele(d.cfg.matricule);
  const pris = [...d.salaries.map((s) => s.matricule), ...d.paie.map((p) => p.fiche?.matricule)];
  const numeros = pris.flatMap((m) => {
    if (!m?.startsWith(prefixe)) return [];
    const n = m.slice(prefixe.length);
    return /^\d{1,9}$/.test(n) ? [Number(n)] : [];
  });
  return matricule(d.cfg.matricule, Math.max(0, ...numeros) + 1);
}

// ───────────── Champs définitifs ─────────────

/** Une fois remplis et enregistrés, ces champs ne changent plus (sauf par un super administrateur). */
export const CHAMPS_DEFINITIFS = {
  matricule: 'le matricule',
  entree: "la date d'entrée",
  naissance: 'la date de naissance',
  secu: 'le n° de Sécurité sociale',
} as const;
export type ChampDefinitif = keyof typeof CHAMPS_DEFINITIFS;

const DEFINITIFS = Object.keys(CHAMPS_DEFINITIFS) as ChampDefinitif[];

export const estDefinitif = (cle: string): cle is ChampDefinitif =>
  Object.hasOwn(CHAMPS_DEFINITIFS, cle);

/** Les espaces ne comptent pas : « 1 85 01 … » est le même numéro que « 18501… ». */
const comparable = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s/g, '') : '');

/** Les champs définitifs déjà remplis que cette nouvelle fiche change. */
export const definitifsChanges = (
  ancienne: Partial<Salarie>,
  nouvelle: Partial<Salarie>,
): ChampDefinitif[] =>
  DEFINITIFS.filter(
    (k) => comparable(ancienne[k]) !== '' && comparable(ancienne[k]) !== comparable(nouvelle[k]),
  );

/** « Le matricule est définitif… », pour un enregistrement refusé. */
export const refusDefinitifs = (champs: readonly ChampDefinitif[]): string => {
  const noms = champs.map((k) => CHAMPS_DEFINITIFS[k]).join(', ');
  return (
    noms.charAt(0).toUpperCase() +
    noms.slice(1) +
    (champs.length > 1 ? ' sont définitifs' : ' est définitif') +
    ' : seul un super administrateur peut corriger.'
  );
};

/** La fiche avec les champs définitifs remis à leur valeur d'origine (import d'une DSN). */
export function garderDefinitifs<T extends Partial<Salarie>>(
  ancienne: Partial<Salarie>,
  nouvelle: T,
): T {
  const garde = { ...nouvelle };
  for (const k of definitifsChanges(ancienne, nouvelle)) Object.assign(garde, { [k]: ancienne[k] });
  return garde;
}

// ───────────── Congés payés ─────────────

/**
 * Jours ouvrables de congé acquis par mois de travail effectif : article
 * L3141-3 du Code du travail
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033020826).
 */
export const CONGES_PAR_MOIS = 2.5;

/** Un stagiaire ou un mandataire social n'est pas salarié : pas de congés acquis par défaut. */
const SANS_CONGES = /^stage|mandat/i;

/** Les jours proposés pour un mois : la règle générale, modifiable sur chaque bulletin. */
export const congesDuMois = (sal: Pick<Salarie, 'contrat'>): number =>
  SANS_CONGES.test(sal.contrat ?? '') ? 0 : CONGES_PAR_MOIS;

/** Vrai si la convention de la société confie les congés à une caisse (bâtiment et travaux publics). */
export function caisseDeConges(d: Dossier): boolean {
  const F = ccnFor(d.cfg.naf, d.cfg.idcc, d.salaries.length);
  return !!F.tp || F.ids.some((i) => !!CCN[i]?.cp);
}

/**
 * Le premier mois de la période de congés d'un bulletin : le 1er juin, ou le
 * 1er avril quand une caisse de congés est obligatoire. Article R3141-4 du Code
 * du travail (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033453122).
 */
export function debutPeriodeConges(mois: string, caisse: boolean): string {
  const [a, m] = mois.split('-').map(Number) as [number, number];
  const premier = caisse ? 4 : 6;
  return `${m >= premier ? a : a - 1}-0${premier}`;
}

// ───────────── Cumuls ─────────────

const nomCle = (n: unknown): string =>
  typeof n === 'string' ? n.trim().toLowerCase().replace(/\s+/g, ' ') : '';

/** Les bulletins d'un salarié (ceux recopiés à la main n'ont que son nom), du plus ancien au plus récent. */
export const bulletinsDe = (d: Dossier, sal: Pick<Salarie, 'id' | 'nom'>): Bulletin[] =>
  d.paie
    .filter(
      (p) =>
        p.mois &&
        (p.salId ? p.salId === sal.id : !!sal.nom && nomCle(p.salarie) === nomCle(sal.nom)),
    )
    .sort((a, b) =>
      `${a.mois}${a.id}` < `${b.mois}${b.id}`
        ? -1
        : `${a.mois}${a.id}` > `${b.mois}${b.id}`
          ? 1
          : 0,
    );

const rempli = (v: Nombre): boolean => v != null && v !== '';

/** Net imposable d'un bulletin, ou `null` s'il n'est pas connu (bulletin recopié sans ce montant). */
export const imposable = (x: Bulletin): number | null =>
  x.detail?.netImp != null ? num(x.detail.netImp) : rempli(x.netImp) ? num(x.netImp) : null;

/** Heures payées d'un bulletin, heures supplémentaires comprises. */
export const heuresPayees = (x: Bulletin): number | null =>
  x.detail?.heures != null
    ? num(x.detail.heures) + num(x.variables?.hs25) + num(x.variables?.hs50)
    : rempli(x.heures)
      ? num(x.heures)
      : null;

export interface SuiviPaie {
  /** Rang du bulletin depuis l'embauche : 1 pour le premier. */
  numero: number;
  annee: number;
  /** Cumuls de janvier au mois du bulletin (`null` : un bulletin de l'année ne donne pas ce montant). */
  cumuls: { brut: number; net: number; netImp: number | null; heures: number | null };
  conges: {
    /** Premier jour de la période (AAAA-MM-JJ). */
    debut: string;
    /** Jours acquis et pris depuis le début de la période, ce mois compris. */
    acquis: number;
    pris: number;
    /** Ce qui reste à prendre, périodes précédentes comprises. */
    restants: number;
    /** Congés gérés par une caisse : ce compteur est indicatif. */
    caisse: boolean;
  };
  /** Les mois de l'année sans net imposable ou sans heures, à compléter. */
  aCompleter: string[];
}

/**
 * Numéro, congés et cumuls d'un bulletin. Ils sont recalculés à chaque fois
 * d'après les bulletins enregistrés : corriger un mois corrige aussi la suite.
 *
 * @param x le bulletin, enregistré ou pas encore (sans `id`) : celui du même mois est alors remplacé
 */
export function suiviPaie(
  d: Dossier,
  sal: Partial<Salarie> & Pick<Salarie, 'id'>,
  x: Omit<Bulletin, 'id'> & { id?: string },
): SuiviPaie {
  const mois = x.mois as string;
  const annee = Number(mois.slice(0, 4));
  const avant = bulletinsDe(d, sal).filter(
    (p) =>
      p.id !== x.id &&
      !(!x.id && p.salId === sal.id && p.mois === mois) &&
      ((p.mois as string) < mois || (p.mois === mois && (!x.id || p.id < x.id))),
  );
  const tous = [...avant, { ...x, id: x.id ?? '' }];
  const an = tous.filter((p) => Number((p.mois as string).slice(0, 4)) === annee);
  const reprise = num(sal.repriseAnnee) === annee;
  const somme = (L: (number | null)[], depart: Nombre): number | null =>
    L.some((v) => v === null)
      ? null
      : r2(L.reduce<number>((s, v) => s + (v as number), reprise ? num(depart) : 0));

  const caisse = caisseDeConges(d);
  const debut = debutPeriodeConges(mois, caisse);
  const acquisDe = (p: Bulletin): number =>
    rempli(p.congesAcquis) ? num(p.congesAcquis) : congesDuMois(sal);
  const periode = tous.filter((p) => (p.mois as string) >= debut);
  const total = (L: Bulletin[], f: (p: Bulletin) => number): number =>
    r2(L.reduce((s, p) => s + f(p), 0));
  const prisDe = (p: Bulletin): number => num(p.congesPris);

  return {
    numero: tous.length + Math.max(0, Math.trunc(num(sal.repriseBulletins))),
    annee,
    cumuls: {
      brut: somme(
        an.map((p) => payT(p).brut),
        sal.repriseBrut,
      ) as number,
      net: somme(
        an.map((p) => payT(p).net),
        sal.repriseNet,
      ) as number,
      netImp: somme(an.map(imposable), sal.repriseImposable),
      heures: somme(an.map(heuresPayees), sal.repriseHeures),
    },
    conges: {
      debut: debut + '-01',
      acquis: total(periode, acquisDe),
      pris: total(periode, prisDe),
      restants: r2(num(sal.repriseConges) + total(tous, acquisDe) - total(tous, prisDe)),
      caisse,
    },
    aCompleter: an
      .filter((p) => imposable(p) === null || heuresPayees(p) === null)
      .map((p) => p.mois as string),
  };
}

/** Un nombre de jours ou d'heures comme on l'écrit : « 12,5 ». */
export const enJours = (n: number): string => String(r2(n)).replace('.', ',');

/** Ce que le bulletin dira en plus, pour l'aperçu à l'écran. */
export function resumeSuivi(S: SuiviPaie, eur: (n: number) => string): [string, string][] {
  const ou = (v: number | null, f: (n: number) => string): string =>
    v === null ? 'à compléter' : f(v);
  return [
    ['Bulletin', 'n° ' + S.numero],
    ['Congés acquis depuis le ' + frDate(S.conges.debut), enJours(S.conges.acquis) + ' j'],
    ['Congés pris', enJours(S.conges.pris) + ' j'],
    ['Congés restants', enJours(S.conges.restants) + ' j'],
    ['Cumul brut ' + S.annee, eur(S.cumuls.brut)],
    ['Cumul net payé', eur(S.cumuls.net)],
    ['Cumul imposable', ou(S.cumuls.netImp, eur)],
    ['Cumul des heures', ou(S.cumuls.heures, (h) => enJours(h) + ' h')],
  ];
}

// ───────────── Ce qui est écrit sur le bulletin ─────────────

/** L'identité du salarié gardée avec le bulletin : elle ne change plus s'il déménage ensuite. */
export function ficheDuBulletin(s: Salarie): FicheBulletin {
  const f: FicheBulletin = {
    adr: s.adr,
    ville: s.ville,
    emploi: s.emploi,
    classification: s.classification,
    statut: s.statut,
    matricule: s.matricule,
    entree: s.entree,
    anciennete: s.anciennete || s.entree,
    secu: s.secu,
  };
  return Object.fromEntries(Object.entries(f).filter(([, v]) => !!v));
}

/** « Cadre » ou « Non-cadre » (vide si la fiche ne le dit pas). */
export const nomStatut = (statut: string | undefined): string =>
  statut === 'cadre' ? 'Cadre' : statut === 'noncadre' ? 'Non-cadre' : '';
