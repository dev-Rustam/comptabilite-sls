/**
 * Ce qu'un compte peut ouvrir dans une société : rien, voir ou faire, rubrique par rubrique.
 *
 * C'est le comptable qui choisit pour ses clients. L'API applique ces règles à chaque demande ; le
 * site s'en sert seulement pour ne montrer que ce qui est ouvert. Un compte sans autorisations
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

export interface ProfilClient {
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
} as const satisfies Record<string, ProfilClient>;
export type NomProfil = keyof typeof PROFILS_CLIENT;

/** Ce qu'un client invité par son comptable peut ouvrir au départ. */
export const DROITS_DE_DEPART: Droits = ESSENTIEL;

const rang = (n: Niveau): number => NIVEAUX.indexOf(n);

/** Ces autorisations permettent-elles de voir (ou de faire) dans cette rubrique ? */
export const permet = (droits: Droits | null, rubrique: Rubrique, niveau: Niveau): boolean =>
  !droits || rang(droits[rubrique]) >= rang(niveau);

/** Le profil qui correspond exactement à ces autorisations, s'il y en a un. */
export const profilDe = (droits: Droits): NomProfil | null =>
  (Object.keys(PROFILS_CLIENT) as NomProfil[]).find((p) =>
    RUBRIQUES.every((r) => PROFILS_CLIENT[p].droits[r] === droits[r]),
  ) ?? null;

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
          (a) => achatsRegles.has(a.id) || (voit('stock') && !!a.produits?.some((l) => l.pid)),
        );

  const mesFactures = new Set(voit('ventes') ? d.factures.map((f) => f.id) : []);
  const mesAchats = new Set(voit('achats') ? d.achats.map((a) => a.id) : []);
  const toutLaBanque = voit('banque') || compta;
  const banque = toutLaBanque
    ? d.banque
    : d.banque.filter(
        (b) =>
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
    paie: compta ? paieSansNom(d.paie) : [],
    // l'effectif se compte dans les comptes annuels : ni nom, ni salaire, ni numéro de sécurité sociale
    salaries: compta
      ? d.salaries.map(({ id, entree, sortie, contrat }) => ({ id, entree, sortie, contrat }))
      : [],
    documents: voit('documents') || voit('societe') ? d.documents : [],
    immos: compta || voit('societe') ? d.immos : [],
    odinv: compta ? d.odinv : [],
    ouv: compta || voit('societe') ? d.ouv : {},
    fiscal: compta || voit('societe') ? d.fiscal : {},
    soc: voit('societe') ? d.soc : {},
    modeles: voit('ventes') || voit('societe') ? d.modeles : {},
    cfg: sansChamps(d.cfg, champsCaches(droits)),
  };
}

/** Les champs de la fiche de la société que ce compte ne voit pas. */
const champsCaches = (droits: Droits): (keyof ConfigSociete)[] => [
  ...(permet(droits, 'banque', 'voir') || permet(droits, 'resultat', 'voir')
    ? []
    : (['soldeBanque', 'soldeDate', 'regles'] as const)),
  ...(permet(droits, 'societe', 'voir') ? [] : (['prevNc', 'prevCa', 'matricule'] as const)),
];

const sansChamps = (c: ConfigSociete, champs: readonly (keyof ConfigSociete)[]): ConfigSociete =>
  Object.fromEntries(Object.entries(c).filter(([k]) => !champs.includes(k as keyof ConfigSociete)));

/** Les identifiants des fichiers que ce compte peut ouvrir : ceux que montre un écran qui lui est ouvert. */
export function fichiersVisibles(d: Dossier, droits: Droits | null): Set<string> {
  const v = dossierVisible(d, droits);
  const voit = (...R: Rubrique[]): boolean => R.some((r) => permet(droits, r, 'voir'));
  // le journal cite les achats et leurs justificatifs, il n'ouvre pas leurs fichiers
  const justifs = voit('justificatifs', 'achats', 'banque');
  const F = [
    ...v.factures.map((f) => f.fichier?.id),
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

/** La rubrique à avoir « à faire » pour écrire dans chaque liste ; aucune : jamais pour un client. */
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
  paie: [],
  salaries: [],
};
const ECRIRE_REGLAGE: Readonly<Record<Reglage, readonly Rubrique[]>> = {
  societe: ['societe'],
  social: ['societe'],
  fiscal: ['societe', 'resultat'],
  ouverture: ['societe', 'resultat'],
  modeles: ['ventes', 'societe'],
  taux: [],
};

/** Les champs de la fiche de la société qu'une autre rubrique met à jour en passant : les compteurs, le solde… */
const CHAMPS_SOCIETE: Partial<Record<Rubrique, readonly (keyof ConfigSociete)[]>> = {
  ventes: ['next', 'nextDevis'],
  banque: ['soldeBanque', 'soldeDate', 'regles'],
  resultat: ['presentation', 'demande', 'dirigeant', 'creation'],
};
const champsPermis = (droits: Droits): (keyof ConfigSociete)[] =>
  (Object.keys(CHAMPS_SOCIETE) as Rubrique[])
    .filter((r) => permet(droits, r, 'faire'))
    .flatMap((r) => CHAMPS_SOCIETE[r] ?? []);

export const REFUS_DROITS = {
  paie: 'C’est ton comptable qui prépare la paie : tu peux voir et télécharger les bulletins.',
  voir: (r: Rubrique): string =>
    `Tu peux regarder « ${TEXTES_RUBRIQUES[r].nom} », pas modifier. Demande à ton comptable de te l’ouvrir.`,
  range: 'Ton comptable a déjà rangé ce document : demande-lui de le changer.',
  rien: (r: Rubrique): string =>
    `« ${TEXTES_RUBRIQUES[r].nom} » n’est pas ouvert pour toi. Demande à ton comptable.`,
} as const;

/** Pourquoi ces autorisations ne suffisent pas : la rubrique est fermée, ou ouverte seulement à la lecture. */
export const refusDroit = (droits: Droits, r: Rubrique, voulu: Niveau): string =>
  voulu === 'faire' && permet(droits, r, 'voir') ? REFUS_DROITS.voir(r) : REFUS_DROITS.rien(r);

/** Le refus d'une modification, ou `null` si ces autorisations la permettent. */
export function refusModification(droits: Droits | null, m: Modification): string | null {
  if (!droits) return null;
  const R = m.op === 'regler' ? ECRIRE_REGLAGE[m.reglage] : ECRIRE_LISTE[m.collection];
  if (R.some((r) => permet(droits, r, 'faire'))) {
    // l'écran simple dépose un document et retire celui envoyé par erreur : le reste est au comptable
    const lecture = m.op !== 'regler' && m.collection === 'pieces' && m.op !== 'supprimer';
    return lecture && !permet(droits, 'achats', 'faire')
      ? refusDroit(droits, 'achats', 'faire')
      : null;
  }
  if (m.op === 'regler' && m.reglage === 'societe' && champsPermis(droits).length) return null;
  const r = R[0];
  return r ? refusDroit(droits, r, 'faire') : REFUS_DROITS.paie;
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
