/**
 * Le modèle de facture d'une société : logo, couleur, police, disposition,
 * titres des colonnes et phrases à activer ou non. Ajouté par la v2.
 *
 * Un modèle ne change que la présentation : les montants viennent toujours des
 * mêmes calculs. Chaque facture retient la version du modèle prise à sa
 * création : changer de modèle ne change jamais une facture déjà faite. Une
 * facture sans version garde la présentation d'origine (celle de la v1).
 */
import { addDays } from './dates';
import { type Modification, type ResultatSaisie, modifier, regler } from './modifications';
import { num } from './nombres';
import type { Couleur } from './pdf/surface';
import type {
  ConfigSociete,
  Devis,
  Dossier,
  Facture,
  GenreClient,
  MentionFacture,
  ModeleEnregistre,
} from './types';

export const POLICES = { moderne: 'helvetica', classique: 'times', machine: 'courier' } as const;
export type PoliceModele = keyof typeof POLICES;
export type Cote = 'gauche' | 'droite';
export type EnteteModele = 'simple' | 'bandeau';
export type TableauModele = 'plein' | 'lignes' | 'zebre';
export type ColonneModele = 'desc' | 'qte' | 'pu' | 'tva' | 'total';
export type CleMention = 'conditions' | 'iban' | 'penalites' | 'escompte' | 'message';

/** Un modèle complet, prêt à dessiner : tout ce qui n'est pas enregistré a sa valeur de départ. */
export interface ModeleFacture extends Record<CleMention, Required<MentionFacture>> {
  cle: string;
  police: PoliceModele;
  couleur: string;
  entete: EnteteModele;
  titrePlace: Cote;
  clientPlace: Cote;
  tableau: TableauModele;
  logo: { id: string; name?: string } | null;
  logoPlace: Cote | 'centre';
  logoLargeur: number;
  logoFond: boolean;
  titres: Record<ColonneModele, string>;
  colonneTva: boolean;
}

export const LOGO_LARGEUR = { min: 15, max: 80, depart: 40 } as const;
export const TITRE_COLONNE_MAX = 24;
export const TEXTE_MENTION_MAX = 600;

/** La couleur de la présentation d'origine. */
const COULEUR_ORIGINE = '#b8f5d0';

export const TITRES_COLONNES: Readonly<Record<ColonneModele, string>> = {
  desc: 'Désignation',
  qte: 'Qté',
  pu: 'PU HT',
  tva: 'TVA',
  total: 'Total HT',
};

// ───────────── Les phrases de la facture ─────────────

export interface DescriptionMention {
  cle: CleMention;
  nom: string;
  /** Posée une fois, à la création du modèle. */
  question: string;
  aide: string;
  /** Texte proposé ; vide quand il n'y a rien à écrire (IBAN). */
  texte: string;
  /** Elle doit figurer sur les factures entre professionnels. */
  obligatoire: boolean;
  /** Elle n'a de sens que sur une facture, pas sur un devis. */
  factureSeule: boolean;
}

/**
 * Pénalités de retard, indemnité de 40 € et conditions d'escompte : article
 * L441-9 du Code de commerce pour leur présence sur la facture entre
 * professionnels, L441-10 pour les pénalités et l'indemnité.
 * https://www.legifrance.gouv.fr/codes/section_lc/LEGITEXT000005634379/LEGISCTA000038411051/
 *
 * Un particulier ne les doit pas de droit : la DGCCRF conseille de ne pas les
 * écrire sur ses factures (questions-réponses d'avril 2013).
 * https://www.economie.gouv.fr/files/directions_services/dgccrf/actualites/breves/2013/frais_recouvrement_Q_R.pdf
 *
 * Les deux textes sont ceux de la v1.
 */
