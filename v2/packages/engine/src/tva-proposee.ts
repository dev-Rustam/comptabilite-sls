/**
 * La TVA d'un paiement, d'après le nom de l'enseigne et le compte (v2).
 *
 * - Dans Banque bis, c'est une proposition : le comptable valide ou change chaque ligne. Quand le nom
 *   ne suffit pas à être sûr, elle le dit (`verifier`) et la phrase explique quoi regarder.
 * - Dans Banque, la TVA est lue sur la facture ; `recuperation` dit quelle part s'en déduit. Seulement
 *   les cas sûrs : transport de personnes, hébergement et carburant. Le reste se déduit en entier.
 *
 * Sources :
 * - transport de personnes, TVA non déductible : BOI-TVA-DED-30-30-30-20120912
 *   (https://bofip.impots.gouv.fr/bofip/1193-PGP.html/identifiant=BOI-TVA-DED-30-30-30-20120912) ;
 * - hébergement des dirigeants et des salariés, TVA non déductible : CGI ann. II, art. 206, IV-2-2°,
 *   BOI-TVA-DED-30-30-10-20130304 ;
 * - carburant, 80 % pour une voiture et 100 % pour un utilitaire : CGI, art. 298, 4, 1°,
 *   BOI-TVA-DED-30-30-40-20210224 ;
 * - location, entretien et réparation d'une voiture de tourisme, TVA non déductible :
 *   CGI ann. II, art. 206, IV-2-6° et 7°, BOI-TVA-DED-30-30-20-20250702, § 300 ;
 * - péages, TVA déductible dans les conditions habituelles : BOI-TVA-DED-40-40-20120912 ;
 * - restauration à 10 %, alcools à 20 %, produits qui se conservent à 5,5 % : CGI, art. 278-0 bis et
 *   279, BOI-TVA-LIQ-30-10-10-20240207 et BOI-TVA-LIQ-30-20-10-20 ;
 * - transport de personnes à 10 % : CGI, art. 279, b quater ; eau à 5,5 % : CGI, art. 278-0 bis ;
 * - banque et assurance, exonérées : CGI, art. 261 C ; loyer de locaux nus, exonéré sauf option du
 *   propriétaire : CGI, art. 261 D et 260, 2° ;
 * - services achetés à une entreprise étrangère, TVA autoliquidée : CGI, art. 283, 2.
 */
import { r2 } from './nombres';
import { compteDe, estCarburant } from './plan-comptable';

/** La TVA se récupère : en entier, à 80 %, pas du tout, ou elle est autoliquidée. */
export type RecupBis = 'oui' | '80' | 'non' | 'auto';
export const RECUPS: readonly (readonly [RecupBis, string])[] = [
  ['oui', 'Récupérée'],
  ['80', 'Récupérée à 80 %'],
  ['non', 'Non récupérée'],
  ['auto', 'Autoliquidée'],
];

/** Ce qu'on récupère d'une TVA payée. */
export const tvaRecuperee = (tva: number, recup: RecupBis): number =>
  recup === 'oui' ? tva : recup === '80' ? r2(tva * 0.8) : 0;

/** Les taux de TVA qu'on peut choisir. */
export const TAUX_BIS: readonly number[] = [20, 10, 5.5, 2.1, 0];

/** Ce qu'on propose pour une enseigne ou un compte. */
export interface TvaProposee {
  taux: number;
  recup: RecupBis;
  /** Vrai si le nom suffit ; sinon la ligne est « à vérifier ». */
  sur: boolean;
  /** Pourquoi, ou quoi regarder. */
  note: string;
  /** Le compte, quand le nom en dit plus que les règles de Banque. */
  compte?: string;
}

const SANS_TVA = (note: string, sur = true): TvaProposee => ({ taux: 0, recup: 'oui', sur, note });
const NORMALE = (note = 'taux normal'): TvaProposee => ({
  taux: 20,
  recup: 'oui',
  sur: true,
  note,
});
const TRANSPORT = 'transport de personnes : TVA non récupérable';
const HOTEL = 'hébergement du dirigeant ou des salariés : TVA non récupérable';

const REPAS_LIVRES = /uber[ *]*eats|deliveroo|just ?eat/i;
const AVION =
  /\bair ?france|transavia|easyjet|ryanair|vueling|emirates|etihad|lufthansa|a[ée]roport/i;
const TRAIN_TAXI =
  /\bsncf\b|trainline|eurostar|ouigo|\btgv\b|\bratp\b|navigo|\btaxis?\b|\bg7\b|\buber\b|\bubr\*|\bbolt\b|blablacar|flixbus/i;
