/**
 * Ce qu'un compte peut ouvrir dans une société : rien, voir ou faire, rubrique par rubrique.
 *
 * C'est le comptable qui choisit pour ses clients et pour ses collaborateurs, et le client pour les
 * gens de son entreprise : personne ne donne plus que ce qu'il a. L'API applique ces règles à chaque
 * demande ; le site s'en sert seulement pour ne montrer que ce qui est ouvert. Un compte sans autorisations
 * (`null`) ouvre tout, comme en v1 : une entreprise qui tient seule sa comptabilité, un comptable,
 * un administrateur.
 */
import type { Collection, Modification, Reglage } from './modifications';
import { r2 } from './nombres';
import { stockAt } from './stock';
import {
  dossierVide,
  type Achat,
  type Bulletin,
  type ConfigSociete,
  type Dossier,
  type Facture,
  type LigneBanque,
  type Produit,
} from './types';

export const NIVEAUX = ['rien', 'voir', 'faire'] as const;
export type Niveau = (typeof NIVEAUX)[number];

export const RUBRIQUES = [
  'accueil',
  'ventes',
  'justificatifs',
  'bulletins',
  'banque',
  'achats',
  'stock',
  'resultat',
  'documents',
  'societe',
] as const;
export type Rubrique = (typeof RUBRIQUES)[number];

export type Droits = Readonly<Record<Rubrique, Niveau>>;

/** Le nom de chaque rubrique, et ce qu'elle montre quand son nom ne suffit pas. */
export const TEXTES_RUBRIQUES: Readonly<Record<Rubrique, { nom: string; aide?: string }>> = {
  accueil: { nom: 'Accueil avec la TVA' },
  ventes: { nom: 'Factures et devis' },
  justificatifs: { nom: 'Justificatifs' },
  bulletins: { nom: 'Bulletins de paie', aide: 'Voir et télécharger, jamais en créer.' },
  banque: { nom: 'Banque' },
  achats: { nom: 'Achats' },
  stock: { nom: 'Stock' },
  resultat: {
    nom: 'Résultat et bilan',
    aide: 'Montre aussi la TVA et le journal, donc le détail des achats et de la banque.',
  },
  documents: { nom: 'Documents de la société' },
  societe: { nom: 'Réglages de la société' },
};

/**
 * Le plus qu'un client peut avoir. Son comptable prépare les bulletins de paie : « faire » n'existe
 * pas, même par erreur. L'accueil est une page à lire.
 */
export const MAXIMUM_CLIENT: Droits = {
  accueil: 'voir',
  ventes: 'faire',
  justificatifs: 'faire',
  bulletins: 'voir',
  banque: 'faire',
  achats: 'faire',
  stock: 'faire',
  resultat: 'faire',
  documents: 'faire',
  societe: 'faire',
};

/** Le plus qu'un collaborateur du cabinet peut avoir : tout ce que fait son comptable, paie comprise. */
export const MAXIMUM_CABINET: Droits = { ...MAXIMUM_CLIENT, bulletins: 'faire' };

const RIEN: Droits = {
  accueil: 'rien',
  ventes: 'rien',
  justificatifs: 'rien',
  bulletins: 'rien',
  banque: 'rien',
  achats: 'rien',
  stock: 'rien',
  resultat: 'rien',
  documents: 'rien',
  societe: 'rien',
};

const ESSENTIEL: Droits = {
  accueil: 'voir',
  ventes: 'faire',
  justificatifs: 'faire',
  bulletins: 'voir',
  banque: 'rien',
  achats: 'rien',
  stock: 'rien',
  resultat: 'rien',
  documents: 'rien',
  societe: 'rien',
};

/** Un choix tout prêt : un nom, ce qu'il permet, et les autorisations. */
export interface ProfilDroits {
  nom: string;
  texte: string;
  droits: Droits;
}