export const MENTIONS: readonly DescriptionMention[] = [
  {
    cle: 'conditions',
    nom: 'Conditions de paiement',
    question: 'Veux-tu écrire tes conditions de paiement\u00a0?',
    aide: 'Le délai et le moyen de paiement. La date d’échéance de la facture reste toujours affichée.',
    texte: 'Paiement par virement, au plus tard à la date d’échéance.',
    obligatoire: false,
    factureSeule: false,
  },
  {
    cle: 'iban',
    nom: 'IBAN',
    question: 'Veux-tu afficher ton IBAN\u00a0?',
    aide: 'Celui de Société › Infos, pour que ton client te paie par virement.',
    texte: '',
    obligatoire: false,
    factureSeule: false,
  },
  {
    cle: 'penalites',
    nom: 'Pénalités de retard',
    question: 'Veux-tu afficher les pénalités de retard\u00a0?',
    aide: 'Le taux des pénalités et l’indemnité de 40 € si ton client paie en retard.',
    texte:
      "En cas de retard de paiement : pénalités au taux de 3 fois le taux d'intérêt légal et indemnité forfaitaire pour frais de recouvrement de 40 EUR (art. L441-10 du Code de commerce).",
    obligatoire: true,
    factureSeule: true,
  },
  {
    cle: 'escompte',
    nom: 'Escompte',
    question: 'Veux-tu afficher tes conditions d’escompte\u00a0?',
    aide: 'La remise accordée, ou non, à un client qui paie en avance.',
    texte: "Pas d'escompte pour paiement anticipé.",
    obligatoire: true,
    factureSeule: true,
  },
  {
    cle: 'message',
    nom: 'Message de fin',
    question: 'Veux-tu ajouter un message de fin\u00a0?',
    aide: 'Un mot pour ton client, en bas de la facture.',
    texte: 'Merci de votre confiance.',
    obligatoire: false,
    factureSeule: false,
  },
];

export const mentionDe = (cle: CleMention): DescriptionMention =>
  MENTIONS.find((m) => m.cle === cle) as DescriptionMention;

/** Au départ, ce que montrait déjà la présentation d'origine ; rien d'obligatoire pour un particulier. */
const mentionDepart = (m: DescriptionMention): Required<MentionFacture> => ({
  actif: m.obligatoire || m.cle === 'iban',
  particuliers: !m.obligatoire,
  texte: m.texte,
});

/** Ce qu'il faut signaler en rouge, ou rien. */
export const avertissementMention = (
  cle: CleMention,
  mention: MentionFacture,
  cfg: ConfigSociete,
): string => {
  const m = mentionDe(cle);
  if (m.obligatoire && (!mention.actif || !mention.texte?.trim()))
    return 'Obligatoire sur les factures aux professionnels (article L441-9 du Code de commerce).';
  if (cle === 'iban' && mention.actif && !cfg.iban)
    return 'Ton IBAN n’est pas rempli : ajoute-le dans Société › Infos.';
  return '';
};

// ───────────── Modèles de départ ─────────────

const COTES: readonly Cote[] = ['gauche', 'droite'];
const PLACES_LOGO = ['gauche', 'centre', 'droite'] as const;
const ENTETES: readonly EnteteModele[] = ['simple', 'bandeau'];
const TABLEAUX: readonly TableauModele[] = ['plein', 'lignes', 'zebre'];

const parmi = <T extends string>(liste: readonly T[], v: unknown, defaut: T): T =>
  liste.includes(v as T) ? (v as T) : defaut;

const COULEUR = /^#[0-9a-f]{6}$/i;

