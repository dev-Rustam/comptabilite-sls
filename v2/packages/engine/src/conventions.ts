/**
 * Convention collective déduite du code APE, avec les taux de prévoyance et
 * les organismes de la v1 (`CCN` de `10-documents`).
 */
import type { ConfigSociale, ConfigSociete, Dossier, Salarie } from './types';

/** Prévoyance : part salarié et part employeur en % du brut, et explication. */
export type TauxPrevoyance = readonly [salarie: number, employeur: number, explication: string];

export interface Convention {
  nom: string;
  /** Numéro de brochure. */
  bro: string;
  /** Prévoyance des non-cadres et des cadres (absent si la convention ne les couvre pas). */
  nc: TauxPrevoyance | null;
  ca: TauxPrevoyance | null;
  prevOrg: string;
  retraite: string;
  /** Caisse de congés payés. */
  cp: string;
}

/** Conventions connues, par numéro IDCC. */
export const CCN: Readonly<Record<string, Convention>> = {
  '573': {
    nom: 'Commerces de gros',
    bro: '3044',
    nc: [
      0.248,
      0.372,
      '0,62 % du salaire brut (60 % employeur, 40 % salarié), régime non-cadres en vigueur depuis le 1er juillet 2024',
    ],
    ca: [0, 1.5, "1,50 % de la tranche 1, à la charge de l'employeur"],
    prevOrg:
      'AG2R Prévoyance ou Malakoff Humanis (assureurs recommandés par la branche ; tu peux choisir un autre assureur)',
    retraite: '',
    cp: '',
  },
  '1596': {
    nom: "Bâtiment, ouvriers (entreprises jusqu'à 10 salariés)",
    bro: '3193',
    nc: [0.87, 1.72, '2,59 % du salaire (1,72 % employeur, 0,87 % salarié), régime RNPO'],
    ca: null,
    prevOrg: 'PRO BTP (BTP-Prévoyance)',
    retraite: 'PRO BTP',
    cp: 'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire',
  },
  '1597': {
    nom: 'Bâtiment, ouvriers (entreprises de plus de 10 salariés)',
    bro: '3258',
    nc: [0.87, 1.72, '2,59 % du salaire (1,72 % employeur, 0,87 % salarié), régime RNPO'],
    ca: null,
    prevOrg: 'PRO BTP (BTP-Prévoyance)',
    retraite: 'PRO BTP',
    cp: 'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire',
  },
  '2609': {
    nom: 'Bâtiment, ETAM',
    bro: '3002',
    nc: [0.6, 1.25, '1,85 % du salaire (1,25 % employeur, 0,60 % salarié), régime RNPE'],
    ca: null,
    prevOrg: 'PRO BTP (BTP-Prévoyance)',
    retraite: 'PRO BTP',
    cp: 'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire',
  },
  '2420': {
    nom: 'Bâtiment, cadres',
    bro: '3018',
    nc: null,
    ca: [0, 1.5, "1,50 % de la tranche 1 au minimum, à la charge de l'employeur"],
    prevOrg: 'PRO BTP (BTP-Prévoyance)',
    retraite: 'PRO BTP',
    cp: 'Caisse de congés payés du BTP (CIBTP) : adhésion obligatoire',
  },
};

/** Rappel affiché quand la convention ne fixe pas la retraite complémentaire. */
export const AGIRC_ARRCO =
  'La retraite complémentaire Agirc-Arrco a les mêmes taux pour toutes les entreprises (tranche 1 : 7,87 %, tranche 2 : 21,59 %, déjà réglés dans la paie).';

export interface ConventionsTrouvees {
  /** Numéros IDCC. */
  ids: string[];
  /** Vrai si les IDCC viennent du registre officiel, faux si on les déduit du code APE. */
  sure: boolean;
  /** Travaux publics. */
  tp?: boolean;
}

/**
 * Conventions collectives probables : celles du registre si on les connaît,
 * sinon d'après le code APE (46 : commerce de gros ; 41 et 43 : bâtiment).
 */
export function ccnFor(
  naf: string | undefined,
  idcc: readonly (string | number)[] | null | undefined,
  nbSalaries: number,
): ConventionsTrouvees {
  const ids = (idcc || []).map((x) => String(+x)).filter((x) => Object.hasOwn(CCN, x));
  if (ids.length) return { ids, sure: true };
  const n = String(naf || '')
    .replace(/\./g, '')
    .toUpperCase();
  if (/^46/.test(n)) return { ids: ['573'], sure: false };
  if (/^(41|43)/.test(n)) {
    return { ids: [nbSalaries > 10 ? '1597' : '1596', '2609', '2420'], sure: false };
  }
  if (/^42/.test(n)) return { ids: [], sure: false, tp: true };
  return { ids: [], sure: false };
}

