/**
 * Paie : bulletins de l'année, bulletin recopié à la main, fiches des salariés,
 * bulletin calculé et paramètres de paie (`04-comptabilite` et `06-paie` de la v1).
 */
import { MOIS, endOfMonth, frDate } from './dates';
import { payT, type TotauxPaie } from './ecritures';
import {
  ajouter,
  regler,
  remplacer,
  type Modification,
  type ResultatSaisie,
  type SaisieAcceptee,
} from './modifications';
import { num, type Nombre } from './nombres';
import { TAUX_DEF, TAUX_LAB, calcBulletin, tauxDe, type Taux } from './paie';
import type { Etiquette } from './social';
import { congesDuMois, ficheDuBulletin } from './suivi-paie';
import { cmp, eur } from './texte';
import type {
  Bulletin,
  DetailBulletin,
  Dossier,
  LigneBanque,
  Salarie,
  VariablesPaie,
} from './types';
import { virementsBulletin } from './virements-paie';

/** Un nombre comme on l'écrit en français : la virgule à la place du point. */
const virgule = (v: unknown): string => String(v).replace('.', ',');

// ───────────── Bulletins de l'année ─────────────

export interface LigneEcranPaie {
  x: Bulletin;
  t: TotauxPaie;
  /** Nom du mois. */
  mois: string;
  /** Le virement du salaire retrouvé en banque. */
  virement: LigneBanque | undefined;
  etat: Etiquette;
  /** Écart entre le brut et le total net + impôt + cotisations salariales. */
  ecart: Etiquette | null;
}

export interface EcranPaie {
  lignes: LigneEcranPaie[];
  /** Totaux de l'année (sommes brutes, arrondies à l'affichage). */
  total: Pick<TotauxPaie, 'brut' | 'net' | 'pas' | 'cotSal' | 'cotPat' | 'cout'>;
}

/**
 * Les bulletins de l'année, du mois le plus récent au plus ancien. Le virement
 * du salaire est cherché en banque : même montant net (à un centime près),
 * entre le début du mois payé et 20 jours après la fin du mois.
 */
export function ecranPaie(d: Dossier, y: number): EcranPaie {
  const L = d.paie
    .filter((x) => x.mois && +x.mois.slice(0, 4) === y)
    .sort(
      (a, b) =>
        cmp(b.mois as string, a.mois as string) || cmp(String(a.salarie), String(b.salarie)),
    );
  const total = { brut: 0, net: 0, pas: 0, cotSal: 0, cotPat: 0, cout: 0 };
  const lignes = L.map((x): LigneEcranPaie => {
    const mois = x.mois as string;
    const t = payT(x);
    (Object.keys(total) as (keyof typeof total)[]).forEach((k) => {
      total[k] += t[k];
    });
    const V = virementsBulletin(d, x);
    return {
      x,
      t,
      mois: MOIS[+mois.slice(5, 7) - 1] ?? '',
      virement: V.lignes[0],
      etat: V.etat,
      ecart: t.ecart ? { niveau: 'alerte', texte: 'écart ' + eur(t.ecart) } : null,
    };
  });
  return { lignes, total };
}

export const aucunBulletin = (y: number) =>
  ({
    titre: 'Aucun bulletin en ' + y,
    texte:
      'Après avoir validé le mois dans le TESE, recopie ici le brut, le net, le prélèvement à la source et les charges.',
  }) as const;

// ───────────── Bulletin recopié à la main ─────────────

export const AIDE_BULLETIN_SIMPLE = 'Recopie les chiffres du bulletin généré par le TESE.';

/** Un bulletin neuf : le mois en cours, pour le salarié du dernier bulletin. */
export function nouveauBulletinSimple(
  d: Dossier,
  aujourdhui: string,
): { mois: string; salarie: string } {
  const prev = [...d.paie].sort((a, b) => cmp(String(b.mois), String(a.mois)))[0];
  return { mois: aujourdhui.slice(0, 7), salarie: (prev && prev.salarie) || '' };
}

/** Les salariés déjà présents dans la paie, pour proposer leur nom. */
export const nomsSalaries = (d: Dossier): string[] => [
  ...new Set(d.paie.map((p) => p.salarie).filter((s): s is string => !!s)),
];

/** Coût total employeur affiché sous le brut et les cotisations patronales. */
export const coutEmployeur = (brut: Nombre, cotPat: Nombre): string => eur(num(brut) + num(cotPat));

