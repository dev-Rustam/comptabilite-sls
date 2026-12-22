/**
 * Recherche d'une entreprise par son SIREN ou son SIRET dans l'annuaire
 * officiel (recherche-entreprises.api.gouv.fr) : lecture de la réponse
 * (`03-interface` de la v1).
 */

/** Forme juridique d'après le code de l'Insee (nature juridique). */
export const FORMES: Readonly<Record<string, string>> = {
  '5710': 'SAS',
  '5720': 'SASU',
  '5499': 'SARL',
  '5498': 'EURL',
  '5599': 'SA',
  '5505': 'SA',
  '5485': 'SARL',
  '6540': 'SCI',
  '1000': 'Entrepreneur individuel',
  '5202': 'SNC',
};

/** Une entreprise trouvée dans l'annuaire. */
export interface Entreprise {
  nom: string;
  siren: string;
  siret: string;
  adresse: string;
  ville: string;
  /** N° de TVA intracommunautaire. */
  tva: string;
  forme: string;
  rcs: string;
  naf: string;
  idcc: string[];
  creation: string;
  /** Vrai si l'établissement ou l'entreprise a fermé. */
  ferme: boolean;
  dirigeant?: string;
}

interface EtablissementAnnuaire {
  siret?: string;
  adresse?: string;
  code_postal?: string;
  libelle_commune?: string;
  activite_principale?: string;
  liste_idcc?: string[];
  etat_administratif?: string;
}

interface EntrepriseAnnuaire {
  siren?: string;
  nom_raison_sociale?: string;
  nom_complet?: string;
  nature_juridique?: string;
  activite_principale?: string;
  date_creation?: string;
  etat_administratif?: string;
  tva?: unknown;
  siege?: EtablissementAnnuaire;
  matching_etablissements?: EtablissementAnnuaire[];
  complements?: { liste_idcc?: string[] };
}

/** Les chiffres d'un numéro tapé. Il doit en rester 9 (SIREN) ou 14 (SIRET). */
export const numeroEntreprise = (v: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(v || '').replace(/\D/g, '');

export const numeroValide = (q: string): boolean => q.length === 9 || q.length === 14;

/**
 * N° de TVA intracommunautaire français calculé à partir du SIREN :
 * « FR » + clé + SIREN, avec clé = (12 + 3 × (SIREN modulo 97)) modulo 97.
 * Règle reprise de la v1, utilisée seulement si l'annuaire ne donne pas le numéro.
 */
export const tvaIntra = (siren: string): string =>
  'FR' + String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0') + siren;

/**
 * Lit la réponse de l'annuaire pour le numéro cherché.
 *
 * @param q SIREN ou SIRET, en chiffres seulement
 */
export function parseEnt(j: unknown, q: string): Entreprise | null {
  const results = (j as { results?: EntrepriseAnnuaire[] } | null)?.results || [];
  const e = results.find((x) => x.siren === q.slice(0, 9));
  if (!e) return null;
  const et: EtablissementAnnuaire =
    (q.length === 14 && (e.matching_etablissements || []).find((x) => x.siret === q)) ||
    e.siege ||
    {};
  let adr = String(et.adresse || '');
  if (et.code_postal) adr = adr.split(' ' + et.code_postal)[0] as string;
  const declaree =
    e.tva && typeof e.tva === 'object'
      ? (e.tva as { tva_intracommunautaire?: unknown; numero?: unknown }).tva_intracommunautaire ||
        (e.tva as { numero?: unknown }).numero
      : null;
  const tv = declaree || tvaIntra(e.siren as string);
  return {
    nom: e.nom_raison_sociale || e.nom_complet || '',
    siren: e.siren as string,
    siret: et.siret || '',
    adresse: adr.trim(),
    ville: [et.code_postal, et.libelle_commune].filter(Boolean).join(' '),
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
    tva: String(tv),
    forme: FORMES[e.nature_juridique as string] || '',
    rcs: et.libelle_commune || '',
    naf: et.activite_principale || e.activite_principale || '',
    idcc: [...new Set([...(et.liste_idcc || []), ...((e.complements || {}).liste_idcc || [])])],
    creation: e.date_creation || '',
    ferme: et.etat_administratif === 'F' || e.etat_administratif === 'C',
  };
}

/** Messages de la recherche d'entreprise. */
export const messagesEntreprise = {
  numeroInvalide: 'Tape un SIREN (9 chiffres) ou un SIRET (14 chiffres).',
  recherche: "Recherche dans l'annuaire des entreprises…",
  trouve: (ferme: boolean): string =>
    "Rempli d'après le registre officiel des entreprises (Insee et registre du commerce)" +
    (ferme ? ' · attention : établissement fermé' : '') +
    ". Vérifie avant d'enregistrer. ",
  introuvable:
    'Aucune entreprise trouvée avec ce numéro (ou ses informations ne sont pas publiques).',
  impossible: (pourquoi: string, annuaire: string): string =>
    'Recherche impossible (' + pourquoi + ' ; ' + (annuaire || 'annuaire injoignable') + ').',
  infogreffe: (siren: string): string => 'Vérifier sur Infogreffe (SIREN ' + siren + ' copié)',
} as const;

/** Page de recherche d'Infogreffe, pour vérifier une entreprise. */
export const URL_INFOGREFFE =
  'https://www.infogreffe.fr/recherche-entreprise-dirigeant/recherche-avancee';

/** Adresse de l'annuaire officiel pour un numéro. */
export const urlAnnuaire = (q: string): string =>
  'https://recherche-entreprises.api.gouv.fr/search?per_page=1&q=' + q;
