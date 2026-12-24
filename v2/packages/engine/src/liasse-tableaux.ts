/**
 * Les sept tableaux de la liasse, ligne par ligne, dans l'ordre et avec les
 * mots du formulaire officiel (cerfa n° 15948*08, millésime 2026) : le même
 * plan sert à l'écran, au PDF et au fichier CSV.
 */
import { frDate } from './dates';
import type { Case as CelluleCsv } from './exports';
import { formeEtCapital, nomAssocie, sansAssocies } from './forme-societe';
import {
  type LiasseComplete,
  type SourceCase,
  NATURES_IMMO,
  NATURES_PROVISION,
  SEUIL_VALEUR_AJOUTEE,
  dureeExercice,
} from './liasse';
import { num, r2 } from './nombres';
import { eur } from './texte';
import type { Associe, Dossier, Filiale } from './types';

export const TABLEAUX_LIASSE = [
  ['A', 'Bilan'],
  ['B', 'Résultat'],
  ['C', 'Immobilisations'],
  ['D', 'Provisions et pertes'],
  ['E', 'Effectifs et valeur ajoutée'],
  ['F', 'Associés'],
  ['G', 'Filiales'],
] as const;
export type LettreTableau = (typeof TABLEAUX_LIASSE)[number][0];

export interface CelluleTableau {
  /** Numéro imprimé sur le formulaire (vide pour une case sans numéro). */
  no: string;
  /** Clé de la case, vide si elle ne se corrige pas d'ici. */
  cle: string;
  montant: number;
  /** Ce qui est écrit dans la case : vide quand il n'y a rien. */
  texte: string;
  source: SourceCase | '';
}

export interface LigneTableau {
  libelle: string;
  genre: 'ligne' | 'dont' | 'total';
  cellules: (CelluleTableau | null)[];
}

export interface BlocTableau {
  titre: string;
  colonnes: readonly string[];
  lignes: LigneTableau[];
}

/** Un associé ou une filiale : un cadre du formulaire. */
export interface FicheTableau {
  titre: string;
  champs: (readonly [libelle: string, valeur: string])[];
}

export interface TableauLiasse {
  lettre: LettreTableau;
  titre: string;
  /** Rien à y mettre : la case « Néant » du formulaire est à cocher. */
  neant: boolean;
  /** Pourquoi ce tableau n'est pas à remplir (vide s'il l'est). */
  dispense: string;
  blocs: BlocTableau[];
  fiches: FicheTableau[];
}

const FORMAT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** Un montant de la liasse : « 1 235 », et entre parenthèses s'il est négatif (notice, case 236). */
export const montantLiasse = (n: number): string => {
  const t = FORMAT.format(Math.abs(n)).replace(/[\u202f\u00a0]/g, ' ');
  return n < 0 ? `(${t})` : t;
};

export const LIBELLE_ORIGINE: Readonly<Record<SourceCase, string>> = {
  calcul: 'Calculé',
  reponse: 'Ta réponse',
  tape: 'Corrigé par toi',
  total: 'Total',
  reprise: 'Repris',
};

type Rang = readonly [libelle: string, cases: string | readonly string[], genre?: 'dont' | 'total'];

