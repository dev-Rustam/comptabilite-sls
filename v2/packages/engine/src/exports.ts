/**
 * Exports : chaque document de la comptabilité sous forme de tableau, à
 * télécharger en CSV ou en PDF (`doExport` de la v1, mêmes colonnes et mêmes
 * noms de fichiers).
 */
import { AMORT, LIB_A, LIB_B, LIB_P, bilanData, liasseB } from './bilan';
import { frDate, inQ, inYear, perLab, qn } from './dates';
import { balance, entries, fec, fecNom, payT } from './ecritures';
import { immoRows } from './immobilisations';
import { num, r2 } from './nombres';
import { TYPES, accLab, classementBanque } from './plan-comptable';
import { REG_H, regRows } from './social';
import { stockAt, stockValue } from './stock';
import { cmp, eur } from './texte';
import { buyT, invT } from './totaux';
import { NOM_TRAJET, estTrajet, sansJustificatif } from './trajets';
import { tvaRows } from './tva';
import type { Dossier, MarqueBis } from './types';

/** Une case d'un tableau exporté. Un nombre est écrit avec 2 décimales. */
export type Case = string | number | null | undefined;

/** Tableau au format CSV lu par Excel : point-virgule, virgule décimale, UTF-8 avec marque. */
export const csvOf = (rows: readonly (readonly Case[])[]): string =>
  '\ufeff' +
  rows
    .map((r) =>
      r
        .map((cellule) => {
          const c =
            typeof cellule === 'number'
              ? cellule.toFixed(2).replace('.', ',')
              : String(cellule ?? '');
          return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
        })
        .join(';'),
    )
    .join('\r\n');

/** Le journal de la période (`q` = 0 : toute l'année). */
export function journal(d: Dossier, y: number, q: number): Case[][] {
  return [
    [
      'Journal',
      'Date',
      'Pièce',
      'Compte',
      'Intitulé du compte',
      'Libellé',
      'Débit',
      'Crédit',
      'Justificatif',
    ] as Case[],
  ].concat(
    entries(d, (date) => inQ(date, y, q)).map((e) => [
      e.j,
      frDate(e.d),
      e.p,
      e.c,
      accLab(e.c),
      e.l,
      e.de,
      e.cr,
      e.ju,
    ]),
  );
}

/** Les lignes de la liasse 2033-A et 2033-B, à l'euro. */
export function liasseRows(d: Dossier, y: number): Case[][] {
  const B = bilanData(d, y);
  const L = liasseB(d, y);
  const rows: Case[][] = [['Formulaire', 'Ligne', 'Rubrique', 'Montant (€)']];
  if (B) {
    LIB_A.forEach(([k, l]) => {
      rows.push(['2033-A actif brut', k, l, Math.round(B.A[k] || 0)]);
      const amort = AMORT[k];
      if (amort && B.A[amort]) {
        rows.push(['2033-A actif amortissements', amort, l, Math.round(B.A[amort])]);
      }
    });
    LIB_P.forEach(([k, l]) => rows.push(['2033-A passif', k, l, Math.round(B.P[k] || 0)]));
  }
  LIB_B.forEach(([k, l]) => rows.push(['2033-B', k, l, Math.round(L.L[k] || 0)]));
  return rows;
}

/** Les tableaux qu'on peut exporter en CSV ou en PDF. */
export const EXPORTS = [
  'immos',
  'bilan',
  'liasse',
  'registre',
  'resultat',
  'tva',
  'journal',
  'balance',
  'gl',
  'paie',
  'stock',
  'ventes',
  'achats',
  'banque',
] as const;
export type TypeExport = (typeof EXPORTS)[number];

/** Tout ce qu'on peut télécharger : un tableau, les comptes annuels, la plaquette ou le FEC. */
export type DocumentExport = TypeExport | 'comptes' | 'plaquette' | 'fec';

/** La liste « Document » de l'écran des téléchargements, rangée par catégorie. */
export const DOCUMENTS_EXPORT: readonly (readonly [
  categorie: string,
  documents: readonly (readonly [cle: DocumentExport, libelle: string])[],
])[] = [
  [
    'Comptes annuels et banque (PDF)',
    [
      ['comptes', 'Comptes annuels (bilan détaillé, compte de résultat, annexe)'],
      ['plaquette', 'Plaquette de présentation pour la banque'],
    ],
  ],
  [
    'Comptabilité',
    [
      ['immos', 'Tableau des immobilisations et des amortissements'],
      ['liasse', 'Liasse fiscale (2033-A et 2033-B)'],
      ['bilan', 'Bilan au 31 décembre'],
      ['resultat', 'Compte de résultat'],
      ['balance', "Balance de l'année"],
      ['gl', "Grand livre de l'année"],
      ['journal', 'Journal de la période'],
      ['fec', "FEC de l'année (fichier pour l'administration)"],
    ],
  ],
  ['TVA', [['tva', "TVA de l'année, mois par mois"]]],
  [
    'Opérations de la période',
    [
      ['ventes', 'Ventes'],
      ['achats', 'Achats et imports'],
      ['banque', 'Banque'],
    ],
  ],
  ['Stock', [['stock', 'Stock au 31 décembre']]],
  [
    'Social',
    [
      ['paie', "Paie de l'année"],
      ['registre', 'Registre du personnel'],
    ],
  ],
];