/** Un modèle enregistré, complété par les valeurs de départ. */
export function completerModele(m: ModeleEnregistre = {}): ModeleFacture {
  const mention = (cle: CleMention): Required<MentionFacture> => ({
    ...mentionDepart(mentionDe(cle)),
    ...m[cle],
  });
  return {
    cle: m.cle ?? '',
    police: parmi(Object.keys(POLICES) as PoliceModele[], m.police, 'moderne'),
    couleur: m.couleur && COULEUR.test(m.couleur) ? m.couleur.toLowerCase() : COULEUR_ORIGINE,
    entete: parmi(ENTETES, m.entete, 'simple'),
    titrePlace: parmi(COTES, m.titrePlace, 'droite'),
    clientPlace: parmi(COTES, m.clientPlace, 'droite'),
    tableau: parmi(TABLEAUX, m.tableau, 'plein'),
    logo: m.logo?.id ? m.logo : null,
    logoPlace: parmi(PLACES_LOGO, m.logoPlace, 'gauche'),
    logoLargeur: Math.min(
      LOGO_LARGEUR.max,
      Math.max(LOGO_LARGEUR.min, num(m.logoLargeur) || LOGO_LARGEUR.depart),
    ),
    logoFond: m.logoFond !== false,
    titres: { ...TITRES_COLONNES, ...m.titres },
    colonneTva: m.colonneTva === true,
    conditions: mention('conditions'),
    iban: mention('iban'),
    penalites: mention('penalites'),
    escompte: mention('escompte'),
    message: mention('message'),
  };
}

export interface ExempleModele {
  cle: string;
  nom: string;
  texte: string;
  style: ModeleEnregistre;
}

/** Les exemples proposés pour créer son modèle. Ils ne touchent ni au logo ni aux phrases. */
export const EXEMPLES_MODELE: readonly ExempleModele[] = [
  {
    cle: 'simple',
    nom: 'Simple',
    texte: 'Proche de la présentation actuelle',
    style: { police: 'moderne', couleur: COULEUR_ORIGINE, entete: 'simple', tableau: 'plein' },
  },
  {
    cle: 'bandeau',
    nom: 'Bandeau',
    texte: 'Un aplat de couleur en haut de la page',
    style: { police: 'moderne', couleur: '#1f4e79', entete: 'bandeau', tableau: 'zebre' },
  },
  {
    cle: 'epure',
    nom: 'Épuré',
    texte: 'Des lignes fines, sans aplat',
    style: { police: 'moderne', couleur: '#0b0b0b', entete: 'simple', tableau: 'lignes' },
  },
  {
    cle: 'classique',
    nom: 'Classique',
    texte: 'Une police à empattements, le logo au centre',
    style: {
      police: 'classique',
      couleur: '#7a1f2b',
      entete: 'simple',
      tableau: 'lignes',
      logoPlace: 'centre',
    },
  },
];

/** Applique un exemple sans perdre le logo, les titres et les phrases déjà réglés. */
export const suivreExemple = (m: ModeleFacture, e: ExempleModele): ModeleFacture =>
  completerModele({
    ...m,
    titrePlace: 'droite',
    clientPlace: 'droite',
    logoPlace: 'gauche',
    ...e.style,
  });

// ───────────── Couleurs ─────────────

export const rvb = (hex: string): Couleur => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