const HEBERGEMENT =
  /h[oô]tel|booking|airbnb|\bibis\b|novotel|mercure|campanile|kyriad|premi[eè]re classe/i;
const PARKING = /parking|indigo|saemes|stationnement/i;
const PEAGE = /sanef|ulys|vinci autoroute|\baprr\b|\basf\b|cofiroute|p[ée]age|t[ée]l[ée]p[ée]age/i;

/** Règles sur le nom, les plus précises en premier. */
const PAR_NOM: readonly (readonly [RegExp, TvaProposee])[] = [
  [
    /\bretrait\b|\bdab\b|distributeur/i,
    {
      ...SANS_TVA(
        'retrait d’espèces : 580 pour alimenter la caisse, 455 si c’est pour l’associé',
        false,
      ),
      compte: '580',
    },
  ],
  [
    REPAS_LIVRES,
    {
      taux: 10,
      recup: 'oui',
      sur: false,
      note: 'repas à 10 %, alcool à 20 % : regarde le ticket',
      compte: '6256',
    },
  ],
  [AVION, { taux: 0, recup: 'non', sur: true, note: TRANSPORT, compte: '6251' }],
  [TRAIN_TAXI, { taux: 10, recup: 'non', sur: true, note: TRANSPORT, compte: '6251' }],
  [
    HEBERGEMENT,
    {
      taux: 10,
      recup: 'non',
      sur: true,
      note: HOTEL,
      compte: '6251',
    },
  ],
  [
    PARKING,
    {
      taux: 20,
      recup: 'non',
      sur: false,
      note: 'stationnement : regarde si la TVA est écrite sur le ticket',
      compte: '6251',
    },
  ],
  [PEAGE, { ...NORMALE('péage : TVA récupérable'), compte: '6251' }],
  [
    /\blld\b|\bloa\b|location longue|arval|ayvens|\bald auto/i,
    {
      taux: 20,
      recup: 'non',
      sur: false,
      note: 'location : TVA non récupérable pour une voiture, récupérable pour un utilitaire',
      compte: '6135',
    },
  ],
  [
    /carrefour|leclerc|auchan|\blidl\b|\baldi\b|intermarch|super ?u\b|hyper ?u\b|monoprix|franprix|casino|boulangerie|picard/i,
    {
      taux: 5.5,
      recup: 'oui',
      sur: false,
      note: 'courses : 5,5 %, 10 % ou 20 % selon les produits, regarde le ticket',
      compte: '6063',
    },
  ],
  [
    /\bmetro\b|promocash|transgourmet/i,
    {
      taux: 5.5,
      recup: 'oui',
      sur: false,
      note: 'grossiste : 5,5 % sur l’alimentation, 20 % sur l’alcool et le matériel',
      compte: '607',
    },
  ],
  [
    /amazon|aliexpress|cdiscount|joybuy|temu\b|ebay/i,
    {
      ...NORMALE('vendeur parfois hors de France : regarde la TVA sur la facture'),
      sur: false,
    },
  ],
  [
    /google|adwords|facebook|\bmeta\b|linkedin|adobe|illustrator|microsoft|apple\.com|canva|notion|dropbox|openai|anthropic|claude/i,
    {
      taux: 20,
      recup: 'auto',
      sur: false,
      note: 'souvent facturé de l’étranger sans TVA : elle s’autoliquide',
    },
  ],
  [/la ?poste\b/i, SANS_TVA('timbres sans TVA, colis à 20 % : regarde le ticket', false)],
  [
    /\bdhl\b|\bups\b|fedex/i,
    { ...NORMALE('envoi hors de l’Union européenne : souvent sans TVA'), sur: false },
  ],
  [
    /veolia|\bsuez\b|\bsaur\b|eau de|eaux de/i,
    { taux: 5.5, recup: 'oui', sur: false, note: 'eau à 5,5 %, assainissement à 10 %' },
  ],
  [/\bapport\b|compte courant|\bcca\b/i, { ...SANS_TVA('apport d’un associé'), compte: '455' }],
];