export type FormatExport = 'pdf' | 'csv';
export const FORMATS_EXPORT: readonly (readonly [FormatExport, string])[] = [
  ['pdf', 'PDF'],
  ['csv', 'CSV (Excel)'],
];

/** Les documents qui suivent la période choisie (trimestre ou année). */
const AIDE_PERIODE: Partial<Record<DocumentExport, string>> = {
  journal: "Journal de la période choisie en haut de l'écran (trimestre ou année).",
  ventes: "Ventes de la période choisie en haut de l'écran (trimestre ou année).",
  achats: "Achats de la période choisie en haut de l'écran (trimestre ou année).",
  banque: "Mouvements de la période choisie en haut de l'écran (trimestre ou année).",
};

/**
 * Selon le document choisi : le format est-il imposé, lequel est affiché,
 * lequel sera vraiment produit, et la phrase d'aide.
 */
export function choixExport(
  doc: DocumentExport,
  format: FormatExport,
): { formatFige: boolean; formatAffiche: FormatExport; format: FormatExport; aide: string } {
  const fec = doc === 'fec';
  const pdfSeul = doc === 'comptes' || doc === 'plaquette';
  const formatAffiche = pdfSeul ? 'pdf' : format;
  return {
    formatFige: fec || pdfSeul,
    formatAffiche,
    format: fec ? 'csv' : formatAffiche,
    aide: pdfSeul
      ? doc === 'comptes'
        ? "Présentation comme celle d'un expert-comptable : page de garde, bilan actif et passif détaillés avec l'année précédente, compte de résultat, annexe et projet d'affectation du résultat. En PDF."
        : 'Dossier soigné pour ton banquier : chiffres clés, graphiques, rentabilité, ratios et structure financière. En PDF.'
      : fec
        ? "Le FEC est toujours un fichier texte (.txt), au format demandé par l'administration fiscale."
        : (AIDE_PERIODE[doc] ?? "Pour l'année choisie en haut de l'écran."),
  };
}

/** Un tableau exporté : nom du fichier CSV et lignes (la première porte les titres). */
export type Export = { ok: true; nom: string; lignes: Case[][] } | { ok: false; erreur: string };

/**
 * Prépare un export.
 *
 * @param y année affichée
 * @param q trimestre affiché (0 : toute l'année) ; ne sert qu'au journal, aux ventes, aux achats et à la banque
 */
