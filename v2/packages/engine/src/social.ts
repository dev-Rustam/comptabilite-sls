/**
 * Social : retraite et prévoyance par mois, visites médicales, cartes BTP,
 * registre unique du personnel (`07-bilan-social` de la v1).
 */
import { MOIS, addMonths, daysTo, frDate } from './dates';
import { regler, remplacer, type ResultatSaisie } from './modifications';
import { num } from './nombres';
import { cmp } from './texte';
import type { CarteBtp, Dossier, Salarie, VisiteMedicale } from './types';

/** Types de visite médicale. */
export const VIS_T: readonly string[] = [
  "Visite d'information et de prévention (embauche)",
  "Examen médical d'aptitude (embauche, poste à risque)",
  'Renouvellement du suivi',
  'Visite intermédiaire (poste à risque)',
  'Visite de reprise',
  'Visite de pré-reprise',
  'Visite de mi-carrière',
  'Visite de fin de carrière',
  'Visite à la demande',
];

/** Suivi médical : libellé et délai avant la prochaine visite, en mois (valeurs de la v1). */
type Suivi = readonly [libelle: string, mois: number];
/** Le suivi retenu quand la fiche n'en précise pas. */
const SUIVI_CLASSIQUE: Suivi = ['Suivi classique (VIP)', 60];
export const SUIVI: Readonly<Record<string, Suivi>> = {
  vip: SUIVI_CLASSIQUE,
  vipa: ['Suivi adapté (travail de nuit, handicap, moins de 18 ans…)', 36],
  sir: ['Suivi renforcé (poste à risque)', 24],
};

/** Organismes sociaux : clé et libellé. */
export const SOC_F: readonly (readonly [cle: string, libelle: string])[] = [
  ['retraite', 'Caisse de retraite complémentaire (Agirc-Arrco)'],
  ['retraiteNum', "N° d'adhérent retraite"],
  ['prevoyance', 'Organisme de prévoyance'],
  ['prevoyanceNum', 'N° de contrat prévoyance'],
  ['mutuelle', "Mutuelle d'entreprise"],
  ['mutuelleNum', 'N° de contrat mutuelle'],
  ['sante', 'Service de prévention et de santé au travail'],
  ['santeTel', 'Téléphone du service de santé au travail'],
  ['btp', 'Salariés sur des chantiers du BTP (oui ou non)'],
];

/** Le salarié est-il encore dans la société à cette date ? */
export const actif = (s: Salarie, aujourdhui: string): boolean =>
  !s.sortie || s.sortie >= aujourdhui;

/** Une étiquette d'état : verte (ok), rouge (alerte) ou neutre. */
export interface Etiquette {
  niveau: 'ok' | 'alerte' | 'neutre';
  texte: string;
}

export interface EtatVisites {
  /** Dernière visite. */
  last: VisiteMedicale | undefined;
  /** Date de la prochaine visite à faire (vide si inconnue). */
  due: string;
  why: string;
  etat: Etiquette;
  /** Rappel de la visite de mi-carrière, s'il y a lieu. */
  mc: string;
  /** Jours restants avant l'échéance (négatif : en retard). */
  d: number | null;
  su: readonly [string, number];
}

/** Où en est le suivi médical d'un salarié. */
export function visState(s: Salarie, aujourdhui: string): EtatVisites {
  const V = [...(s.visites || [])].sort((a, b) => cmp(String(b.date), String(a.date)));
  const last = V[0];
  const su = SUIVI[s.suivi ?? ''] || SUIVI_CLASSIQUE;
  let due: string;
  let why: string;
  if (last) {
    due = last.prochaine || addMonths(String(last.date), su[1]);
    why = 'Prochaine visite';
  } else if (s.entree) {
    due = s.suivi === 'sir' ? s.entree : addMonths(s.entree, 3);
    why =
      s.suivi === 'sir'
        ? "Examen d'aptitude avant la prise de poste"
        : "Visite d'information et de prévention dans les 3 mois après l'embauche";
  } else {
    due = '';
    why = "Date d'entrée à renseigner";
  }
  const d = due ? daysTo(due, aujourdhui) : null;
  const etat: Etiquette = !actif(s, aujourdhui)
    ? { niveau: 'neutre', texte: 'Parti' }
    : d == null
      ? { niveau: 'neutre', texte: 'À compléter' }
      : d < 0
        ? { niveau: 'alerte', texte: `En retard de ${-d} j` }
        : d <= 60
          ? { niveau: 'alerte', texte: `Dans ${d} j` }
          : { niveau: 'ok', texte: 'À jour' };
  let mc = '';
  if (s.naissance && actif(s, aujourdhui)) {
    const y45 = +s.naissance.slice(0, 4) + 45;
    if (y45 >= +aujourdhui.slice(0, 4) && !V.some((v) => /mi-carrière/.test(String(v.type)))) {
      mc =
        'Visite de mi-carrière à prévoir en ' +
        y45 +
        ' (45 ans, sauf autre âge fixé par ta branche).';
    }
  }
  return { last, due, why, etat, mc, d, su };
}