export interface SaisieBulletinSimple {
  mois: string;
  salarie: string;
  brut: Nombre;
  net: Nombre;
  pas: Nombre;
  /** Laissé vide : les cotisations salariales sont brut − net − impôt. */
  cotSal: string;
  cotPat: Nombre;
  /** Pour les cumuls et les congés de la fiche de paie (v2) : laissés vides, rien n'est noté. */
  netImp?: string;
  heures?: string;
  congesAcquis?: string;
  congesPris?: string;
}

const COMPLEMENTS = ['netImp', 'heures', 'congesAcquis', 'congesPris'] as const;

/** Enregistre un bulletin recopié (création ou modification). */
export function enregistrerBulletinSimple(
  x: Bulletin | null | undefined,
  s: SaisieBulletinSimple,
): ResultatSaisie {
  const cs = s.cotSal.trim();
  const body = {
    mois: s.mois,
    salarie: s.salarie.trim(),
    brut: num(s.brut),
    net: num(s.net),
    pas: num(s.pas),
    cotSal: cs === '' ? '' : num(cs),
    cotPat: num(s.cotPat),
    ...Object.fromEntries(
      COMPLEMENTS.flatMap((k) => {
        const v = s[k]?.trim();
        return v ? [[k, num(v)]] : [];
      }),
    ),
    ...(x?.virements?.length ? { virements: x.virements } : {}),
  };
  return {
    ok: true,
    modifications: [x ? remplacer('paie', x.id, body) : ajouter('paie', body)],
    message: 'Bulletin enregistré',
  };
}

export const messagesPaie = {
  bulletinSupprime: 'Bulletin supprimé',
  salarieSupprime: 'Salarié supprimé',
  remplacer: 'Ce mois existe déjà : remplacer ?',
} as const;

// ───────────── Salariés ─────────────

export interface LigneSalarie {
  s: Salarie;
  salaireBase: number;
  /** Heures par mois (celles du temps plein si la fiche n'en donne pas). */
  heures: string;
  /** Taux d'impôt à la source, en %. */
  impot: string;
}

/** La liste des salariés, dans l'ordre de leurs fiches. */
export function listeSalaries(d: Dossier): LigneSalarie[] {
  const T = tauxDe(d.taux);
  return d.salaries.map((s) => ({
    s,
    salaireBase: num(s.salaireBase),
    heures: virgule(s.heures || T.heuresMois),
    impot: virgule(num(s.pas)) + ' %',
  }));
}

export const AUCUN_SALARIE = {
  titre: 'Aucun salarié',
  texte: 'Crée la fiche de ton salarié pour générer ses bulletins de paie.',
} as const;

/** « Taux de cotisations à jour au … · SMIC … · plafond … ». */
export function tauxInfo(taux: Partial<Taux> | null | undefined): string {
  const T = tauxDe(taux);
  return (
    'Taux de cotisations à jour au ' +
    frDate(T.maj) +
    ' · SMIC ' +
    eur(T.smicH) +
    " de l'heure · plafond de la Sécurité sociale " +
    eur(T.pmss) +
    ' par mois.'
  );
}

export interface ChampSalarie {
  cle: keyof Salarie;
  libelle: string;
  type: 'texte' | 'date' | 'nombre' | 'choix';
  /** Pour un choix : valeur enregistrée et libellé affiché. */
  options?: readonly (readonly [valeur: string, libelle: string])[];
  requis?: boolean;
}

const choix = (...o: (string | [string, string])[]): [string, string][] =>
  o.map((x) => (typeof x === 'string' ? [x, x || '—'] : x));

