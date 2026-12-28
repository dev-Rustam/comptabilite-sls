/**
 * Import d'une DSN (norme NEODeS) : lecture du fichier, mise à jour des fiches
 * des salariés et bulletins du mois, avec l'écart par rapport au net déclaré
 * (`parseDsn` et `importDsn` de la v1).
 *
 * Ici, aucun enregistrement : le moteur dit quoi créer ou modifier, l'API le fait.
 */
import { MOIS, endOfMonth } from './dates';
import { num, r2 } from './nombres';
import { calcBulletin, tauxDe } from './paie';
import { decodeur } from './plateforme';
import { eur } from './texte';
import type { Bulletin, DetailBulletin, Dossier, Salarie, VariablesPaie } from './types';

/** Nature du contrat (rubrique S21.G00.40.007) → type de contrat de la fiche. */
export const DSN_NAT: Readonly<Record<string, string>> = {
  '01': 'CDI',
  '02': 'CDD',
  '03': 'Intérim',
  '07': 'CDI intermittent',
  '08': "CDD d'usage",
  '09': 'CDD',
  '10': 'CDD',
  '29': 'Stage',
  '32': 'CDD',
  '50': 'Mandataire social',
  '60': "Contrat d'engagement",
  '80': 'Mandat social',
  '81': "Mandat d'élu",
  '89': 'Volontariat',
  '90': 'Autre',
  '91': 'CDI de chantier',
  '92': 'CDI de chantier',
  '93': 'Ligne de service',
};

/** Date d'une DSN (JJMMAAAA) → AAAA-MM-JJ. */
export const dsnDate = (v: string | undefined): string =>
  /^\d{8}$/.test(v || '') && v ? v.slice(4, 8) + '-' + v.slice(2, 4) + '-' + v.slice(0, 2) : '';

export interface DsnContrat {
  debut: string;
  emploi?: string;
  nature?: string;
  quotite?: number;
  modalite?: string;
  fin?: string;
  /** Taux accident du travail (%), quand la DSN en donne un. */
  tauxAt?: number;
}

export interface DsnVersement {
  date: string;
  /** Rémunération nette fiscale. */
  rnf?: number;
  /** Net versé. */
  net?: number;
  tauxPas?: number;
  pas?: number;
}

export interface DsnRemuneration {
  debut: string;
  fin?: string;
  /** 001 : brut, 002 : salaire brut chômage (heures), 010 : salaire de base. */
  type?: string;
  heures?: number;
  montant?: number;
}

export interface DsnIndividu {
  /** Numéro de Sécurité sociale, vide tant que le salarié n'en a pas (numéro technique temporaire). */
  nir: string;
  nom: string;
  prenoms: string;
  /** Matricule donné par le logiciel de paie, quand la DSN le porte. */
  matricule?: string;
  sexe: string;
  naissance: string;
  contrats: DsnContrat[];
  vers: DsnVersement[];
  rem: DsnRemuneration[];
}

export interface Dsn {
  /** Mois déclaré (AAAA-MM). */
  mois: string;
  siren: string;
  nature: string;
  ind: DsnIndividu[];
}

/** Décode le fichier : UTF-8, sinon ISO-8859-1 (l'encodage habituel des DSN). */
export function dsnTexte(octets: Uint8Array): string {
  const text = decodeur('utf-8').decode(octets);
  return text.includes('\ufffd') ? decodeur('iso-8859-1').decode(octets) : text;
}

/** Le bloc d'une personne dans une DSN, et la rubrique de son numéro de Sécurité sociale. */
const INDIVIDU = 'S21.G00.30.';
const NIR = INDIVIDU + '001';
/** Le matricule du salarié, et le taux de cotisation accident du travail de son contrat. */
const MATRICULE = INDIVIDU + '019';
const TAUX_AT = 'S21.G00.40.043';

/**
 * Lit le texte d'une DSN. Rend `null` si ce n'en est pas une.
 *
 * Une personne commence avec son bloc « Individu » (S21.G00.30). Sa première rubrique est le numéro
 * de Sécurité sociale, absent pour qui n'en a pas encore : la déclaration porte alors un numéro
 * technique temporaire (S21.G00.30.020). Les rubriques d'un bloc se suivent dans l'ordre : revenir
 * en arrière, ou revenir d'un autre bloc, c'est passer à la personne suivante. La v1 attendait
 * toujours le numéro, et versait les personnes sans numéro dans la fiche de la précédente.
 */