/** Les trois profils tout prêts d'un client. */
export const PROFILS_CLIENT = {
  essentiel: {
    nom: 'Essentiel',
    texte: 'La TVA, les factures, les devis, les justificatifs et les bulletins.',
    droits: ESSENTIEL,
  },
  suivi: {
    nom: 'Suivi',
    texte: 'Essentiel, plus voir la banque et le résultat.',
    droits: { ...ESSENTIEL, banque: 'voir', resultat: 'voir' },
  },
  autonome: {
    nom: 'Autonome',
    texte: 'Tout, sauf la paie : pour un client qui tient lui-même sa compta.',
    droits: MAXIMUM_CLIENT,
  },
} as const satisfies Record<string, ProfilDroits>;
export type NomProfil = keyof typeof PROFILS_CLIENT;

/** Ce qu'un client invité par son comptable peut ouvrir au départ. */
export const DROITS_DE_DEPART: Droits = ESSENTIEL;

/** Les trois profils tout prêts d'un collaborateur du cabinet. Son comptable peut les ajuster. */
export const PROFILS_CABINET = {
  saisie: {
    nom: 'Saisie',
    texte: 'Les achats, les justificatifs, la banque et le rapprochement.',
    // rapprocher un encaissement marque la facture comme payée ; un achat peut entrer en stock
    droits: {
      ...RIEN,
      accueil: 'voir',
      ventes: 'faire',
      justificatifs: 'faire',
      banque: 'faire',
      achats: 'faire',
      stock: 'faire',
    },
  },
  paie: {
    nom: 'Paie',
    texte: 'Les salariés, les bulletins et les notes de frais, rien d’autre.',
    droits: { ...RIEN, bulletins: 'faire' },
  },
  revision: {
    nom: 'Révision',
    texte: 'Voir tout et corriger les écritures, sans créer de compte.',
    droits: MAXIMUM_CABINET,
  },
} as const satisfies Record<string, ProfilDroits>;

const rang = (n: Niveau): number => NIVEAUX.indexOf(n);

/** Ces autorisations, sans jamais dépasser le plafond : personne ne donne plus que ce qu'il a. */
export const plafonner = (droits: Droits, plafond: Droits | null): Droits =>
  plafond
    ? (Object.fromEntries(
        RUBRIQUES.map((r) => [r, rang(droits[r]) > rang(plafond[r]) ? plafond[r] : droits[r]]),
      ) as Record<Rubrique, Niveau>)
    : droits;

const TOUT_VOIR = Object.fromEntries(RUBRIQUES.map((r) => [r, 'voir'])) as Record<Rubrique, Niveau>;

/**
 * Les profils tout prêts des gens de l'entreprise d'un client, dans la limite de ce que ce client
 * ouvre lui-même.
 */
export const profilsSousCompte = (
  plafond: Droits | null,
): Record<'associe' | 'assistante' | 'vendeur', ProfilDroits> => ({
  associe: {
    nom: 'Associé',
    texte:
      'Regarde la même chose que toi, sans rien modifier. Les bulletins de paie restent fermés.',
    droits: plafonner({ ...TOUT_VOIR, bulletins: 'rien' }, plafond),
  },
  assistante: {
    nom: 'Assistante',
    texte:
      'Fait les factures et les devis, dépose les tickets. Ne voit ni les bulletins ni la banque.',
    droits: plafonner({ ...RIEN, ventes: 'faire', justificatifs: 'faire' }, plafond),
  },
  vendeur: {
    nom: 'Vendeur',
    texte: 'Fait des devis et des factures. Ne voit ni la TVA ni les chiffres de la société.',
    droits: plafonner({ ...RIEN, ventes: 'faire' }, plafond),
  },
});

/** Ces autorisations permettent-elles de voir (ou de faire) dans cette rubrique ? */
export const permet = (droits: Droits | null, rubrique: Rubrique, niveau: Niveau): boolean =>
  !droits || rang(droits[rubrique]) >= rang(niveau);