/** Les champs de la fiche d'un salarié, dans l'ordre du formulaire. */
export const CHAMPS_SALARIE: readonly ChampSalarie[] = [
  { cle: 'nom', libelle: 'Nom et prénom', type: 'texte', requis: true },
  { cle: 'emploi', libelle: 'Emploi', type: 'texte' },
  { cle: 'classification', libelle: 'Classification / coefficient', type: 'texte' },
  { cle: 'entree', libelle: "Date d'entrée", type: 'date' },
  { cle: 'sortie', libelle: 'Date de sortie', type: 'date' },
  {
    cle: 'contrat',
    libelle: 'Type de contrat',
    type: 'choix',
    options: choix(
      'CDI',
      'CDI à temps partiel',
      'CDD',
      'CDD à temps partiel',
      'Apprentissage',
      'Contrat de professionnalisation',
      'Stage',
      'Intérim',
      'Mise à disposition',
    ),
  },
  {
    cle: 'statut',
    libelle: 'Statut',
    type: 'choix',
    options: choix(['noncadre', 'Non-cadre (ouvrier, employé, ETAM)'], ['cadre', 'Cadre']),
  },
  { cle: 'sexe', libelle: 'Sexe', type: 'choix', options: choix('', 'Femme', 'Homme') },
  { cle: 'naissance', libelle: 'Date de naissance', type: 'date' },
  { cle: 'nationalite', libelle: 'Nationalité', type: 'texte' },
  {
    cle: 'titreType',
    libelle: 'Salarié étranger hors UE : type de titre de travail',
    type: 'texte',
  },
  { cle: 'titreNum', libelle: 'Numéro du titre de travail', type: 'texte' },
  {
    cle: 'suivi',
    libelle: 'Suivi médical',
    type: 'choix',
    options: choix(
      ['vip', 'Suivi classique (VIP)'],
      ['vipa', 'Suivi adapté (nuit, handicap, moins de 18 ans…)'],
      ['sir', 'Suivi renforcé (poste à risque)'],
    ),
  },
  { cle: 'secu', libelle: 'N° de Sécurité sociale', type: 'texte' },
  { cle: 'salaireBase', libelle: 'Salaire de base mensuel brut (€)', type: 'nombre' },
  { cle: 'heures', libelle: 'Heures par mois', type: 'nombre' },
  {
    cle: 'pas',
    libelle: "Taux d'impôt à la source (%) donné par les impôts",
    type: 'nombre',
  },
  { cle: 'mutuelleSal', libelle: 'Mutuelle part salarié (€/mois)', type: 'nombre' },
  { cle: 'mutuellePat', libelle: 'Mutuelle part employeur (€/mois)', type: 'nombre' },
  { cle: 'prevSalPct', libelle: 'Prévoyance part salarié (% du brut)', type: 'nombre' },
  { cle: 'prevPatPct', libelle: 'Prévoyance part employeur (% du brut)', type: 'nombre' },
  { cle: 'prevSal', libelle: 'Prévoyance part salarié en plus (€/mois)', type: 'nombre' },
  { cle: 'prevPat', libelle: 'Prévoyance part employeur en plus (€/mois)', type: 'nombre' },
];

export interface ChampRempli extends ChampSalarie {
  valeur: string;
}

/**
 * La fiche d'un salarié telle que le formulaire l'ouvre. Un salarié neuf a les
 * heures du temps plein et un taux d'impôt de 0.
 *
 * Écart voulu avec la v1 : si la fiche porte un choix absent de la liste (un
 * type de contrat venu d'une DSN, par exemple), il est ajouté à la liste et
 * reste sélectionné. En v1 le formulaire affichait le premier choix et
 * l'enregistrait à la place de la valeur d'origine.
 */
export function ficheSalarie(
  x: Salarie | null | undefined,
  taux: Partial<Taux> | null | undefined,
): { nouveau: boolean; titre: string; bouton: string; champs: ChampRempli[] } {
  const nouveau = !x;
  const s: Partial<Salarie> = x || { heures: tauxDe(taux).heuresMois, pas: 0 };
  return {
    nouveau,
    titre: nouveau ? 'Nouveau salarié' : String(s.nom ?? ''),
    bouton: nouveau ? 'Créer' : 'Enregistrer',
    champs: CHAMPS_SALARIE.map((c): ChampRempli => {
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- valeur simple, comme en v1
      const valeur = String(s[c.cle] ?? '');
      if (!c.options) return { ...c, valeur };
      if (c.options.some(([v]) => v === valeur)) return { ...c, valeur };
      if (valeur === '') return { ...c, valeur: (c.options[0] as readonly [string, string])[0] };
      return { ...c, options: [[valeur, valeur], ...c.options], valeur };
    }),
  };
}

/**
 * Enregistre la fiche d'un salarié. Sans heures : celles du temps plein. Un
 * salarié neuf sans taux de prévoyance reçoit ceux de la convention collective
 * de la société (cadre ou non-cadre).
 *
 * @param saisie ce qui est tapé dans chaque champ, par clé
 */