/** Luminance relative, de 0 (noir) à 1 (blanc) : formule du W3C (WCAG 2). */
function luminance([r, v, b]: Couleur): number {
  const [x, y, z] = [r, v, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

export function contraste(a: Couleur, b: Couleur): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const NOIR: Couleur = [0, 0, 0];
const BLANC: Couleur = [255, 255, 255];

/** Noir ou blanc : ce qui se lit le mieux sur cette couleur. */
export const encreSur = (c: Couleur): Couleur =>
  contraste(c, BLANC) >= contraste(c, NOIR) ? BLANC : NOIR;

/** La couleur du modèle pour écrire sur du blanc, ou le noir si elle est trop pâle. */
export const encreModele = (c: Couleur): Couleur => (contraste(c, BLANC) >= 4.5 ? c : NOIR);

// ───────────── Contrôle ─────────────

/** Pourquoi un modèle ne peut pas être enregistré, ou `null` s'il est correct. */
export function refusModele(m: ModeleEnregistre): string | null {
  const texte = (v: unknown, max: number): boolean =>
    v == null || (typeof v === 'string' && v.length <= max);
  const choix = (v: unknown, liste: readonly string[]): boolean =>
    v == null || liste.includes(v as string);
  if (m.couleur != null && !COULEUR.test(String(m.couleur))) return 'La couleur n’est pas valable.';
  if (
    !choix(m.police, Object.keys(POLICES)) ||
    !choix(m.entete, ENTETES) ||
    !choix(m.titrePlace, COTES) ||
    !choix(m.clientPlace, COTES) ||
    !choix(m.logoPlace, PLACES_LOGO) ||
    !choix(m.tableau, TABLEAUX)
  )
    return 'Un réglage du modèle n’existe pas.';
  const l = m.logoLargeur;
  if (l != null && !(num(l) >= LOGO_LARGEUR.min && num(l) <= LOGO_LARGEUR.max))
    return `Le logo doit faire entre ${LOGO_LARGEUR.min} et ${LOGO_LARGEUR.max} mm de large.`;
  if (m.logo != null && typeof m.logo.id !== 'string') return 'Le logo n’est pas valable.';
  for (const [cle, nom] of Object.entries(TITRES_COLONNES)) {
    const t = m.titres?.[cle as ColonneModele];
    if (t == null) continue;
    if (!texte(t, TITRE_COLONNE_MAX))
      return `Le titre « ${nom} » est trop long (${TITRE_COLONNE_MAX} lettres au plus).`;
    if (!t.trim()) return `Donne un titre à la colonne « ${nom} ».`;
  }
  for (const { cle, nom } of MENTIONS)
    if (!texte(m[cle]?.texte, TEXTE_MENTION_MAX))
      return `Le texte « ${nom} » est trop long (${TEXTE_MENTION_MAX} lettres au plus).`;
  return null;
}

// ───────────── La version de chaque document ─────────────

/** La société garde la présentation d'origine : on ne lui demande plus de choisir. */
export const CLASSIQUE = 'classique';

/** La version du modèle à mettre sur un nouveau document, s'il y en a un. */
export function modeleActif(d: Dossier): ModeleFacture | null {
  const { actif, versions } = d.modeles;
  const m = actif && actif !== CLASSIQUE ? versions?.find((v) => v.cle === actif) : undefined;
  return m ? completerModele(m) : null;
}

/** La société n'a encore ni modèle, ni choisi de garder la présentation d'origine. */
export const modeleAChoisir = (d: Dossier): boolean => !d.modeles.actif;

/** À ajouter à un nouveau document. */
export const versionNouvelle = (d: Dossier): { modele?: string } => {
  const m = modeleActif(d);
  return m ? { modele: m.cle } : {};
};

/** Le modèle d'un document, ou `null` pour la présentation d'origine. */
export function modeleDe(d: Dossier, f: Facture | Devis): ModeleFacture | null {
  const m = f.modele ? d.modeles.versions?.find((v) => v.cle === f.modele) : undefined;
  return m ? completerModele(m) : null;
}

/** Ce document pourrait prendre le modèle en cours : il en suit un autre, ou aucun. */
export const autreModele = (d: Dossier, f: Facture | Devis): boolean => {
  const m = modeleActif(d);
  return !!m && f.modele !== m.cle && !('fichier' in f && f.fichier);
};

/** Présente un document déjà fait avec le modèle en cours, à la demande. */
export const prendreModele = (
  d: Dossier,
  collection: 'factures' | 'devis',
  id: string,
): Modification => modifier(collection, id, versionNouvelle(d));

export const messagesModele = {
  enregistre: 'Modèle enregistré : tes prochaines factures et tes prochains devis le prendront',
  garde: 'Tu gardes la présentation actuelle',
} as const;

/**
 * Enregistre le modèle de la société. La version en cours est remplacée si
 * aucun document ne l'a encore prise ; sinon une nouvelle version est créée et
 * l'ancienne reste pour les documents qui la suivent.
 */
export function enregistrerModele(d: Dossier, m: ModeleEnregistre): ResultatSaisie {
  const refus = refusModele(m);
  if (refus) return { ok: false, message: refus };
  const { actif, versions = [] } = d.modeles;
  const pris = new Set([...d.factures, ...d.devis].map((f) => f.modele).filter(Boolean));
  const rang = (cle: string | undefined): number => num(/^m(\d+)$/.exec(cle ?? '')?.[1]);
  const libre = actif && actif !== CLASSIQUE && !pris.has(actif);
  const cle = libre
    ? actif
    : 'm' + (Math.max(0, ...versions.map((v) => rang(v.cle)), ...[...pris].map(rang)) + 1);
  const gardees = versions.filter((v) => v.cle !== cle && pris.has(v.cle));
  return {
    ok: true,
    modifications: [regler('modeles', { actif: cle, versions: [...gardees, { ...m, cle }] })],
    message: messagesModele.enregistre,
  };
}

/**
 * Le document montré pendant qu'on règle le modèle : la dernière facture (ou le
 * dernier devis) faite ici, sinon un exemple inventé.
 */
export function documentApercu(d: Dossier, isDev: boolean, aujourdhui: string): Facture | Devis {
  const faits: (Facture | Devis)[] = isDev ? d.devis : d.factures;
  const dernier = faits
    .filter((f) => !('fichier' in f && f.fichier) && f.lignes?.some((l) => num(l.pu)))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))[0];
  if (dernier) return dernier;
  const annee = aujourdhui.slice(0, 4);
  return {
    id: '',
    numero: `${isDev ? 'D' : 'F'}-${annee}-0001`,
    client: 'Client exemple',
    clientAdr: '12 rue de l’Exemple\n75000 Paris',
    date: aujourdhui,
    ...(isDev ? { validite: addDays(aujourdhui, 30) } : { echeance: addDays(aujourdhui, 30) }),
    taux: 20,
    lignes: [
      { desc: 'Première prestation', qte: 2, pu: 150 },
      { desc: 'Deuxième prestation', qte: 1, pu: 80 },
    ],
  };
}