const ACTIF: readonly Rang[] = [
  ['Fonds commercial', ['010', '012']],
  ['Autres immobilisations incorporelles', ['014', '016']],
  ['Immobilisations corporelles', ['028', '030']],
  ['Immobilisations financières', ['040', '042']],
  ['Total I : actif immobilisé', ['044', '048'], 'total'],
  ['Matières premières, approvisionnements, en cours', ['050', '052']],
  ['Marchandises', ['060', '062']],
  ['Avances et acomptes versés sur commandes', ['064', '066']],
  ['Clients et comptes rattachés', ['068', '070']],
  ['Autres créances', ['072', '074']],
  ["Charges constatées d'avance", ['092', '094']],
  ['Valeurs mobilières de placement', ['080', '082']],
  ['Disponibilités', ['084', '086']],
  ['Total II : actif circulant', ['096', '098'], 'total'],
  ['Total général (I + II)', ['110', '112'], 'total'],
];
const PASSIF: readonly Rang[] = [
  ['Capital social ou individuel', '120'],
  ['Écarts de réévaluation', '124'],
  ['Réserve légale', '126'],
  ['Réserves réglementées', '130'],
  ['Autres réserves', '132'],
  ["dont achat d'œuvres originales d'artistes vivants", '131', 'dont'],
  ['Report à nouveau', '134'],
  ["Résultat de l'exercice", '136'],
  ["Subventions d'investissement", '137'],
  ['Provisions réglementées', '140'],
  ['Total I : capitaux propres', '142', 'total'],
  ['Provisions pour risques et charges (total II)', '154', 'total'],
  ['Emprunts et dettes assimilées', '156'],
  ['Avances et acomptes reçus sur commandes en cours', '164'],
  ['Fournisseurs et comptes rattachés', '166'],
  ['Dettes fiscales et sociales', '172'],
  ['dont TVA', '169', 'dont'],
  ["Comptes courants d'associés", '173'],
  ['Autres dettes', '175'],
  ["Produits constatés d'avance", '174'],
  ['Total III : dettes', '176', 'total'],
  ['Total général (I + II + III)', '180', 'total'],
];
const RENVOIS: readonly Rang[] = [
  ["Immobilisations financières à moins d'un an", '193'],
  ["Créances à plus d'un an", '197'],
  ["Comptes courants d'associés débiteurs", '199'],
  ["Dettes à plus d'un an", '195'],
  ["Coût des immobilisations acquises ou créées dans l'exercice", '182'],
  ["Prix de vente hors TVA des immobilisations cédées dans l'exercice", '184'],
];
const RESULTAT: readonly Rang[] = [
  ['Ventes de marchandises', '210'],
  ['dont export et livraisons intracommunautaires', '209', 'dont'],
  ['Production vendue : biens', '214'],
  ['dont export et livraisons intracommunautaires', '215', 'dont'],
  ['Production vendue : services', '218'],
  ['dont export et livraisons intracommunautaires', '217', 'dont'],
  ['Production stockée', '222'],
  ['Production immobilisée', '224'],
  ["Subventions d'exploitation reçues", '226'],
  ['Autres produits', '230'],
  ["Total des produits d'exploitation hors TVA (I)", '232', 'total'],
  ['Achats de marchandises (y compris droits de douane)', '234'],
  ['Variation de stock (marchandises)', '236'],
  ['Achats de matières premières et autres approvisionnements', '238'],
  ['Variation de stock (matières premières et approvisionnements)', '240'],
  ['Autres charges externes', '242'],
  ['dont crédit-bail mobilier', 'mobilier', 'dont'],
  ['dont crédit-bail immobilier', 'immobilier', 'dont'],
  ['Impôts, taxes et versements assimilés', '244'],
  ['dont CFE et CVAE', '243', 'dont'],
  ['Rémunérations du personnel', '250'],
  ['Cotisations sociales', '252'],
  ["dont cotisations personnelles de l'exploitant", '380', 'dont'],
  ['Dotations aux amortissements', '254'],
  ['dont amortissement du fonds de commerce (art. 39, 1-2°, al. 3)', '255', 'dont'],
  ['Dotations aux dépréciations', '256'],
  ['Autres charges', '262'],
  ["dont provisions fiscales pour implantations commerciales à l'étranger", '259', 'dont'],
  ['dont cotisations syndicales et professionnelles', '260', 'dont'],
  ["Total des charges d'exploitation (II)", '264', 'total'],
  ["Résultat d'exploitation (I − II)", '270', 'total'],
  ['Produits financiers (III)', '280'],
  ['Produits exceptionnels (IV)', '290'],
  ['Charges financières (V)', '294'],
  ['Charges exceptionnelles (VI)', '300'],
  ['dont amortissement des souscriptions dans des PME innovantes', '347', 'dont'],
  ['dont amortissement exceptionnel de 25 % des constructions nouvelles', '348', 'dont'],
  ['Impôt sur les bénéfices (VII)', '306'],
  ['Bénéfice ou perte', '310', 'total'],
];
/** Deux colonnes sur le formulaire : la première pour un bénéfice, la seconde pour un déficit. */
const FISCAL: readonly Rang[] = [
  ['Bénéfice comptable', '312'],
  ['Déficit comptable', '314'],
  ['À ajouter : rémunérations et avantages personnels non déductibles', '316'],
  ['À ajouter : amortissements excédentaires (art. 39-4) et non déductibles', '318'],
  ['À ajouter : provisions non déductibles', '322'],
  ['À ajouter : impôts et taxes non déductibles', '324'],
  ['À ajouter : divers', '330'],
  ["dont intérêts excédentaires des comptes courants d'associés", '247', 'dont'],
  ['dont écarts de valeurs liquidatives sur OPC', '248', 'dont'],
  ['À ajouter : fraction des loyers de crédit-bail immobilier', '251'],
  ['dont part de loyers dispensée de réintégration', '249', 'dont'],
  ['À ajouter : charges au régime de la taxation au tonnage', '998'],
  ['À ajouter : résultat au régime de la taxation au tonnage', '999'],
  ['À déduire : produits au régime de la taxation au tonnage', '997'],
  ['À déduire : zones et entreprises exonérées', '342'],
  ['dont entreprises nouvelles (44 sexies)', '986', 'dont'],
  ['dont ZFU-TE (44 octies A)', '987', 'dont'],
  ['dont JEI (44 sexies A)', '989', 'dont'],
  ['dont ZRD (44 terdecies)', '127', 'dont'],
  ['dont ZRR (44 quindecies)', '138', 'dont'],
  ["dont bassins d'emploi à redynamiser (44 duodecies)", '991', 'dont'],
  ['dont France Ruralités Revitalisation (44 quindecies A)', '181', 'dont'],
  ['dont ZFANG (44 quaterdecies)', '345', 'dont'],
  ['dont investissements et souscriptions outre-mer', '344', 'dont'],
  ['dont BUD (44 sexdecies)', '992', 'dont'],
  ['dont zone de développement prioritaire (44 septdecies)', '993', 'dont'],
  ['À déduire : divers', '350'],
  ['dont créance de report en arrière du déficit', '346', 'dont'],
  ['dont déduction exceptionnelle (39 decies)', '655', 'dont'],
  ['dont déduction exceptionnelle (39 decies A)', '643', 'dont'],
  ['dont déduction exceptionnelle (39 decies B)', '645', 'dont'],
  ['dont déduction exceptionnelle (39 decies C)', '647', 'dont'],
  ['dont déduction exceptionnelle (39 decies D)', '648', 'dont'],
  ['dont déduction exceptionnelle, simulateur de conduite (39 decies E)', '641', 'dont'],
  ['dont déduction exceptionnelle (39 decies F)', '990', 'dont'],
  ['dont déduction exceptionnelle (39 decies G)', '649', 'dont'],
  ['Résultat fiscal avant les pertes des années passées : bénéfice', '352', 'total'],
  ['Résultat fiscal avant les pertes des années passées : déficit', '354', 'total'],
  ["Déficit de l'exercice reporté en arrière", '356'],
  ['Déficits antérieurs imputés sur le résultat', '360'],
  ['Résultat fiscal après les pertes des années passées : bénéfice', '370', 'total'],
  ['Résultat fiscal après les pertes des années passées : déficit', '372', 'total'],
];
const COLONNES_C = ["Début de l'exercice", 'Augmentations', 'Diminutions', "Fin de l'exercice"];
const DEROGATOIRES: readonly Rang[] = [
  ['Fonds commercial', ['681', '683']],
  ['Autres immobilisations incorporelles', ['700', '705']],
  ['Terrains', ['710', '715']],
  ['Constructions', ['720', '725']],
  ['Installations techniques, matériel et outillage', ['730', '735']],
  ['Installations générales, agencements et aménagements divers', ['740', '745']],
  ['Matériel de transport', ['750', '755']],
  ['Autres immobilisations corporelles', ['760', '765']],
  ['Total', ['770', '775'], 'total'],
];
const DEFICITS: readonly Rang[] = [
  ["Déficits restant à reporter au titre de l'exercice précédent", '982'],
  ['Déficits transférés de plein droit (art. 209-II-2 du CGI)', '982bis'],
  ["Nombre d'opérations sur l'exercice", '982ter'],
  ['Déficits imputés', '983'],
  ['Déficits reportables', '984'],
  ["Déficits de l'exercice", '860'],
  ['Total des déficits restant à reporter', '870', 'total'],
];
const DIVERS_D: readonly Rang[] = [
  ['Primes et cotisations complémentaires facultatives', '381'],
  ['dont montant déductible (I de l’art. 154 bis du CGI)', '325', 'dont'],
  ["dont cotisations aux nouveaux plans d'épargne retraite", '327', 'dont'],
  ['Montant de la TVA collectée', '374'],
  ['Montant de la TVA déductible sur biens et services (sauf immobilisations)', '378'],
  ["Montant des prélèvements personnels de l'exploitant", '399'],
  ["Aides reçues ayant donné droit à la réduction d'impôt du donateur", '398'],
  ["Investissement reçu amorti par l'entreprise investisseuse (217 octies)", '397'],
];
const INDEPENDANTS: readonly Rang[] = [
  ['Sommes à réintégrer pour le revenu brut social', '690'],
  ['Sommes à déduire pour le revenu brut social', '691'],
  ['Revenu brut social négatif', '692'],
  ['Revenu brut social positif', '693'],
];
const EFFECTIFS: readonly Rang[] = [
  ['Effectif moyen du personnel', '376'],
  ['dont apprentis', '657', 'dont'],
  ['dont handicapés', '651', 'dont'],
  ["Effectif affecté à l'activité artisanale", '861'],
];
const VALEUR_AJOUTEE: readonly Rang[] = [
  ['Ventes de produits fabriqués, prestations de services et marchandises', '108'],
  ['Redevances pour concessions, brevets, licences', '118'],
  ["Gains sur cessions d'immobilisations d'une activité courante", '119'],
  ["Total 1 : chiffre d'affaires de référence", '106', 'total'],
  ['Autres produits de gestion courante', '115'],
  ['Production immobilisée, à hauteur des charges déductibles', '143'],
  ["Subventions d'exploitation reçues", '113'],
  ['Variation positive des stocks', '111'],
  ['Rentrées sur créances amorties', '153'],
  ['Total 2 : autres produits', '144', 'total'],
  ['Achats', '121'],
  ['Variation négative des stocks', '145'],
  ["Services extérieurs, à l'exception des loyers et des redevances", '125'],
  ['Loyers et redevances, sauf locations de plus de 6 mois', '310'],
  ['Taxes déductibles de la valeur ajoutée', '133'],
  ['Autres charges de gestion courante', '148'],
  ['Charges afférentes à la production immobilisée', '128'],
  ['Amortissements des biens donnés en location plus de 6 mois', '135'],
  ["Pertes sur cessions d'immobilisations", '150'],
  ['Total 3 : charges', '152', 'total'],
  ['Valeur ajoutée produite (total 1 + total 2 − total 3)', '137', 'total'],
  ['Valeur ajoutée assujettie à la CVAE', '117'],
  ["Chiffre d'affaires de référence sur douze mois", '022'],
  ['Effectifs au sens de la CVAE', '023'],
  ["Chiffre d'affaires du groupe économique", '026'],
];