/** Ce que l'écran Société affiche pour un code APE. */
export interface InfosConvention {
  /** Aucune convention connue : texte seul. */
  inconnue: boolean;
  titre: string;
  lignes: string[];
  /** Avertissement quand la convention est déduite du code APE. */
  avertissement: string;
}

export function ccnInfos(d: Dossier, naf: string): InfosConvention | null {
  if (!naf) return null;
  const F = ccnFor(naf, d.cfg.idcc, d.salaries.length);
  const main = F.ids.flatMap((id) => (CCN[id] ? [CCN[id]] : []));
  if (!main.length) {
    return {
      inconnue: true,
      titre: 'Code APE ' + naf,
      lignes: [
        (F.tp
          ? 'Travaux publics : retraite et prévoyance chez PRO BTP, congés payés à la caisse CIBTP. '
          : '') +
          'Je ne connais pas les taux de prévoyance de ta convention collective : indique-les dans la fiche de chaque salarié. ' +
          AGIRC_ARRCO,
      ],
      avertissement: '',
    };
  }
  const c0 = main[0] as Convention;
  const lignes: string[] = [];
  main.forEach((c) => {
    if (c.nc) {
      lignes.push(
        'Prévoyance ' +
          (main.length > 1 ? (c.nom.split(', ')[1] || '') + ' ' : 'non-cadres ') +
          ': ' +
          c.nc[2],
      );
    }
    if (c.ca) lignes.push('Prévoyance cadres : ' + c.ca[2]);
  });
  lignes.push('Organisme de prévoyance proposé : ' + c0.prevOrg);
  lignes.push(
    c0.retraite
      ? 'Retraite complémentaire : ' + c0.retraite
      : AGIRC_ARRCO + " Ta caisse est celle qui t'a été attribuée par l'Agirc-Arrco.",
  );
  if (c0.cp) lignes.push(c0.cp);
  return {
    inconnue: false,
    titre:
      'Code APE ' +
      naf +
      ' : convention collective ' +
      (F.sure ? '' : 'probable ') +
      main
        .map((c) => c.nom + ' (IDCC ' + Object.keys(CCN).find((k) => CCN[k] === c) + ')')
        .join(', '),
    lignes,
    avertissement: F.sure
      ? ''
      : "Le code APE ne suffit pas toujours : la convention qui s'applique dépend de ton activité principale réelle. Vérifie-la avec ton expert-comptable.",
  };
}

/** Ce que « Appliquer ces taux » change. */
export interface ApplicationConvention {
  /** Fiches des salariés à remplacer. */
  salaries: Salarie[];
  soc: ConfigSociale;
  cfg: ConfigSociete;
  message: string;
}

/**
 * Applique en un clic les taux de prévoyance de la convention aux salariés
 * (selon leur statut) et propose les organismes dans Social.
 */
export function ccnAppliquer(d: Dossier, naf: string): ApplicationConvention | null {
  const F = ccnFor(naf, d.cfg.idcc, d.salaries.length);
  const main = F.ids.flatMap((id) => (CCN[id] ? [CCN[id]] : []));
  const c0 = main[0];
  if (!c0) return null;
  const nc = main.find((c) => c.nc);
  const ca = main.find((c) => c.ca);
  const salaries: Salarie[] = [];
  for (const s of d.salaries) {
    const r = s.statut === 'cadre' ? ca && ca.ca : nc && nc.nc;
    if (!r) continue;
    salaries.push({ ...s, prevSalPct: r[0], prevPatPct: r[1], prevSal: 0, prevPat: 0 });
  }
  const soc: ConfigSociale = { ...d.soc };
  if (!soc.prevoyance) soc.prevoyance = c0.prevOrg;
  if (c0.retraite && !soc.retraite) soc.retraite = c0.retraite;
  if (c0.cp) soc.btp = 'oui';
  const convention = main.map((c) => c.nom).join(' / ') + ' (IDCC ' + F.ids.join(', ') + ')';
  const n = salaries.length;
  return {
    salaries,
    soc,
    cfg: {
      ...d.cfg,
      convention,
      naf,
      prevNc: nc && nc.nc ? nc.nc.slice(0, 2).map(Number) : null,
      prevCa: ca && ca.ca ? ca.ca.slice(0, 2).map(Number) : null,
    },
    message:
      'Taux appliqués à ' +
      n +
      ' salarié' +
      (n > 1 ? 's' : '') +
      ' et organismes proposés dans Social',
  };
}