/** Le profil qui correspond exactement à ces autorisations, s'il y en a un. */
export const profilParmi = <P extends string>(
  profils: Readonly<Record<P, ProfilDroits>>,
  droits: Droits,
): P | null =>
  (Object.keys(profils) as P[]).find((p) =>
    RUBRIQUES.every((r) => profils[p].droits[r] === droits[r]),
  ) ?? null;
export const profilDe = (droits: Droits): NomProfil | null => profilParmi(PROFILS_CLIENT, droits);

/**
 * Des autorisations lues dans la base ou reçues d'un navigateur. Une rubrique absente ou illisible
 * est fermée, et aucune ne dépasse le maximum.
 */
export function lireDroits(brut: unknown, maximum: Droits = MAXIMUM_CLIENT): Droits {
  const b = (typeof brut === 'object' && brut !== null ? brut : {}) as Record<string, unknown>;
  const lire = (r: Rubrique): Niveau => {
    const n = Object.hasOwn(b, r) ? NIVEAUX.find((x) => x === b[r]) : undefined;
    return n === undefined ? 'rien' : rang(n) > rang(maximum[r]) ? maximum[r] : n;
  };
  return Object.fromEntries(RUBRIQUES.map((r) => [r, lire(r)])) as Record<Rubrique, Niveau>;
}

/**
 * L'écran simple d'un client : sans les comptes comptables ni les rapprochements. Celui qui range
 * lui-même ses achats et sa banque garde les écrans complets.
 */
export const ecranSimple = (droits: Droits | null): boolean =>
  !permet(droits, 'achats', 'faire') || !permet(droits, 'banque', 'faire');

// ───────────── Ce qui se lit ─────────────

const idsDuLien = (b: LigneBanque, type: string): string[] =>
  b.lien?.type === type ? [b.lien.id, ...(b.lien.ids ?? [])] : [];

/** Les salaires pour les calculs : ni nom, ni détail du bulletin. Les montants restent au centime près. */
const paieSansNom = (paie: readonly Bulletin[]): Bulletin[] =>
  paie.map(({ id, mois, brut, net, pas, cotSal, cotPat, virements }) => ({
    id,
    mois,
    brut,
    net,
    pas,
    cotSal,
    cotPat,
    ...(virements ? { virements } : {}),
  }));

/** Les produits sans leur coût ; la quantité en stock reste juste. */
function produitsSansCout(d: Dossier, factures: Facture[], achats: Achat[]): Produit[] {
  const fin = '9999-12-31';
  const nus = d.produits.map(({ id, nom, ref, prixVente }) => ({ id, nom, ref, prixVente }));
  const reel = stockAt(d, fin);
  const vu = stockAt({ ...dossierVide(), produits: nus, factures, achats }, fin);
  return nus.map((p) => ({
    ...p,
    stockInit: r2((reel[p.id]?.stock ?? 0) - (vu[p.id]?.stock ?? 0)),
  }));
}

/**
 * Le dossier tel que ce compte peut le lire : ce que montrent les écrans qui lui sont ouverts, et
 * rien d'autre. Les calculs faits dessus donnent les mêmes montants que sur le dossier complet.
 */