export function exportTableau(d: Dossier, x: TypeExport, y: number, q: number): Export {
  const annee = (date: string | null | undefined): boolean => inYear(date, y);
  const periode = (date: string | null | undefined): boolean => inQ(date, y, q);
  const ok = (nom: string, lignes: Case[][]): Export => ({ ok: true, nom, lignes });
  switch (x) {
    case 'immos':
      return ok('immobilisations-amortissements-' + y + '.csv', immoRows(d, y));
    case 'bilan': {
      const B = bilanData(d, y);
      if (!B) return { ok: false, erreur: 'Pas de bilan pour cette année' };
      return ok(
        'bilan-' + y + '.csv',
        [['Côté', 'Ligne', 'Rubrique', 'Brut', 'Amortissements', 'Net'] as Case[]].concat(
          LIB_A.map(([k, l]) => {
            const amort = B.A[AMORT[k] as string] || 0;
            return ['Actif', k, l, B.A[k] || 0, amort, r2((B.A[k] || 0) - amort)];
          }),
          LIB_P.map(([k, l]) => ['Passif', k, l, '', '', B.P[k] || 0]),
        ),
      );
    }
    case 'liasse':
      return ok('liasse-2033-' + y + '.csv', liasseRows(d, y));
    case 'registre':
      return ok('registre-du-personnel.csv', [REG_H as Case[]].concat(regRows(d)));
    case 'resultat': {
      const L = liasseB(d, y);
      return ok(
        'compte-de-resultat-' + y + '.csv',
        [['Ligne', 'Rubrique', 'Montant'] as Case[]].concat(
          LIB_B.map(([k, l]) => [k, l, L.L[k] || 0]),
        ),
      );
    }
    case 'tva':
      return ok('tva-' + y + '.csv', tvaRows(d, y));
    case 'journal':
      return ok('journal-' + qn(y, q) + '.csv', journal(d, y, q));
    case 'balance':
      return ok(
        'balance-' + y + '.csv',
        [['Compte', 'Intitulé', 'Débit', 'Crédit', 'Solde'] as Case[]].concat(
          balance(entries(d, annee)).map((b) => [b.c, accLab(b.c), b.de, b.cr, b.solde]),
        ),
      );
    case 'gl': {
      const E = entries(d, annee);
      const rows: Case[][] = [
        [
          'Compte',
          'Intitulé',
          'Date',
          'Journal',
          'Pièce',
          'Libellé',
          'Débit',
          'Crédit',
          'Solde progressif',
        ],
      ];
      [...new Set(E.map((e) => e.c))].sort().forEach((c) => {
        let so = 0;
        E.filter((e) => e.c === c).forEach((e) => {
          so = r2(so + e.de - e.cr);
          rows.push([c, accLab(c), frDate(e.d), e.j, e.p, e.l, e.de, e.cr, so]);
        });
      });
      return ok('grand-livre-' + y + '.csv', rows);
    }
    case 'paie':
      return ok(
        'paie-' + y + '.csv',
        [
          [
            'Mois',
            'Salarié',
            'Brut',
            'Net payé',
            'Impôt (PAS)',
            'Cotisations salariales',
            'Cotisations patronales',
            'Coût total',
          ] as Case[],
        ].concat(
          d.paie
            .filter((p) => p.mois && +p.mois.slice(0, 4) === y)
            .sort((a, b) => cmp(a.mois as string, b.mois as string))
            .map((p) => {
              const t = payT(p);
              return [p.mois, p.salarie, t.brut, t.net, t.pas, t.cotSal, t.cotPat, t.cout];
            }),
        ),
      );
    case 'stock': {
      const M = stockAt(d, y + '-12-31');
      const compte = d.bis?.stocks[y + '-12-31'];
      if (compte !== undefined)
        return ok('stock-' + y + '-12-31.csv', [
          ['Référence', 'Produit', 'Quantité', 'Coût moyen unitaire', 'Valeur'],
          ['', 'Stock compté à la main', '', '', compte],
        ]);
      return ok(
        'stock-' + y + '-12-31.csv',
        [['Référence', 'Produit', 'Quantité', 'Coût moyen unitaire', 'Valeur'] as Case[]].concat(
          Object.values(M).map((m) => [m.p.ref || '', m.p.nom, m.stock, r2(m.cump), m.val]),
        ),
      );
    }
    case 'ventes':
      return ok(
        'ventes-' + qn(y, q) + '.csv',
        [
          ['N°', 'Date', 'Client', 'N° TVA client', 'HT', 'TVA', 'TTC', 'Payée le'] as Case[],
        ].concat(
          (d.bis?.ventes ?? d.factures)
            .filter((f) => periode(f.date))
            .map((f) => {
              const t = invT(f);
              return [
                f.numero,
                frDate(f.date),
                f.client,
                f.clientTva || '',
                t.ht,
                t.tva,
                t.ttc,
                frDate(f.datePaiement),
              ];
            }),
        ),
      );
    case 'achats':
      return ok(
        'achats-' + qn(y, q) + '.csv',
        [
          [
            'Date',
            'Type',
            'Fournisseur',
            'Description',
            'HT',
            'Droits douane',
            'TVA payée',
            'Base import',
            'TVA autoliquidée',
            'Justificatif',
          ] as Case[],
        ].concat(
          (d.bis?.achats ?? d.achats)
            .filter((a) => periode(a.date))
            .map((a) => {
              const t = buyT(a);
              return [
                frDate(a.date),
                TYPES[a.type as string],
                a.fournisseur,
                a.libelle || '',
                t.ht,
                t.droits,
                t.tva,
                t.base,
                t.auto,
                a.justif ? a.justif.name : estTrajet(a) ? NOM_TRAJET : 'MANQUANT',
              ];
            }),
        ),
      );
    case 'banque':
      return ok(
        'banque-' + qn(y, q) + '.csv',
        [['Date', 'Libellé', 'Montant', 'Relié à'] as Case[]].concat(
          d.banque
            .filter((b) => periode(b.date))
            .map((b) => [
              frDate(b.date),
              b.libelle,
              num(b.montant),
              b.lien ? classementBanque(d, b) : 'NON RAPPROCHÉ',
            ]),
        ),
      );
  }
}