/** À défaut, règles sur le compte. */
const PAR_COMPTE: readonly (readonly [RegExp, TvaProposee])[] = [
  [/^164/, SANS_TVA('échéance de prêt : sépare le capital (164) et les intérêts (6616)', false)],
  [/^445/, SANS_TVA('TVA, impôt sur les sociétés ou CFE ? regarde l’avis', false)],
  [/^455/, SANS_TVA('compte de l’associé', false)],
  [/^471/, SANS_TVA('compte à choisir', false)],
  [/^647/, SANS_TVA('regarde s’il y a de la TVA sur la facture', false)],
  [/^(1|4|5|63|64|66|68|69)/, SANS_TVA('pas de TVA sur ce compte')],
  [/^616/, SANS_TVA('assurance : pas de TVA')],
  [/^627/, SANS_TVA('frais bancaires : le plus souvent sans TVA')],
  [
    /^6132/,
    SANS_TVA('loyer : sans TVA, sauf si le propriétaire l’a choisie (regarde la quittance)', false),
  ],
  [/^6061/, { ...NORMALE('le taux est écrit sur la facture'), sur: false }],
  [
    /^6256/,
    {
      taux: 10,
      recup: 'oui',
      sur: false,
      note: 'restaurant à 10 %, alcool à 20 % : sépare-les si besoin',
    },
  ],
  [/^6251/, { taux: 10, recup: 'non', sur: false, note: TRANSPORT }],
  [
    /^6155/,
    {
      taux: 20,
      recup: 'non',
      sur: false,
      note: 'entretien : TVA non récupérable pour une voiture, récupérable pour un utilitaire',
    },
  ],
  [/^6227/, { ...NORMALE('une partie des frais de greffe est sans TVA'), sur: false }],
  [/^(6063|6064|6226|6211|626|651|6231)/, NORMALE()],
  [/^70/, { ...NORMALE('vente au taux normal : change-le si besoin'), sur: false }],
  [/^(2[0-3]|60|61|62|65|67)/, { ...NORMALE('regarde le taux sur la facture'), sur: false }],
];

const CARBURANT: TvaProposee = {
  taux: 20,
  recup: '80',
  sur: false,
  note: 'carburant : 80 % pour une voiture, 100 % pour un utilitaire',
};
const CARBURANT_UTILITAIRE: TvaProposee = {
  ...NORMALE('carburant de tes utilitaires : toute la TVA'),
};
const STATION =
  /^total\b|totalenergies|\besso\b|\bshell\b|\bbp\b|\bavia\b|s\/s\b|station|carbur|dyneff|gazole|essence/i;

/** Ce que le nom dit à lui seul, ou rien. */
export const tvaParNom = (libelle: string): TvaProposee | undefined =>
  PAR_NOM.find(([re]) => re.test(libelle))?.[1];

/** La TVA à proposer pour ce nom, rangé dans ce compte. */
export function tvaEnseigne(libelle: string, compte: string, utilitaires = false): TvaProposee {
  const nom = tvaParNom(libelle);
  if (nom && (!nom.compte || nom.compte === compte)) return nom;
  // le même compte sert à l'électricité et au carburant : c'est le nom qui les sépare
  if (/^6061/.test(compte) && STATION.test(libelle))
    return utilitaires ? CARBURANT_UTILITAIRE : CARBURANT;
  return PAR_COMPTE.find(([re]) => re.test(compte))?.[1] ?? SANS_TVA('regarde la facture', false);
}

// ───────────── Banque ─────────────

/** La part d'une TVA qui se récupère, et pourquoi quand ce n'est pas tout. */
export interface Recuperation {
  recup: Exclude<RecupBis, 'auto'>;
  note: string;
}

const ENTIERE: Recuperation = { recup: 'oui', note: '' };

/**
 * Ce qu'on récupère de la TVA écrite sur la facture d'une dépense.
 *
 * @param nom le libellé bancaire et le fournisseur lu sur la facture
 * @param cle sa catégorie ou son compte dans Banque
 * @param utilitaires vrai si les véhicules de la société sont des utilitaires
 */
export function recuperation(nom: string, cle: string, utilitaires: boolean): Recuperation {
  const compte = compteDe(cle) ?? '';
  if (compte === '6061') {
    if (utilitaires || !estCarburant(nom, cle)) return ENTIERE;
    return { recup: '80', note: CARBURANT.note };
  }
  // un déménagement ou une réception ne sont pas des voyages
  if (!/^625[16]?$/.test(compte) || [PARKING, PEAGE, REPAS_LIVRES].some((re) => re.test(nom)))
    return ENTIERE;
  if (AVION.test(nom) || TRAIN_TAXI.test(nom)) return { recup: 'non', note: TRANSPORT };
  // un repas pris à l'hôtel se récupère, une nuit non
  if (compte !== '6256' && HEBERGEMENT.test(nom)) return { recup: 'non', note: HOTEL };
  return cle === 'deplac'
    ? { recup: 'non', note: 'voyage : la TVA d’un billet ou d’une nuit d’hôtel ne se récupère pas' }
    : ENTIERE;
}