const TITRES: Readonly<Record<LettreTableau, string>> = {
  A: 'Bilan simplifié',
  B: 'Compte de résultat simplifié et résultat fiscal',
  C: 'Immobilisations, amortissements, plus-values',
  D: 'Provisions, déficits reportables, divers',
  E: 'Effectifs et valeur ajoutée',
  F: 'Composition du capital social',
  G: 'Filiales et participations',
};

/** Les noms à écrire en haut de chaque tableau. */
export function enteteLiasse(
  d: Dossier,
  y: number,
): {
  nom: string;
  adresse: string;
  siret: string;
  cloture: string;
  duree: number;
  precedente: number;
} {
  const c = d.cfg;
  return {
    nom: [c.nom, formeEtCapital(c.forme ?? '').forme].filter(Boolean).join(', '),
    adresse: [c.adr, c.ville].filter(Boolean).join(', '),
    siret: String(c.siret ?? '').replace(/\D/g, ''),
    cloture: `31/12/${y}`,
    duree: dureeExercice(d, y),
    precedente: dureeExercice(d, y - 1),
  };
}

const adresseDe = (x: Associe | Filiale): string =>
  [
    [x.numero, x.voie].filter(Boolean).join(' '),
    [x.cp, x.commune].filter(Boolean).join(' '),
    x.pays,
  ]
    .filter(Boolean)
    .join(', ');