export function dossierVisible(d: Dossier, droits: Droits | null): Dossier {
  if (!droits) return d;
  const voit = (r: Rubrique): boolean => permet(droits, r, 'voir');
  // le journal et la balance montrent toute la comptabilité
  const compta = voit('resultat');
  // préparer la paie : les salariés, leurs bulletins, leurs notes de frais, et leurs virements déjà reliés
  const paye = permet(droits, 'bulletins', 'faire');
  const virementsPaie = new Set(paye ? d.paie.flatMap((p) => p.virements ?? []) : []);
  const notesFrais = new Set(paye ? d.achats.flatMap((a) => (a.avance ? [a.id] : [])) : []);
  // relier un paiement demande de voir tout ce qu'il peut régler
  const rapproche = permet(droits, 'banque', 'faire');

  const regles = (type: string): Set<string> =>
    new Set(voit('banque') ? d.banque.flatMap((b) => idsDuLien(b, type)) : []);
  const facturesReglees = regles('inv');
  const achatsRegles = regles('buy');
  const factures =
    voit('ventes') || compta || rapproche
      ? d.factures
      : d.factures.filter(
          (f) =>
            facturesReglees.has(f.id) || (voit('stock') && !!f.lignes?.some((l) => l.pid != null)),
        );
  const achats =
    voit('achats') || compta || rapproche
      ? d.achats
      : d.achats.filter(
          (a) =>
            achatsRegles.has(a.id) ||
            notesFrais.has(a.id) ||
            (voit('stock') && !!a.produits?.some((l) => l.pid)),
        );

  const mesFactures = new Set(voit('ventes') ? d.factures.map((f) => f.id) : []);
  const mesAchats = new Set(voit('achats') ? d.achats.map((a) => a.id) : []);
  const toutLaBanque = voit('banque') || compta;
  const banque = toutLaBanque
    ? d.banque
    : d.banque.filter(
        (b) =>
          virementsPaie.has(b.id) ||
          (paye && !!b.frais) ||
          idsDuLien(b, 'inv').some((id) => mesFactures.has(id)) ||
          idsDuLien(b, 'buy').some((id) => mesAchats.has(id)),
      );

  const piecesAchats = new Set(achats.flatMap((a) => (a.pieceId ? [a.pieceId] : [])));
  const piecesBanque = new Set(
    banque.flatMap((b) => (b.justif?.pieceId ? [b.justif.pieceId] : [])),
  );
  const achatsVus = new Set(achats.map((a) => a.id));
  // la TVA déductible compte aussi les justificatifs lus mais pas encore rangés
  const pieces =
    voit('justificatifs') || compta
      ? d.pieces
      : d.pieces.filter(
          (p) => piecesAchats.has(p.id) || piecesBanque.has(p.id) || achatsVus.has(p.achatId ?? ''),
        );

  return {
    ...dossierVide(),
    factures,
    achats,
    banque,
    pieces,
    clients: voit('ventes') ? d.clients : [],
    devis: voit('ventes') ? d.devis : [],
    produits:
      voit('stock') || compta
        ? d.produits
        : voit('ventes') || voit('achats')
          ? produitsSansCout(d, factures, achats)
          : [],
    // avec la banque seule : quels virements sont des salaires, sans aucun montant de paie
    paie: paye
      ? d.paie
      : compta
        ? paieSansNom(d.paie)
        : voit('banque')
          ? d.paie.flatMap(({ id, virements }) => (virements?.length ? [{ id, virements }] : []))
          : [],
    // l'effectif se compte dans les comptes annuels : ni nom, ni salaire, ni numéro de sécurité sociale
    salaries: paye
      ? d.salaries
      : compta
        ? d.salaries.map(({ id, entree, sortie, contrat }) => ({ id, entree, sortie, contrat }))
        : [],
    documents: voit('documents') || voit('societe') ? d.documents : [],
    immos: compta || voit('societe') ? d.immos : [],
    odinv: compta ? d.odinv : [],
    ouv: compta || voit('societe') ? d.ouv : {},
    fiscal: compta || voit('societe') ? d.fiscal : {},
    soc: voit('societe') || paye ? d.soc : {},
    taux: paye ? d.taux : {},
    modeles: voit('ventes') || voit('societe') ? d.modeles : {},
    cfg: sansChamps(d.cfg, champsCaches(droits)),
  };
}

/** Les champs de la fiche de la société que ce compte ne voit pas. */
const champsCaches = (droits: Droits): (keyof ConfigSociete)[] => [
  ...(permet(droits, 'banque', 'voir') || permet(droits, 'resultat', 'voir')
    ? []
    : (['soldeBanque', 'soldeDate', 'regles', 'couleurs'] as const)),
  ...(permet(droits, 'societe', 'voir') || permet(droits, 'bulletins', 'faire')
    ? []
    : (['prevNc', 'prevCa', 'matricule'] as const)),
];