/** Le fichier des écritures comptables (FEC) de l'année : nom et contenu. */
export const exportFec = (d: Dossier, y: number): { nom: string; contenu: string } => ({
  nom: fecNom(d, y),
  contenu: fec(d, y),
});

/** Nom du fichier PDF d'un export. */
export const nomPdf = (nomCsv: string): string => nomCsv.replace(/\.csv$/, '.pdf');

/** Écran Export : la période et ce qu'il faut vérifier avant d'envoyer au comptable. */
export interface AvantEnvoi {
  periode: string;
  /** Une ligne par contrôle ; `alerte` est la partie à montrer en rouge. */
  points: { texte: string; alerte?: string; suite?: string }[];
}

const periodeChoisie = (y: number, q: number): string =>
  'Période choisie : ' +
  perLab(y, q) +
  ". Change-la en haut de l'écran (un trimestre ou l'année complète).";

/** La même liste pour une situation : ce qui reste à valider dans Banque bis. */
function avantEnvoiBis(d: Dossier, bis: MarqueBis, y: number, q: number): AvantEnvoi {
  const L = d.banque.filter((b) => inQ(b.date, y, q)).flatMap((b) => bis.lignes[b.id] ?? []);
  const compter = (f: (l: (typeof L)[number]) => boolean): number => L.filter(f).length;
  const pl = (n: number): string => (n > 1 ? 's' : '');
  const reste = compter((l) => l.etat !== 'validee');
  const inconnues = compter((l) => l.etat === 'inconnu');
  const manquants = compter((l) => l.piece === 'MANQUANT');
  const paies = d.paie.filter((x) => x.mois && inQ(x.mois + '-01', y, q)).length;
  const fin = y + '-12-31';
  return {
    periode: periodeChoisie(y, q),
    points: [
      reste
        ? {
            texte: `${L.length} ligne${pl(L.length)} dans Banque bis · `,
            alerte: `${reste} à valider`,
            suite: ' (comptée' + pl(reste) + ' avec la proposition du logiciel)',
          }
        : { texte: `${L.length} ligne${pl(L.length)} dans Banque bis · toutes validées` },
      ...(inconnues
        ? [{ texte: '', alerte: `${inconnues} sans compte`, suite: " (en compte d'attente 471)" }]
        : []),
      manquants
        ? { texte: '', alerte: `${manquants} papier${pl(manquants)} manquant${pl(manquants)}` }
        : { texte: 'Aucun papier noté manquant' },
      { texte: `${paies} bulletin(s) de paie ${q ? 'ce trimestre' : 'cette année'}` },
      {
        texte: `Stock au 31 décembre ${y} : ${eur(stockValue(d, fin))}${
          bis.stocks[fin] === undefined ? '' : ' (compté à la main)'
        }`,
      },
    ],
  };
}

export function avantEnvoi(d: Dossier, y: number, q: number): AvantEnvoi {
  if (d.bis) return avantEnvoiBis(d, d.bis, y, q);
  const fi = d.factures.filter((f) => inQ(f.date, y, q)).length;
  const ba = d.achats.filter((a) => inQ(a.date, y, q));
  const bk = d.banque.filter((b) => inQ(b.date, y, q));
  const sj = ba.filter(sansJustificatif).length;
  const nr = bk.filter((b) => !b.lien).length;
  const pl = (n: number): string => (n > 1 ? 's' : '');
  return {
    periode: periodeChoisie(y, q),
    points: [
      { texte: `${fi} facture${pl(fi)} de vente` },
      sj
        ? { texte: `${ba.length} achat${pl(ba.length)} · `, alerte: `${sj} sans justificatif` }
        : { texte: `${ba.length} achat${pl(ba.length)} · justificatifs complets` },
      nr
        ? {
            texte: `${bk.length} ligne${pl(bk.length)} de banque · `,
            alerte: `${nr} non reliée${pl(nr)}`,
            suite: " (en compte d'attente 471)",
          }
        : { texte: `${bk.length} ligne${pl(bk.length)} de banque · toutes rapprochées` },
      {
        texte: `${d.paie.filter((x) => x.mois && inQ(x.mois + '-01', y, q)).length} bulletin(s) de paie ${q ? 'ce trimestre' : 'cette année'} · joins aussi les bulletins PDF du TESE`,
      },
      { texte: `Valeur du stock aujourd'hui : ${eur(stockValue(d, '9999-12-31'))}` },
    ],
  };
}