export function parseDsn(text: string): Dsn | null {
  const L = text
    .split(/\r?\n/)
    .map((l) => l.match(/^(S\d{2}\.G\d{2}\.\d{2}\.\d{3}),'(.*)'\s*$/))
    .flatMap((m) => (m ? [[m[1] ?? '', m[2] ?? ''] as const] : []));
  if (!L.length) return null;
  const get = (c: string): string => L.find(([k]) => k === c)?.[1] ?? '';
  const out: Dsn = {
    mois: '',
    siren: get('S21.G00.06.001'),
    nature: get('S20.G00.05.001'),
    ind: [],
  };
  const md = get('S20.G00.05.005');
  if (/^\d{8}$/.test(md)) out.mois = md.slice(4, 8) + '-' + md.slice(2, 4);
  let cur: DsnIndividu | null = null;
  let rem: DsnRemuneration | null = null;
  let precedente = '';
  L.forEach(([k, v]) => {
    const nouveau = k.startsWith(INDIVIDU) && (!precedente.startsWith(INDIVIDU) || k <= precedente);
    precedente = k;
    if (nouveau) {
      rem = null;
      cur = {
        nir: '',
        nom: '',
        prenoms: '',
        sexe: '',
        naissance: '',
        contrats: [],
        vers: [],
        rem: [],
      };
      out.ind.push(cur);
    }
    if (!cur) return;
    const dernierContrat = cur.contrats[cur.contrats.length - 1];
    const dernierVersement = cur.vers[cur.vers.length - 1];
    if (k === NIR) cur.nir = v;
    else if (k === 'S21.G00.30.002') cur.nom = v;
    else if (k === 'S21.G00.30.004') cur.prenoms = v;
    else if (k === 'S21.G00.30.005') cur.sexe = v === '01' ? 'Homme' : v === '02' ? 'Femme' : '';
    else if (k === 'S21.G00.30.006') cur.naissance = dsnDate(v);
    else if (k === MATRICULE) {
      if (v.trim()) cur.matricule = v.trim();
    } else if (k === 'S21.G00.40.001') cur.contrats.push({ debut: dsnDate(v) });
    else if (k.startsWith('S21.G00.40.') && dernierContrat) {
      if (k.endsWith('.006')) dernierContrat.emploi = v;
      if (k.endsWith('.007')) dernierContrat.nature = v;
      if (k.endsWith('.013')) dernierContrat.quotite = num(v);
      if (k.endsWith('.014')) dernierContrat.modalite = v;
      if (k === TAUX_AT && num(v) > 0) dernierContrat.tauxAt = num(v);
    } else if (k === 'S21.G00.62.001' && dernierContrat) dernierContrat.fin = dsnDate(v);
    else if (k === 'S21.G00.50.001') cur.vers.push({ date: dsnDate(v) });
    else if (k.startsWith('S21.G00.50.') && dernierVersement) {
      if (k.endsWith('.002')) dernierVersement.rnf = num(v);
      if (k.endsWith('.004')) dernierVersement.net = num(v);
      if (k.endsWith('.006')) dernierVersement.tauxPas = num(v);
      if (k.endsWith('.009')) dernierVersement.pas = num(v);
    } else if (k === 'S21.G00.51.001') {
      rem = { debut: dsnDate(v) };
      cur.rem.push(rem);
    } else if (k.startsWith('S21.G00.51.') && rem) {
      if (k.endsWith('.002')) rem.fin = dsnDate(v);
      if (k.endsWith('.011')) rem.type = v;
      if (k.endsWith('.012')) rem.heures = num(v);
      if (k.endsWith('.013')) rem.montant = num(v);
    }
  });
  return out;
}

/** Ce que l'import fait pour un salarié de la DSN. */
export interface LigneImportDsn {
  /** Fiche du salarié : à créer, ou à remplacer si elle existait. */
  salarie: { id: string; creation: boolean; donnees: Omit<Salarie, 'id'> };
  /** Bulletin du mois : à créer, ou à remplacer (`id` de l'ancien). Rien sans salaire déclaré. */
  bulletin: { id: string | null; donnees: Omit<Bulletin, 'id'> } | null;
  /** Compte rendu d'une ligne. */
  message: string;
  /** Ce qu'il reste à vérifier ou à compléter dans la fiche (v2). */
  avis?: string[];
}