/** État de la carte BTP d'un salarié. */
export function carteEtat(s: Salarie, aujourdhui: string): Etiquette {
  const c = s.carte || {};
  const d = c.expiration ? daysTo(c.expiration, aujourdhui) : null;
  if (!actif(s, aujourdhui)) {
    return c.numero && !c.desactivee
      ? { niveau: 'alerte', texte: 'Salarié parti : désactive la carte' }
      : { niveau: 'neutre', texte: 'Parti' };
  }
  if (!c.numero) {
    return c.demande
      ? { niveau: 'neutre', texte: 'Demandée' }
      : { niveau: 'alerte', texte: 'Pas de carte' };
  }
  if (d != null && d < 0) return { niveau: 'alerte', texte: 'Expirée' };
  if (d != null && d <= 60) return { niveau: 'alerte', texte: `Expire dans ${d} j` };
  return { niveau: 'ok', texte: 'Valide' };
}

/** Les salariés présents d'abord, puis ceux qui sont partis. */
export const salariesTries = (d: Dossier, aujourdhui: string): Salarie[] =>
  d.salaries
    .filter((s) => actif(s, aujourdhui))
    .concat(d.salaries.filter((s) => !actif(s, aujourdhui)));

/** Cotisations d'un mois : [part salarié, part employeur]. */
export interface CotisationsMois {
  mois: string;
  /** Vieillesse de la Sécurité sociale. */
  ret: [number, number];
  /** Retraite complémentaire. */
  comp: [number, number];
  prev: [number, number];
  mut: [number, number];
  /** Bulletins recopiés sans détail des cotisations. */
  sans: number;
}

/** Retraite, prévoyance et mutuelle par mois pour l'année `y`. */
export function payDetail(d: Dossier, y: number): CotisationsMois[] {
  const M = new Map<string, CotisationsMois>();
  d.paie
    .filter((p) => p.mois && +p.mois.slice(0, 4) === y)
    .forEach((p) => {
      const mois = p.mois ?? '';
      let m = M.get(mois);
      if (!m) {
        m = { mois, ret: [0, 0], comp: [0, 0], prev: [0, 0], mut: [0, 0], sans: 0 };
        M.set(mois, m);
      }
      const LL = p.detail && (p.detail.lignes || p.detail.L);
      if (!LL) {
        m.sans++;
        return;
      }
      const cible = m;
      LL.forEach((l) => {
        const s = num(l.s);
        const q = num(l.p);
        if (l.g === 'Retraite') {
          if (/^Sécurité sociale/.test(l.lab)) {
            cible.ret[0] += s;
            cible.ret[1] += q;
          } else {
            cible.comp[0] += s;
            cible.comp[1] += q;
          }
        } else if (/prévoyance/i.test(l.lab)) {
          cible.prev[0] += s;
          cible.prev[1] += q;
        } else if (/mutuelle/i.test(l.lab)) {
          cible.mut[0] += s;
          cible.mut[1] += q;
        }
      });
    });
  return [...M.values()].sort((a, b) => cmp(a.mois, b.mois));
}

/** Colonnes du registre unique du personnel (articles L1221-13 et D1221-23 du Code du travail). */
export const REG_H: readonly string[] = [
  'N°',
  'Nom et prénoms',
  'Sexe',
  'Nationalité',
  'Date de naissance',
  'Emploi',
  'Qualification',
  'Type de contrat',
  'Entrée',
  'Sortie',
  'Titre de travail (étranger)',
];

/** Lignes du registre du personnel, dans l'ordre des embauches. */
export function regRows(d: Dossier): string[][] {
  return [...d.salaries]
    .sort(
      (a, b) =>
        cmp(String(a.entree || '9'), String(b.entree || '9')) || cmp(String(a.nom), String(b.nom)),
    )
    .map((s, i) => {
      const fr = /^fran/i.test(s.nationalite || '');
      return [
        String(i + 1),
        s.nom || '',
        s.sexe || '',
        s.nationalite || '',
        frDate(s.naissance) || '',
        s.emploi || '',
        s.classification || '',
        s.contrat || '',
        frDate(s.entree) || '',
        frDate(s.sortie) || (s.entree ? '—' : ''),
        fr ? '—' : [s.titreType, s.titreNum].filter(Boolean).join(' n° ') || '',
      ];
    })
    .map((r) => {
      if (r[10] === '' && /^(fran|allem|belg|ital|espa|portug)/i.test(r[3] ?? '')) r[10] = '—';
      return r;
    });
}