export function enregistrerSalarie(
  d: Dossier,
  x: Salarie | null | undefined,
  saisie: Readonly<Record<string, string>>,
): ResultatSaisie {
  const T = tauxDe(d.taux);
  const b: Record<string, string | number> = {};
  CHAMPS_SALARIE.forEach((c) => {
    const v = String(saisie[c.cle] ?? '').trim();
    b[c.cle] = c.type === 'nombre' ? num(v) : v;
  });
  if (!b.heures) b.heures = T.heuresMois;
  const base = b.salaireBase as number;
  const heures = b.heures as number;
  const alerte =
    base && heures && ((base / heures) * T.heuresMois) / T.heuresMois < T.smicH - 0.005
      ? 'Attention : salaire horaire sous le SMIC (' + eur(T.smicH) + ')'
      : undefined;
  if (!x && !num(b.prevSalPct) && !num(b.prevPatPct)) {
    const r = b.statut === 'cadre' ? d.cfg.prevCa : d.cfg.prevNc;
    if (r) {
      b.prevSalPct = r[0] as number;
      b.prevPatPct = r[1] as number;
    }
  }
  if (!x) {
    return {
      ok: true,
      modifications: [ajouter('salaries', b)],
      message: 'Salarié créé',
      ...(alerte ? { alerte } : {}),
    };
  }
  const { id, ...old } = x;
  return {
    ok: true,
    modifications: [remplacer('salaries', id, { ...old, ...b })],
    message: 'Fiche enregistrée',
    ...(alerte ? { alerte } : {}),
  };
}

// ───────────── Bulletin calculé ─────────────

/** Les variables d'un bulletin neuf : le mois en cours, payé le dernier jour du mois. */
export function nouvellesVariables(aujourdhui: string): Required<VariablesPaie> {
  const m0 = aujourdhui.slice(0, 7);
  return { mois: m0, hs25: 0, hs50: 0, prime: 0, absence: 0, datePaie: endOfMonth(m0) };
}

export interface SaisieVariables {
  mois: string;
  hs25: Nombre;
  hs50: Nombre;
  prime: Nombre;
  absence: Nombre;
  datePaie: string;
}

/** Les variables du mois telles qu'elles sont tapées. */
export const variablesSaisies = (s: SaisieVariables): Required<VariablesPaie> => ({
  mois: s.mois,
  hs25: num(s.hs25),
  hs50: num(s.hs50),
  prime: num(s.prime),
  absence: num(s.absence),
  datePaie: s.datePaie,
});

export interface LigneApercu {
  /** Élément, base, taux salarié, part salarié, taux employeur, part employeur. */
  cases: [string, string, string, string, string, string];
  /** Ligne de total. */
  total?: boolean;
}

export const COLONNES_APERCU = [
  'Élément',
  'Base',
  'Taux sal.',
  'Part salarié',
  'Taux empl.',
  'Part employeur',
] as const;

/** L'aperçu d'un bulletin avant de l'enregistrer : une ligne par cotisation, puis les nets. */
export function apercuBulletin(B: DetailBulletin): LigneApercu[] {
  const lignes: LigneApercu[] = [{ cases: ['Salaire brut', '', '', eur(B.brut), '', ''] }];
  B.lignes.forEach((l) => {
    lignes.push({
      cases: [
        l.lab,
        l.base != null ? eur(l.base) : '',
        l.ts != null && l.s ? virgule(l.ts) + ' %' : '',
        l.s ? eur(-l.s) : '',
        l.tp != null && l.p ? virgule(l.tp) + ' %' : '',
        l.p ? eur(l.p) : '',
      ],
    });
  });
  lignes.push(
    { cases: ['Total des cotisations', '', '', eur(-B.cotSal), '', eur(B.cotPat)], total: true },
    { cases: ['Montant net social', '', '', eur(B.netSocial), '', ''] },
    { cases: ['Net à payer avant impôt', '', '', eur(B.netAvant), '', ''] },
    { cases: ['Net imposable', '', '', eur(B.netImp), '', ''] },
    {
      cases: [
        `Impôt sur le revenu prélevé à la source (base ${eur(B.netImp)}, taux ${virgule(B.pasT)} %)`,
        '',
        '',
        eur(-B.pas),
        '',
        '',
      ],
    },
    {
      cases: ['Net payé au salarié', '', '', eur(B.net), 'Coût employeur', eur(B.cout)],
      total: true,
    },
  );
  return lignes;
}

/** Vrai si ce salarié a déjà un bulletin pour ce mois (il sera remplacé). */
export const bulletinExiste = (d: Dossier, sal: Salarie, mois: string | undefined): boolean =>
  d.paie.some((p) => p.salId === sal.id && p.mois === mois);

/**
 * Calcule et enregistre le bulletin d'un salarié. Le bulletin du même mois est
 * remplacé. Le détail du calcul est rendu pour dessiner le PDF.
 */