/** Le modèle tel qu'on l'enregistre : son logo une fois envoyé, sans le nom de version. */
export function aEnregistrer(
  m: ModeleFacture,
  logo: { id: string; name?: string } | null,
): ModeleEnregistre {
  const r: ModeleEnregistre = { ...m };
  delete r.cle;
  delete r.logo;
  return logo ? { ...r, logo } : r;
}

/** La société garde la présentation d'origine pour ses prochains documents. */
export const garderClassique = (d: Dossier): ResultatSaisie => ({
  ok: true,
  modifications: [regler('modeles', { ...d.modeles, actif: CLASSIQUE })],
  message: messagesModele.garde,
});

/** Pourquoi le réglage `modeles` reçu ne peut pas être enregistré (contrôle de l'API). */
export function refusModeles(c: { actif?: unknown; versions?: unknown }): string | null {
  if (c.actif != null && (typeof c.actif !== 'string' || c.actif.length > 40))
    return 'La version du modèle n’est pas valable.';
  if (c.versions == null) return null;
  if (!Array.isArray(c.versions) || c.versions.length > 500) return 'Trop de versions du modèle.';
  for (const v of c.versions as unknown[]) {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'Modèle non valable.';
    const m = v as ModeleEnregistre;
    if (typeof m.cle !== 'string' || !/^m\d{1,9}$/.test(m.cle))
      return 'La version du modèle n’est pas valable.';
    const refus = refusModele(m);
    if (refus) return refus;
  }
  return null;
}

// ───────────── Professionnel ou particulier ─────────────

export const GENRES_CLIENT: readonly (readonly [GenreClient, string])[] = [
  ['pro', 'Professionnel'],
  ['particulier', 'Particulier'],
];

/**
 * Ce que le document dit de son client ; sans réponse, c'est un professionnel,
 * comme le supposait la présentation d'origine.
 */
export const estParticulier = (f: { clientGenre?: string }): boolean =>
  f.clientGenre === 'particulier';