// ───────────── Écran Social ─────────────

export interface EcranSocial {
  /** Organismes de la société : nom (vide : « À renseigner ») et numéro ou téléphone. */
  organismes: { libelle: string; nom: string; detail: string }[];
  /** Cotisations de chaque mois, avec le nom du mois et le rappel des bulletins sans détail. */
  mois: (CotisationsMois & { nom: string; rappel: string })[];
  /** Totaux de l'année (sommes brutes, arrondies à l'affichage). */
  total: Pick<CotisationsMois, 'ret' | 'comp' | 'prev' | 'mut'>;
  /** Suivi médical : salariés présents d'abord. */
  visites: { s: Salarie; v: EtatVisites }[];
  cartes: { s: Salarie; carte: CarteBtp; etat: Etiquette }[];
  registre: string[][];
}

export const A_RENSEIGNER = 'À renseigner';
export const A_COMPLETER = 'à compléter';

/** L'onglet Social : retraite et prévoyance, visites médicales, cartes BTP, registre. */
export function ecranSocial(d: Dossier, y: number, aujourdhui: string): EcranSocial {
  const C = d.soc;
  const D = payDetail(d, y);
  const total: EcranSocial['total'] = { ret: [0, 0], comp: [0, 0], prev: [0, 0], mut: [0, 0] };
  D.forEach((m) =>
    (['ret', 'comp', 'prev', 'mut'] as const).forEach((k) => {
      total[k][0] += m[k][0];
      total[k][1] += m[k][1];
    }),
  );
  const A = salariesTries(d, aujourdhui);
  return {
    organismes: (
      [
        ['Retraite complémentaire', C.retraite, C.retraiteNum],
        ['Prévoyance', C.prevoyance, C.prevoyanceNum],
        ['Mutuelle', C.mutuelle, C.mutuelleNum],
        ['Santé au travail', C.sante, C.santeTel],
      ] as const
    ).map(([libelle, n, x]) => ({ libelle, nom: n || '', detail: x || '' })),
    mois: D.map((m) => ({
      ...m,
      nom: MOIS[+m.mois.slice(5) - 1] ?? '',
      rappel: m.sans ? m.sans + ' bulletin(s) recopié(s) sans détail' : '',
    })),
    total,
    visites: A.map((s) => ({ s, v: visState(s, aujourdhui) })),
    cartes: A.map((s) => ({ s, carte: s.carte || {}, etat: carteEtat(s, aujourdhui) })),
    registre: regRows(d),
  };
}

export const textesSocial = {
  aucunBulletin: (y: number) =>
    ({
      titre: 'Aucun bulletin en ' + y,
      texte:
        "Les cotisations de retraite et de prévoyance apparaissent ici dès que tu fais un bulletin depuis la fiche d'un salarié.",
    }) as const,
  aucunSalarie: {
    titre: 'Aucun salarié',
    texte: "Crée d'abord la fiche du salarié dans Paie.",
  },
  registreVide: {
    titre: 'Registre vide',
    texte: "Chaque salarié créé dans Paie y est inscrit dans l'ordre des embauches.",
  },
  noteCotisations:
    "Ces cotisations sont déclarées chaque mois par la DSN. La vieillesse de la Sécurité sociale est payée à l'URSSAF ; la retraite complémentaire à ta caisse Agirc-Arrco ; la prévoyance et la mutuelle à leurs organismes. Les taux de prévoyance se règlent dans la fiche de chaque salarié.",
  noteVisites:
    "Rappels du Code du travail : visite d'information et de prévention dans les 3 mois après l'embauche, renouvelée au plus tous les 5 ans (3 ans en suivi adapté) ; poste à risque : examen d'aptitude avant l'embauche, puis une visite au moins tous les 2 ans (visite intermédiaire) et un examen complet au plus tous les 4 ans ; visite de reprise après un congé maternité, une maladie professionnelle, un accident du travail d'au moins 30 jours ou une maladie d'au moins 60 jours. La date proposée se modifie si le médecin du travail en fixe une autre. Le type de suivi se règle dans la fiche du salarié.",
  noteBtp:
    "La carte d'identification professionnelle du BTP est obligatoire pour chaque salarié qui travaille sur un chantier du bâtiment ou des travaux publics (pose de sprinklers comprise), et pour les intérimaires et salariés détachés. Elle se demande en ligne sur cartebtp.fr après la déclaration d'embauche, et se désactive au départ du salarié.",
  noteRegistre:
    "Obligatoire dès le premier salarié (articles L1221-13 et D1221-23 du Code du travail), stagiaires compris. Les salariés y sont inscrits dans l'ordre des embauches, les mentions ne s'effacent pas, et chaque ligne se conserve 5 ans après le départ du salarié. Complète dans la fiche du salarié : sexe, date de naissance, nationalité, type de contrat et, pour un salarié étranger, son titre de travail.",
} as const;