export function enregistrerBulletin(
  d: Dossier,
  sal: Salarie,
  v: VariablesPaie,
): SaisieAcceptee & { detail: DetailBulletin } {
  const B = calcBulletin(sal, v, d.taux);
  const old = d.paie.find((p) => p.salId === sal.id && p.mois === v.mois);
  const body = {
    mois: v.mois,
    salarie: sal.nom,
    salId: sal.id,
    brut: B.brut,
    net: B.net,
    pas: B.pas,
    cotSal: B.cotSal,
    cotPat: B.cotPat,
    genere: true,
    datePaie: v.datePaie,
    variables: v,
    detail: B,
    tauxMaj: tauxDe(d.taux).maj,
  };
  return {
    ok: true,
    modifications: [old ? remplacer('paie', old.id, body) : ajouter('paie', body)],
    message: 'Bulletin enregistré dans la paie',
    detail: B,
  };
}

/** Les jours de congé d'un bulletin, tels qu'ils sont tapés. */
export interface SaisieConges {
  acquis: Nombre;
  pris: Nombre;
}

/**
 * Le bulletin tel qu'il sera enregistré par la v2 : celui de la v1, avec les
 * congés du mois et l'identité du salarié ce jour-là. Un bulletin remplacé
 * garde les virements qu'on lui avait choisis.
 */
export function enregistrerBulletinComplet(
  d: Dossier,
  sal: Salarie,
  v: VariablesPaie,
  conges: SaisieConges,
): SaisieAcceptee & { bulletin: Omit<Bulletin, 'id'> } {
  const R = enregistrerBulletin(d, sal, v);
  const m = R.modifications[0] as Extract<Modification, { op: 'ajouter' | 'remplacer' }>;
  const ancien = m.op === 'remplacer' ? d.paie.find((p) => p.id === m.id) : undefined;
  const bulletin: Omit<Bulletin, 'id'> = {
    ...m.donnees,
    congesAcquis: num(conges.acquis),
    congesPris: num(conges.pris),
    fiche: ficheDuBulletin(sal),
    ...(ancien?.virements?.length ? { virements: ancien.virements } : {}),
  };
  return { ...R, modifications: [{ ...m, donnees: bulletin }], bulletin };
}

/**
 * Ce que le formulaire d'un bulletin propose pour ce mois : les valeurs du
 * bulletin déjà fait, sinon aucune variable et les congés de la règle générale.
 */
export function bulletinDuMois(
  d: Dossier,
  sal: Salarie,
  mois: string,
): { variables: Required<VariablesPaie>; conges: SaisieConges } {
  const x = d.paie.find((p) => p.salId === sal.id && p.mois === mois);
  const v = x?.variables;
  return {
    variables: {
      mois,
      hs25: v?.hs25 ?? 0,
      hs50: v?.hs50 ?? 0,
      prime: v?.prime ?? 0,
      absence: v?.absence ?? 0,
      datePaie: v?.datePaie || (mois ? endOfMonth(mois) : ''),
    },
    conges: { acquis: x?.congesAcquis ?? congesDuMois(sal), pris: x?.congesPris ?? 0 },
  };
}

// ───────────── Paramètres de paie ─────────────

export const AIDE_TAUX =
  'Valeurs officielles en vigueur. Elles sont vérifiées deux fois par mois ; si un taux change, tu reçois les nouvelles valeurs à saisir ici.';

/** Les paramètres de paie à afficher : libellé et valeur en vigueur. */
export function ficheTaux(
  taux: Partial<Taux> | null | undefined,
): { cle: keyof Taux; libelle: string; type: 'date' | 'nombre'; valeur: string }[] {
  const T = tauxDe(taux);
  return (Object.keys(TAUX_DEF) as (keyof Taux)[]).map((k) => ({
    cle: k,
    libelle: TAUX_LAB[k] || k,
    type: k === 'maj' ? 'date' : 'nombre',
    valeur: String(T[k]),
  }));
}

/** Enregistre les paramètres de paie tapés (par clé). */
export function enregistrerTaux(saisie: Readonly<Record<string, string>>): ResultatSaisie {
  const b: Record<string, string | number> = {};
  (Object.keys(TAUX_DEF) as (keyof Taux)[]).forEach((k) => {
    const v = String(saisie[k] ?? '').trim();
    b[k] = k === 'maj' ? v : num(v);
  });
  return {
    ok: true,
    modifications: [regler('taux', b)],
    message: 'Paramètres de paie enregistrés',
  };
}

/** Remet les valeurs officielles livrées avec le logiciel. */
export const remettreTauxParDefaut = (): ResultatSaisie => ({
  ok: true,
  modifications: [regler('taux', { ...TAUX_DEF })],
  message: 'Valeurs par défaut remises',
});