export type ImportDsn =
  | { ok: false; erreur: string }
  | {
      ok: true;
      titre: string;
      mois: string;
      lignes: LigneImportDsn[];
      /** Le taux accident du travail de la société change pour celui de la DSN. */
      tauxAt?: { avant: number; apres: number };
    };

/** « 2,50 % » : le taux tel que la DSN l'écrit. */
export const tauxLisible = (t: number): string =>
  t.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) + ' %';

const nomDe = (p: DsnIndividu): string => (p.nom + ' ' + p.prenoms).trim();
const memeNom = (s: Salarie, nom: string): boolean =>
  String(s.nom || '')
    .toLowerCase()
    .replace(/\s+/g, ' ') === nom.toLowerCase();
const numeroDe = (s: Salarie): string => String(s.secu || '').replace(/\s/g, '');

/** « 3 salariés dans la DSN : 2 fiches créées, 1 fiche mise à jour. » */
export function resumeImportDsn(lignes: readonly LigneImportDsn[]): string {
  const personnes = new Set(lignes.map((l) => l.salarie.id)).size;
  const creees = lignes.filter((l) => l.salarie.creation).length;
  const connues = personnes - creees;
  const s = (n: number): string => (n > 1 ? 's' : '');
  const faits = [
    ...(creees ? [`${creees} fiche${s(creees)} créée${s(creees)}`] : []),
    ...(connues ? [`${connues} fiche${s(connues)} mise${s(connues)} à jour`] : []),
  ];
  return `${personnes} salarié${s(personnes)} dans la DSN : ${faits.join(', ')}.`;
}

const contratDe = (p: DsnIndividu): Partial<DsnContrat> => p.contrats[p.contrats.length - 1] || {};

/** Le taux accident du travail commun à tous les contrats de la DSN, s'il n'y en a qu'un. */
function tauxAtCommun(D: Dsn): number | null {
  const T = new Set(D.ind.flatMap((p) => contratDe(p).tauxAt ?? []));
  const [seul] = T;
  return T.size === 1 && seul != null ? seul : null;
}

/**
 * Les matricules de la DSN, salarié par salarié. Un matricule ne sert qu'une fois : celui qui est
 * déjà porté par quelqu'un d'autre est refusé. Un matricule déjà enregistré est définitif : seul un
 * administrateur le remplace.
 */
function matriculesDsn(
  d: Dossier,
  demandes: readonly { id: string; nom: string; matricule: string }[],
  administrateur: boolean,
): { donnes: Map<string, string>; avis: Map<string, string> } {
  const cle = (m: string): string => m.trim().toLowerCase();
  const fiches = new Map(d.salaries.map((s) => [s.id, s]));
  const donnes = new Map<string, string>();
  const avis = new Map<string, string>();
  const noms = new Map(demandes.map((x) => [x.id, x.nom]));
  for (const x of demandes) {
    const ici = String(fiches.get(x.id)?.matricule ?? '').trim();
    if (ici && cle(ici) !== cle(x.matricule) && !administrateur) {
      avis.set(
        x.id,
        `Son matricule est ${ici} ici et ${x.matricule} dans la DSN : seul un administrateur peut le changer.`,
      );
    } else if (!donnes.has(x.id)) donnes.set(x.id, x.matricule);
  }
  // celui qui garde le sien peut à son tour gêner un autre : on recommence jusqu'à ce que tout tienne
  for (let libre = false; !libre;) {
    libre = true;
    const pris = new Map<string, string>();
    for (const s of d.salaries)
      if (!donnes.has(s.id) && s.matricule) pris.set(cle(s.matricule), s.nom ?? '');
    for (const [id, m] of donnes) {
      const autre = pris.get(cle(m));
      if (autre == null) {
        pris.set(cle(m), noms.get(id) ?? '');
        continue;
      }
      donnes.delete(id);
      avis.set(id, `Le matricule ${m} de la DSN est déjà celui de ${autre || 'un autre salarié'}.`);
      libre = false;
      break;
    }
  }
  return { donnes, avis };
}