// ───────────── Organismes, visites et cartes : enregistrement ─────────────

/** Enregistre les organismes sociaux tapés (par clé). */
export function enregistrerOrganismes(saisie: Readonly<Record<string, string>>): ResultatSaisie {
  const b: Record<string, string> = {};
  SOC_F.forEach(([k]) => {
    b[k] = String(saisie[k] ?? '').trim();
  });
  return { ok: true, modifications: [regler('social', b)], message: 'Organismes enregistrés' };
}

/** Réécrit la fiche d'un salarié avec quelques champs changés (`salSave` de la v1). */
const ficheModifiee = (s: Salarie, patch: Partial<Salarie>) => {
  const { id, ...rest } = s;
  return remplacer('salaries', id, { ...rest, ...patch });
};

/**
 * Le salarié présélectionné quand on ajoute une visite : celui demandé, sinon
 * le premier salarié présent, sinon le premier de la liste.
 */
export const salariePourVisite = (
  d: Dossier,
  id: string | null | undefined,
  aujourdhui: string,
): Salarie | undefined =>
  d.salaries.find((s) => s.id === id) ||
  d.salaries.find((s) => actif(s, aujourdhui)) ||
  d.salaries[0];

/**
 * Date proposée pour la prochaine visite : le délai du suivi du salarié après
 * la visite, sauf pour une visite de reprise ou à la demande (pas de date).
 */
export function prochaineVisite(
  s: Salarie,
  date: string,
  type: string,
): { prochaine: string; aide: string } {
  const su = SUIVI[s.suivi ?? ''] || SUIVI_CLASSIQUE;
  return {
    prochaine: date && !/reprise|demande/i.test(type) ? addMonths(date, su[1]) : '',
    aide: 'Suivi : ' + su[0] + '. Date proposée modifiable.',
  };
}

/** Les visites d'un salarié, la plus récente d'abord. */
export const historiqueVisites = (s: Salarie): VisiteMedicale[] =>
  [...(s.visites || [])].sort((a, b) => cmp(String(b.date), String(a.date)));

export const AUCUNE_VISITE = 'Aucune visite enregistrée.';

export interface SaisieVisite {
  date: string;
  type: string;
  avis: string;
  prochaine: string;
}

/** Ajoute une visite à la fiche du salarié. */
export function enregistrerVisite(
  s: Salarie,
  saisie: SaisieVisite,
  hasard: () => number = Math.random,
): ResultatSaisie {
  const v: VisiteMedicale = {
    k: hasard().toString(36).slice(2, 10),
    date: saisie.date,
    type: saisie.type,
    avis: saisie.avis.trim(),
    prochaine: saisie.prochaine,
  };
  return {
    ok: true,
    modifications: [ficheModifiee(s, { visites: [...(s.visites || []), v] })],
    message: 'Visite enregistrée',
  };
}

/** Retire une visite de la fiche du salarié. */
export const retirerVisite = (s: Salarie, k: string): ResultatSaisie => ({
  ok: true,
  modifications: [ficheModifiee(s, { visites: (s.visites || []).filter((v) => v.k !== k) })],
  message: 'Visite retirée',
});

export interface SaisieCarte {
  numero: string;
  demande: string;
  recue: string;
  expiration: string;
  desactivee: boolean;
}

/** Enregistre la carte BTP d'un salarié. */
export const enregistrerCarte = (s: Salarie, c: SaisieCarte): ResultatSaisie => ({
  ok: true,
  modifications: [
    ficheModifiee(s, {
      carte: {
        numero: c.numero.trim(),
        demande: c.demande,
        recue: c.recue,
        expiration: c.expiration,
        desactivee: c.desactivee,
      },
    }),
  ],
  message: 'Carte BTP enregistrée',
});