const sansChamps = (c: ConfigSociete, champs: readonly (keyof ConfigSociete)[]): ConfigSociete =>
  Object.fromEntries(Object.entries(c).filter(([k]) => !champs.includes(k as keyof ConfigSociete)));

/** Les identifiants des fichiers que ce compte peut ouvrir : ceux que montre un écran qui lui est ouvert. */
export function fichiersVisibles(d: Dossier, droits: Droits | null): Set<string> {
  const v = dossierVisible(d, droits);
  const voit = (...R: Rubrique[]): boolean => R.some((r) => permet(droits, r, 'voir'));
  // le journal cite les achats et leurs justificatifs, il n'ouvre pas leurs fichiers
  const justifs = voit('justificatifs', 'achats', 'banque');
  const notes = permet(droits, 'bulletins', 'faire') ? v.achats.filter((a) => a.avance) : [];
  const idsNotes = new Set(notes.map((a) => a.id));
  const F = [
    ...v.factures.map((f) => f.fichier?.id),
    ...notes.map((a) => a.justif?.id),
    ...v.pieces.filter((p) => idsNotes.has(p.achatId ?? '')).map((p) => p.fileId),
    ...(justifs
      ? [
          ...v.achats.map((a) => a.justif?.id),
          ...v.banque.map((b) => b.justif?.id),
          ...v.pieces.map((p) => p.fileId),
        ]
      : []),
    ...v.documents.map((x) => x.fichier?.id),
    ...(v.modeles.versions ?? []).map((m) => m.logo?.id),
  ];
  return new Set(F.filter((id): id is string => !!id));
}

// ───────────── Ce qui s'écrit ─────────────

/** La rubrique à avoir « à faire » pour écrire dans chaque liste. Un client n'a jamais la paie « à faire ». */
const ECRIRE_LISTE: Readonly<Record<Collection, readonly Rubrique[]>> = {
  factures: ['ventes'],
  devis: ['ventes'],
  clients: ['ventes'],
  achats: ['achats'],
  banque: ['banque'],
  produits: ['stock'],
  pieces: ['justificatifs', 'achats'],
  documents: ['documents', 'societe'],
  immos: ['resultat', 'societe'],
  odinv: ['resultat'],
  paie: ['bulletins'],
  salaries: ['bulletins'],
  // la Situation n'est à aucune rubrique : ni un client ni un collaborateur ne l'ouvre
  banqueBis: [],
};
const ECRIRE_REGLAGE: Readonly<Record<Reglage, readonly Rubrique[]>> = {
  societe: ['societe'],
  social: ['societe', 'bulletins'],
  fiscal: ['societe', 'resultat'],
  ouverture: ['societe', 'resultat'],
  modeles: ['ventes', 'societe'],
  taux: ['bulletins'],
  situation: [],
};

/** Les champs de la fiche de la société qu'une autre rubrique met à jour en passant : les compteurs, le solde… */
const CHAMPS_SOCIETE: Partial<Record<Rubrique, readonly (keyof ConfigSociete)[]>> = {
  ventes: ['next', 'nextDevis'],
  banque: ['soldeBanque', 'soldeDate', 'regles', 'couleurs', 'tvaCarburant'],
  resultat: ['presentation', 'demande', 'dirigeant', 'creation'],
};
const champsPermis = (droits: Droits): (keyof ConfigSociete)[] =>
  (Object.keys(CHAMPS_SOCIETE) as Rubrique[])
    .filter((r) => permet(droits, r, 'faire'))
    .flatMap((r) => CHAMPS_SOCIETE[r] ?? []);

export const REFUS_DROITS = {
  paie: 'C’est ton comptable qui prépare la paie : tu peux voir et télécharger les bulletins.',
  voir: (r: Rubrique): string =>
    `Tu peux regarder « ${TEXTES_RUBRIQUES[r].nom} », pas modifier. Demande à la personne qui règle tes accès.`,
  situation: 'L’onglet Situation n’est pas ouvert pour toi.',
  range: 'Ton comptable a déjà rangé ce document : demande-lui de le changer.',
  rien: (r: Rubrique): string =>
    `« ${TEXTES_RUBRIQUES[r].nom} » n’est pas ouvert pour toi. Demande à la personne qui règle tes accès.`,
} as const;

