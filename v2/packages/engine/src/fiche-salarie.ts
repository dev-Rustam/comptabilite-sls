/**
 * La fiche d'un salarié en v2 : les champs de la v1, rangés par groupe, avec
 * l'adresse, le matricule, l'ancienneté et ce que le salarié avait déjà avant
 * d'arriver dans le logiciel.
 */
import type { ImportDsn } from './dsn';
import {
  ajouter,
  regler,
  remplacer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { num } from './nombres';
import { enregistrerSalarie, ficheSalarie, type ChampRempli, type ChampSalarie } from './salaires';
import {
  definitifsChanges,
  estDefinitif,
  ficheDuBulletin,
  garderDefinitifs,
  matriculeSuivant,
  refusDefinitifs,
} from './suivi-paie';
import type { Bulletin, Dossier, Salarie } from './types';

/** Les champs ajoutés par la v2. */
export const CHAMPS_SALARIE_V2: readonly ChampSalarie[] = [
  { cle: 'adr', libelle: 'Adresse', type: 'texte' },
  { cle: 'ville', libelle: 'Code postal et ville', type: 'texte' },
  { cle: 'matricule', libelle: 'Matricule', type: 'texte' },
  { cle: 'anciennete', libelle: "Date d'ancienneté (si elle est différente)", type: 'date' },
  { cle: 'repriseBulletins', libelle: 'Nombre de bulletins déjà faits', type: 'nombre' },
  { cle: 'repriseConges', libelle: 'Jours de congé restants', type: 'nombre' },
  { cle: 'repriseAnnee', libelle: 'Année des cumuls', type: 'nombre' },
  { cle: 'repriseBrut', libelle: 'Cumul brut (€)', type: 'nombre' },
  { cle: 'repriseNet', libelle: 'Cumul net payé (€)', type: 'nombre' },
  { cle: 'repriseImposable', libelle: 'Cumul net imposable (€)', type: 'nombre' },
  { cle: 'repriseHeures', libelle: 'Cumul des heures payées', type: 'nombre' },
];

/** Les groupes du formulaire : chaque champ est dans un groupe et un seul (vérifié par un test). */
const GROUPES: readonly { titre: string; aide?: string; cles: readonly (keyof Salarie)[] }[] = [
  {
    titre: 'Identité',
    cles: [
      'nom',
      'adr',
      'ville',
      'sexe',
      'naissance',
      'nationalite',
      'secu',
      'titreType',
      'titreNum',
    ],
  },
  {
    titre: 'Contrat',
    cles: [
      'matricule',
      'emploi',
      'classification',
      'statut',
      'contrat',
      'entree',
      'anciennete',
      'sortie',
      'suivi',
    ],
  },
  {
    titre: 'Salaire et cotisations',
    cles: [
      'salaireBase',
      'heures',
      'pas',
      'mutuelleSal',
      'mutuellePat',
      'prevSalPct',
      'prevPatPct',
      'prevSal',
      'prevPat',
    ],
  },
  {
    titre: 'Avant ce logiciel',
    aide: "Seulement si ce salarié a déjà eu des bulletins ailleurs : recopie les chiffres de son dernier bulletin fait avant celui d'ici. Ils s'ajoutent au numéro, aux congés et aux cumuls de l'année.",
    cles: [
      'repriseBulletins',
      'repriseConges',
      'repriseAnnee',
      'repriseBrut',
      'repriseNet',
      'repriseImposable',
      'repriseHeures',
    ],
  },
];

export interface ChampFiche extends ChampRempli {
  /** Définitif et déjà rempli : seul un administrateur peut le changer. */
  verrouille: boolean;
}

export interface GroupeFiche {
  titre: string;
  aide?: string;
  champs: ChampFiche[];
}

/** La fiche telle que le formulaire l'ouvre. Un salarié sans matricule se voit proposer le suivant. */
export function ficheComplete(
  d: Dossier,
  x: Salarie | null,
): { nouveau: boolean; titre: string; bouton: string; groupes: GroupeFiche[] } {
  const F = ficheSalarie(x, d.taux);
  const tous = new Map<string, ChampRempli>(F.champs.map((c) => [c.cle, c]));
  for (const c of CHAMPS_SALARIE_V2) {
    const v = x?.[c.cle] as string | number | null | undefined;
    tous.set(c.cle, { ...c, valeur: v == null ? '' : String(v).replace('.', ',') });
  }
  for (const k of ['adr', 'ville', 'matricule'] as const) {
    (tous.get(k) as ChampRempli).valeur = x?.[k] ?? '';
  }
  const mat = tous.get('matricule') as ChampRempli;
  if (!mat.valeur) mat.valeur = matriculeSuivant(d);
  return {
    nouveau: F.nouveau,
    titre: F.titre,
    bouton: F.bouton,
    groupes: GROUPES.map(({ titre, aide, cles }) => ({
      titre,
      ...(aide ? { aide } : {}),
      champs: cles.map((k) => ({
        ...(tous.get(k) as ChampRempli),
        verrouille: estDefinitif(k) && !!x && !!String(x[k] ?? '').trim(),
      })),
    })),
  };
}

/**
 * Enregistre la fiche. Un matricule ne sert qu'une fois ; laissé vide à la
 * création, le suivant est donné. Les champs définitifs ne changent plus, sauf
 * par un administrateur (l'API le vérifie aussi).
 */
export function enregistrerFiche(
  d: Dossier,
  x: Salarie | null,
  saisie: Readonly<Record<string, string>>,
  superAdmin: boolean,
): ResultatSaisie {
  const R = enregistrerSalarie(d, x, saisie);
  if (!R.ok) return R;
  const m = R.modifications[0];
  if (m?.op !== 'ajouter' && m?.op !== 'remplacer') return R;
  const fiche = { ...m.donnees } as Record<string, unknown>;
  for (const c of CHAMPS_SALARIE_V2) {
    const v = String(saisie[c.cle] ?? '').trim();
    if (v) fiche[c.cle] = c.type === 'nombre' ? num(v) : v;
    else delete fiche[c.cle];
  }
  if (!x && !fiche.matricule) fiche.matricule = matriculeSuivant(d);
  const mat = typeof fiche.matricule === 'string' ? fiche.matricule.toLowerCase() : '';
  const autre =
    mat && d.salaries.find((s) => s.id !== x?.id && s.matricule?.trim().toLowerCase() === mat);
  if (autre) {
    return {
      ok: false,
      message: `Le matricule ${fiche.matricule as string} est déjà celui de ${autre.nom ?? 'un autre salarié'}`,
    };
  }
  if (x && !superAdmin) {
    const changes = definitifsChanges(x, fiche);
    if (changes.length) return { ok: false, message: refusDefinitifs(changes) };
  }
  return { ...R, modifications: [{ ...m, donnees: fiche }] };
}

/**
 * Ce qu'il faut enregistrer pour une DSN importée. En plus de la v1 : un
 * matricule pour chaque nouveau salarié (celui de la DSN, sinon le suivant), le
 * taux accident du travail de la société quand la DSN en donne un autre, les champs définitifs gardés tels
 * quels (sauf pour un administrateur), et, sur un bulletin déjà fait,
 * les congés du mois et les virements choisis.
 */
export function enregistrerDsn(
  d: Dossier,
  R: Extract<ImportDsn, { ok: true }>,
  superAdmin: boolean,
): Modification[] {
  const lot: Modification[] = [];
  if (R.tauxAt) lot.push(regler('taux', { ...d.taux, at: R.tauxAt.apres }));
  // les matricules de la DSN sont tous réservés avant d'en inventer un
  let suite: Dossier = {
    ...d,
    salaries: [...d.salaries, ...R.lignes.map((l) => ({ ...l.salarie.donnees, id: '' }))],
  };
  for (const { salarie, bulletin } of R.lignes) {
    const ancienne = d.salaries.find((s) => s.id === salarie.id);
    let fiche: Omit<Salarie, 'id'> = salarie.donnees;
    if (!ancienne) fiche = { ...fiche, matricule: fiche.matricule || matriculeSuivant(suite) };
    else if (!superAdmin) fiche = garderDefinitifs(ancienne, fiche);
    const complete = { ...fiche, id: salarie.id };
    suite = {
      ...suite,
      salaries: [...suite.salaries.filter((s) => s.id !== salarie.id), complete],
    };
    lot.push(remplacer('salaries', salarie.id, fiche));
    if (!bulletin) continue;
    const vieux = bulletin.id ? d.paie.find((p) => p.id === bulletin.id) : undefined;
    const donnees: Omit<Bulletin, 'id'> = {
      ...bulletin.donnees,
      fiche: ficheDuBulletin(complete),
      ...(vieux?.congesAcquis == null ? {} : { congesAcquis: vieux.congesAcquis }),
      ...(vieux?.congesPris == null ? {} : { congesPris: vieux.congesPris }),
      ...(vieux?.virements?.length ? { virements: vieux.virements } : {}),
    };
    lot.push(bulletin.id ? remplacer('paie', bulletin.id, donnees) : ajouter('paie', donnees));
  }
  return lot;
}