const champs = (
  L: readonly (readonly [string, string | undefined])[],
): (readonly [string, string])[] => L.map(([l, x]) => [l, x ?? ''] as const);

/** Part du capital, en % : « 33,33 % ». */
const pourcent = (n: number): string => FORMAT.format(r2(n)) + ' %';

/** Les sept tableaux remplis, prêts à être montrés ou imprimés. */
export function tableauxLiasse(d: Dossier, L: LiasseComplete): TableauLiasse[] {
  const cellule = (lettre: string, c: string): CelluleTableau => {
    const x = L.cases.get(lettre + c);
    const montant = x?.montant ?? 0;
    const visible = montant !== 0 || x?.source === 'tape';
    return {
      no: /^\d/.test(c) ? c.replace(/(bis|ter)$/, ' $1') : '',
      cle: lettre + c,
      montant,
      texte: visible ? montantLiasse(montant) : '',
      source: x && visible ? x.source : '',
    };
  };
  const libre = (montant: number, no = ''): CelluleTableau => ({
    no,
    cle: '',
    montant,
    texte: montant ? montantLiasse(montant) : '',
    source: montant ? 'total' : '',
  });
  const lignes = (lettre: string, R: readonly Rang[], net = false): LigneTableau[] =>
    R.map(([libelle, cases, genre]) => {
      const C = (typeof cases === 'string' ? [cases] : cases).map((c) => cellule(lettre, c));
      if (net) C.push(libre((C[0]?.montant ?? 0) - (C[1]?.montant ?? 0)));
      return { libelle, genre: genre ?? 'ligne', cellules: C };
    });
  const bloc = (
    lettre: string,
    titre: string,
    R: readonly Rang[],
    colonnes: readonly string[] = ['Montant'],
    net = false,
  ): BlocTableau => ({ titre, colonnes, lignes: lignes(lettre, R, net) });
  const num4 = (cols: readonly string[]): string[] => cols.map((c) => c.slice(1));
  const vide = (B: readonly BlocTableau[]): boolean =>
    B.every((b) => b.lignes.every((l) => l.cellules.every((c) => !c?.montant)));

  const individuelle = sansAssocies(formeEtCapital(d.cfg.forme ?? '').forme);
  const associes = d.fiscal.associes ?? [];
  const parts = num(d.fiscal.parts) || associes.reduce((s, a) => s + num(a.parts), 0);
  const morales = associes.filter((a) => a.genre === 'societe');
  const physiques = associes.filter((a) => a.genre !== 'societe');
  const nbParts = (A: readonly Associe[]): number => A.reduce((s, a) => s + num(a.parts), 0);
  const filiales = d.fiscal.filiales ?? [];
  const ventes = ((L.cases.get('E106')?.montant ?? 0) * 12) / (dureeExercice(d, L.annee) || 12);

  const C: BlocTableau[] = [
    bloc(
      'C',
      'I. Immobilisations',
      [
        ...NATURES_IMMO.map((n): Rang => [n.libelle, num4(n.brut)]),
        ['Total', ['490', '492', '494', '496'], 'total'],
      ],
      COLONNES_C,
    ),
    bloc(
      'C',
      'II. Amortissements',
      [
        ...NATURES_IMMO.flatMap((n): Rang[] => (n.usure ? [[n.libelle, num4(n.usure)]] : [])),
        ['Total', ['570', '572', '574', '576'], 'total'],
      ],
      ["Début de l'exercice", 'Dotations', 'Reprises et sorties', "Fin de l'exercice"],
    ),
    {
      titre: 'III. Plus-values et moins-values',
      colonnes: [
        "Valeur d'actif",
        'Amortissements',
        'Valeur résiduelle',
        'Prix de cession',
        'Court terme',
        L.impotSocietes ? 'Long terme 15 %' : 'Long terme 12,8 %',
      ],
      lignes: [
        ...L.cessions.map((c): LigneTableau => ({
          libelle: c.libelle,
          genre: 'ligne',
          cellules: [
            c.valeur,
            c.amortissements,
            c.residuelle,
            c.prix,
            c.courtTerme,
            c.longTerme,
          ].map((m) => libre(m)),
        })),
        ...lignes('C', [['Total', ['578', '580', '582', '584', '586', '587'], 'total']]),
        {
          libelle: 'Régularisations',
          genre: 'ligne',
          cellules: [null, null, null, null, cellule('C', '590'), cellule('C', '594')],
        },
        {
          libelle: 'Total après régularisations',
          genre: 'total',
          cellules: [null, null, null, null, cellule('C', '596'), cellule('C', '597')],
        },
      ],
    },
  ];
  const D: BlocTableau[] = [
    bloc(
      'D',
      'I. A. Provisions',
      [
        ...NATURES_PROVISION.flatMap((n): Rang[] => [
          [n.libelle, num4(n.cases)],
          ...(n.cases[0] === 'D600'
            ? [['dont majorations exceptionnelles', ['601', '603', '605', '607'], 'dont'] as const]
            : []),
        ]),
        ['Total', ['680', '682', '684', '686'], 'total'],
      ],
      ["Début de l'exercice", 'Dotations', 'Reprises', "Fin de l'exercice"],
    ),
    bloc('D', 'I. B. Amortissements dérogatoires', DEROGATOIRES, ['Dotations', 'Reprises']),
    bloc('D', 'I. C. Provisions et charges à payer non déductibles', [
      ['Total à reporter case 322 du 2033-B', '780', 'total'],
    ]),
    bloc('D', 'II. Déficits reportables', DEFICITS),
    bloc('D', 'III. Divers', DIVERS_D),
    bloc('D', 'IV. Travailleurs indépendants', INDEPENDANTS),
  ];
  const dispenseE =
    ventes > SEUIL_VALEUR_AJOUTEE
      ? ''
      : `À remplir seulement si les ventes dépassent ${eur(SEUIL_VALEUR_AJOUTEE)} hors taxes sur douze mois.`;
  const dispenseEI = individuelle
    ? "Une entreprise individuelle n'a pas à remplir ce tableau."
    : '';

  const T = (
    lettre: LettreTableau,
    blocs: BlocTableau[],
    reste: Partial<TableauLiasse> = {},
  ): TableauLiasse => ({
    lettre,
    titre: TITRES[lettre],
    neant: vide(blocs),
    dispense: '',
    blocs,
    fiches: [],
    ...reste,
  });
  return [
    T('A', [
      bloc('A', 'Actif', ACTIF, ['Brut', 'Amort. et provisions', 'Net'], true),
      bloc('A', 'Passif', PASSIF),
      bloc('A', 'Renvois', RENVOIS),
    ]),
    T('B', [bloc('B', 'A. Résultat comptable', RESULTAT), bloc('B', 'B. Résultat fiscal', FISCAL)]),
    T('C', C),
    T('D', D),
    T(
      'E',
      [bloc('E', 'Effectifs', EFFECTIFS, ['Nombre']), bloc('E', 'Valeur ajoutée', VALEUR_AJOUTEE)],
      { dispense: dispenseE },
    ),
    T(
      'F',
      [
        {
          titre: 'Associés ou actionnaires',
          colonnes: ['Nombre', 'Parts ou actions'],
          lignes: [
            {
              libelle: 'Personnes morales',
              genre: 'ligne',
              cellules: [libre(morales.length, '901'), libre(nbParts(morales), '902')],
            },
            {
              libelle: 'Personnes physiques',
              genre: 'ligne',
              cellules: [libre(physiques.length, '903'), libre(nbParts(physiques), '904')],
            },
            {
              libelle: 'Total',
              genre: 'total',
              cellules: [libre(associes.length, '905'), libre(nbParts(associes), '906')],
            },
          ],
        },
      ],
      {
        dispense: dispenseEI,
        // « détenant au moins 10 % du capital » : article 38 de l'annexe III au CGI
        fiches: [...morales, ...physiques]
          .map((a) => ({ a, part: parts ? (num(a.parts) / parts) * 100 : 100 }))
          .filter((x) => x.part >= 10)
          .map(({ a, part }) => ({
            titre: nomAssocie(a),
            champs:
              a.genre === 'societe'
                ? champs([
                    ['Forme juridique', a.forme],
                    ['Dénomination', a.nom],
                    ['SIREN', a.siren],
                    ['% de détention', pourcent(part)],
                    ['Nb de parts ou actions', montantLiasse(num(a.parts))],
                    ['Adresse', adresseDe(a)],
                  ])
                : champs([
                    ['Titre', a.titre === 'MME' ? 'MME' : a.titre],
                    ['Nom de famille', a.nom],
                    ['Prénom(s)', a.prenom],
                    ["Nom d'usage", a.nomUsage],
                    ['% de détention', pourcent(part)],
                    ['Nb de parts ou actions', montantLiasse(num(a.parts))],
                    ['Naissance : date', a.naissance ? frDate(a.naissance) : ''],
                    ['Naissance : département', a.naissanceDep],
                    ['Naissance : commune', a.naissanceCommune],
                    ['Naissance : pays', a.naissancePays],
                    ['Adresse', adresseDe(a)],
                  ]),
          })),
      },
    ),
    T(
      'G',
      [
        {
          titre: 'Filiales détenues à 10 % ou plus',
          colonnes: ['Nombre'],
          lignes: [
            {
              libelle: 'Nombre total de filiales détenues',
              genre: 'total',
              cellules: [libre(filiales.length, '905')],
            },
          ],
        },
      ],
      {
        dispense: dispenseEI,
        fiches: filiales.map((f) => ({
          titre: f.nom ?? '',
          champs: champs([
            ['Forme juridique', f.forme],
            ['Dénomination', f.nom],
            ['SIREN', f.siren],
            ['% de détention', pourcent(num(f.pourcentage))],
            ['Adresse', adresseDe(f)],
          ]),
        })),
      },
    ),
  ];
}

/** La liasse en tableau à ouvrir dans Excel : une ligne par case remplie. */
export function lignesLiasse(d: Dossier, L: LiasseComplete): CelluleCsv[][] {
  const R: CelluleCsv[][] = [['Tableau', 'Case', 'Rubrique', 'Colonne', 'Montant', 'Origine']];
  for (const T of tableauxLiasse(d, L)) {
    const nom = '2033-' + T.lettre;
    if (T.dispense) {
      R.push([nom, '', T.dispense, '', '', '']);
      continue;
    }
    if (T.neant) R.push([nom, '', 'Néant', '', '', '']);
    for (const b of T.blocs) {
      for (const l of b.lignes) {
        l.cellules.forEach((c, i) => {
          if (!c || (!c.texte && l.genre !== 'total')) return;
          R.push([
            nom,
            c.no,
            l.libelle,
            b.colonnes.length > 1 ? b.colonnes[i] : '',
            c.montant,
            c.source ? LIBELLE_ORIGINE[c.source] : '',
          ]);
        });
      }
    }
    for (const f of T.fiches) for (const [k, v] of f.champs) R.push([nom, '', k, f.titre, v, '']);
  }
  return R;
}