/**
 * Prépare l'import d'une DSN lue par `parseDsn`.
 *
 * Chaque salarié est retrouvé par son numéro de Sécurité sociale, sinon par son
 * nom. Une fiche qui porte le numéro de l'un et le nom d'un autre salarié de la
 * même DSN est celle du second : c'est la trace d'un import fait avant que les
 * personnes sans numéro soient lues à part.
 *
 * Le bulletin est recalculé avec les taux de la société ; le compte rendu donne
 * l'écart avec le net déclaré.
 *
 * Le matricule et le taux accident du travail sont ceux de la DSN quand elle les donne. Un taux
 * commun à tous devient celui de la société ; sinon, chacun garde le sien dans sa fiche. Une DSN
 * plus ancienne que la dernière importée ne change pas les taux enregistrés.
 *
 * @param fichier nom du fichier, gardé avec chaque bulletin
 * @param nouvelId donne l'identifiant d'une fiche à créer
 * @param administrateur peut corriger un numéro de Sécurité sociale ou un matricule déjà enregistré
 */
export function importDsn(
  d: Dossier,
  D: Dsn | null,
  fichier: string,
  nouvelId: () => string,
  administrateur = true,
): ImportDsn {
  if (!D || !D.ind.length) return { ok: false, erreur: "Ce fichier n'est pas une DSN lisible" };
  const mySiren = String(d.cfg.siret || '')
    .replace(/\D/g, '')
    .slice(0, 9);
  if (mySiren && D.siren && D.siren !== mySiren) {
    return {
      ok: false,
      erreur:
        'Cette DSN est celle du SIREN ' + D.siren + ', pas de cette société (' + mySiren + ')',
    };
  }
  const avant = tauxDe(d.taux).at;
  const commun = tauxAtCommun(D);
  const plusRecente = d.paie.some((p) => p.dsn && String(p.mois) > D.mois);
  const atSociete = commun != null && !plusRecente ? commun : avant;
  const taux = atSociete === avant ? d.taux : { ...d.taux, at: atSociete };
  const T = tauxDe(taux);
  const demandes: { id: string; nom: string; matricule: string }[] = [];
  const salaries = [...d.salaries];
  const lignes: LigneImportDsn[] = [];
  for (const p of D.ind) {
    const nom = nomDe(p);
    const autres = D.ind.filter((q) => q !== p && nomDe(q).toLowerCase() !== nom.toLowerCase());
    const c = contratDe(p);
    const memeNumero = salaries.filter((s) => p.nir && numeroDe(s) === p.nir);
    const trouve =
      memeNumero.find((s) => memeNom(s, nom)) ||
      memeNumero.find((s) => !autres.some((q) => memeNom(s, nomDe(q)))) ||
      salaries.find((s) => memeNom(s, nom));
    // sans numéro dans la DSN, celui de la fiche est gardé, sauf si c'est celui d'un autre
    const connu = p.nir || !trouve ? '' : numeroDe(trouve);
    const proprietaire = connu ? autres.find((q) => q.nir === connu) : undefined;
    const nature = DSN_NAT[c.nature ?? ''];
    const fiche: Omit<Salarie, 'id'> = {
      nom: trouve ? trouve.nom : nom,
      secu: p.nir || (proprietaire ? '' : (trouve?.secu ?? '')),
      sexe: p.sexe,
      naissance: p.naissance,
      entree: (trouve && trouve.entree) || c.debut || '',
      emploi: (trouve && trouve.emploi) || c.emploi || '',
      contrat:
        (trouve && trouve.contrat) ||
        (nature || '') + (c.modalite === '20' && nature ? ' à temps partiel' : ''),
    };
    if (c.fin) fiche.sortie = c.fin;
    // son propre taux seulement s'il n'est pas celui de la société
    if (!plusRecente && c.tauxAt != null && (c.tauxAt !== atSociete || trouve?.at != null))
      fiche.at = c.tauxAt === atSociete ? null : c.tauxAt;
    const v0: Partial<DsnVersement> = p.vers[p.vers.length - 1] || {};
    if (v0.tauxPas != null) fiche.pas = v0.tauxPas;
    const R = p.rem.filter(
      (r) =>
        !D.mois || String(r.debut).slice(0, 7) === D.mois || String(r.fin).slice(0, 7) === D.mois,
    );
    const brut = r2(
      R.filter((r) => r.type === '001').reduce((s, r) => s + (r.montant as number), 0),
    );
    const base = R.find((r) => r.type === '010');
    const h = (R.find((r) => r.type === '002' && r.heures) || base || {}).heures;
    if (h) fiche.heures = h;
    if (base) fiche.salaireBase = base.montant;
    else if (brut) fiche.salaireBase = brut;
    let sal: Salarie;
    let donnees: Omit<Salarie, 'id'>;
    if (trouve) {
      const { id, ...old } = trouve;
      donnees = { ...old, ...fiche };
      sal = { ...trouve, ...fiche };
      salaries[salaries.indexOf(trouve)] = sal;
      lignes.push({ salarie: { id, creation: false, donnees }, bulletin: null, message: '' });
    } else {
      const id = nouvelId();
      donnees = { heures: T.heuresMois, ...fiche };
      sal = { id, ...donnees };
      salaries.push(sal);
      lignes.push({ salarie: { id, creation: true, donnees }, bulletin: null, message: '' });
    }
    const ligne = lignes[lignes.length - 1] as LigneImportDsn;
    if (p.matricule) demandes.push({ id: ligne.salarie.id, nom, matricule: p.matricule });
    const avis: string[] = [];
    if (proprietaire && !administrateur) {
      avis.push(
        `Sa fiche porte le numéro de Sécurité sociale de ${nomDe(proprietaire)} : demande à un administrateur de l'effacer.`,
      );
    } else if (!fiche.secu) {
      avis.push(
        'Pas encore de numéro de Sécurité sociale dans la DSN : complète sa fiche dès qu’il est connu.',
      );
    }
    if (fiche.at != null)
      avis.push(
        `Son taux accident du travail est ${tauxLisible(num(fiche.at))}, celui de la DSN : il est gardé dans sa fiche.`,
      );
    if (avis.length) ligne.avis = avis;
    if (!D.mois || !brut) {
      ligne.message = nom + ' : fiche mise à jour, pas de salaire dans la DSN';
      continue;
    }
    const v: VariablesPaie & { prime: number; absence: number } = {
      mois: D.mois,
      hs25: 0,
      hs50: 0,
      prime: r2(brut - num(sal.salaireBase)),
      absence: 0,
      datePaie: v0.date || endOfMonth(D.mois),
    };
    if (v.prime < 0) {
      v.absence = -v.prime;
      v.prime = 0;
    }
    // une DSN plus ancienne que la dernière importée ne change pas les taux : son bulletin garde le sien
    const alors = plusRecente && c.tauxAt != null ? { ...sal, at: c.tauxAt } : sal;
    const B: DetailBulletin = calcBulletin(alors, v, taux);
    const ecart = v0.net != null ? r2(B.net - v0.net) : null;
    const old = d.paie.find((x) => x.salId === sal.id && x.mois === D.mois);
    ligne.bulletin = {
      id: old ? old.id : null,
      donnees: {
        mois: D.mois,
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
        tauxMaj: T.maj,
        dsn: { fichier, net: v0.net ?? null, pas: v0.pas ?? null, rnf: v0.rnf ?? null, brut },
      },
    };
    ligne.message =
      nom +
      ' : brut ' +
      eur(brut) +
      ', net calculé ' +
      eur(B.net) +
      (ecart == null
        ? ''
        : ecart === 0
          ? ' = net déclaré'
          : ' (net déclaré ' + eur(v0.net) + ', écart ' + eur(ecart) + ')');
  }
  const M = matriculesDsn(d, demandes, administrateur);
  for (const l of lignes) {
    const { id, donnees } = l.salarie;
    const m = M.donnes.get(id);
    if (m) donnees.matricule = m;
    const refus = M.avis.get(id);
    if (refus) l.avis = [...(l.avis ?? []), refus];
  }
  return {
    ok: true,
    ...(atSociete === avant ? {} : { tauxAt: { avant, apres: atSociete } }),
    titre: 'DSN de ' + (D.mois ? MOIS[+D.mois.slice(5) - 1] + ' ' + D.mois.slice(0, 4) : ''),
    mois: D.mois,
    lignes,
  };
}