/** Pourquoi ces autorisations ne suffisent pas : la rubrique est fermée, ou ouverte seulement à la lecture. */
export const refusDroit = (droits: Droits, r: Rubrique, voulu: Niveau): string =>
  voulu === 'faire' && r === 'bulletins'
    ? REFUS_DROITS.paie
    : voulu === 'faire' && permet(droits, r, 'voir')
      ? REFUS_DROITS.voir(r)
      : REFUS_DROITS.rien(r);

/** Cette modification écrit dans l'onglet Situation. */
export const toucheSituation = (m: Modification): boolean =>
  m.op === 'regler' ? m.reglage === 'situation' : m.collection === 'banqueBis';

/**
 * Une note de frais est un achat avancé par quelqu'un : qui prépare la paie peut l'écrire sans avoir
 * les achats. L'API vérifie en plus que la fiche déjà enregistrée en est bien une.
 */
const toucheNoteFrais = (m: Modification): boolean => {
  if (m.op === 'regler') return false;
  if (m.collection === 'pieces')
    return (
      m.op === 'modifier' && Object.keys(m.donnees).every((k) => k === 'achatId' || k === 'sens')
    );
  if (m.collection !== 'achats') return false;
  if (m.op === 'supprimer') return true;
  const { avance } = m.donnees as Partial<Achat>;
  return m.op === 'modifier' ? !Object.hasOwn(m.donnees, 'avance') || !!avance : !!avance;
};

/** Ces autorisations n'ouvrent dans les achats que les notes de frais. */
export const seulementNotesFrais = (droits: Droits): boolean =>
  permet(droits, 'bulletins', 'faire') && !permet(droits, 'achats', 'faire');

/** Le refus d'une modification, ou `null` si ces autorisations la permettent. */
export function refusModification(droits: Droits | null, m: Modification): string | null {
  if (!droits) return null;
  if (seulementNotesFrais(droits) && toucheNoteFrais(m)) return null;
  const R = m.op === 'regler' ? ECRIRE_REGLAGE[m.reglage] : ECRIRE_LISTE[m.collection];
  if (R.some((r) => permet(droits, r, 'faire'))) {
    // l'écran simple dépose un document et retire celui envoyé par erreur : le reste est au comptable
    const lecture = m.op !== 'regler' && m.collection === 'pieces' && m.op !== 'supprimer';
    return lecture && !permet(droits, 'achats', 'faire')
      ? refusDroit(droits, 'achats', 'faire')
      : null;
  }
  if (m.op === 'regler' && m.reglage === 'societe' && champsPermis(droits).length) return null;
  if (toucheSituation(m)) return REFUS_DROITS.situation;
  return refusDroit(droits, R[0] ?? 'bulletins', 'faire');
}

/**
 * La fiche de la société à enregistrer quand un compte limité l'envoie. Ce qu'il ne voit pas, ou
 * n'a pas le droit de changer, garde sa valeur.
 */
export function ficheSocietePermise(
  droits: Droits | null,
  reelle: ConfigSociete,
  envoyee: ConfigSociete,
): ConfigSociete {
  if (!droits) return envoyee;
  const garder = (de: ConfigSociete, champs: readonly (keyof ConfigSociete)[]): ConfigSociete =>
    Object.fromEntries(champs.filter((k) => Object.hasOwn(de, k)).map((k) => [k, de[k]]));
  if (!permet(droits, 'societe', 'faire'))
    return { ...reelle, ...garder(envoyee, champsPermis(droits)) };
  const caches = champsCaches(droits);
  return { ...sansChamps(envoyee, caches), ...garder(reelle, caches) };
}
