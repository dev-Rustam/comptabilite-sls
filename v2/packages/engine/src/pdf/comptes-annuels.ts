/**
 * Comptes annuels en PDF, au format expert-comptable : page de garde, bilan,
 * compte de résultat, annexe et projet d'affectation du résultat
 * (`comptesPdf` de la v1, même mise en page).
 */
import { ouvYear } from '../bilan';
import {
  annualData,
  annualTotals,
  coInfo,
  n0,
  pctS,
  pdfT,
  type ActifAnnuel,
  type Annuel,
  type CompteResultat,
  type PassifAnnuel,
  type TotauxAnnuels,
} from '../comptes-annuels';
import { frDate } from '../dates';
import { num, r2 } from '../nombres';
import { eur } from '../texte';
import type { Dossier } from '../types';
import type { FabriquePdf, OptionsTexte, ResultatPdf } from './surface';

type Valeur = number | string | null | undefined;

interface Ligne {
  /** Libellé. */
  l: string;
  /** Valeurs des colonnes. */
  v?: Valeur[];
  /** t : total, h : titre de partie. */
  k?: 't' | 'h';
  /** Retrait. */
  i?: number;
}

interface Entete {
  title: string;
  groups: { from: number; to: number; lines: string[] }[];
  sub: string[];
}

const FORMES: Readonly<Record<string, string>> = {
  sas: 'Société par actions simplifiée ',
  sasu: 'Société par actions simplifiée unipersonnelle ',
  sarl: 'Société à responsabilité limitée ',
  eurl: 'Entreprise unipersonnelle à responsabilité limitée ',
  sa: 'Société anonyme ',
};

/**
 * Dessine les comptes annuels de l'exercice `y`.
 *
 * @param aujourdhui date d'édition (AAAA-MM-JJ)
 */
export function comptesPdf(
  nouveau: FabriquePdf,
  d: Dossier,
  y: number,
  aujourdhui: string,
): ResultatPdf {
  const N = annualData(d, y, y);
  if (!N || N.ouverture || !N.CR) {
    return {
      ok: false,
      erreur: 'Pas de comptes pour ' + y + ' : le premier exercice suivi est ' + ouvYear(d, y),
    };
  }
  const M = annualData(d, y - 1, y);
  const TN = annualTotals(N) as TotauxAnnuels;
  const TM = annualTotals(M);
  const co = coInfo(d);
  const ed = frDate(aujourdhui);
  const P = nouveau({ unit: 'mm', format: 'a4' });
  let page = 0;
  let yy = 0;
  const X = 15;
  const W = 180;
  const txt = (s: Valeur, x: number, yPos: number, o?: OptionsTexte): unknown =>
    P.text(pdfT(s), x, yPos, o);
  const head = (title: string): void => {
    if (page) P.addPage();
    page++;
    P.setDrawColor(120);
    P.setLineWidth(0.2);
    P.setLineDashPattern([0.8, 0.8], 0);
    P.rect(X, 10, W, 8);
    P.setLineDashPattern([], 0);
    P.setFont('helvetica', 'normal');
    P.setFontSize(9);
    P.setTextColor(0);
    txt(co.nom, X + 3, 15.3);
    txt(co.adr, X + W / 2, 15.3, { align: 'center' });
    txt(ed, X + W - 3, 15.3, { align: 'right' });
    P.setFont('helvetica', 'bold');
    P.setFontSize(14);
    txt(title, 105, 27, { align: 'center' });
    P.setFont('helvetica', 'normal');
    P.setFontSize(7.5);
    txt('Présenté en Euros', X + W, 31, { align: 'right' });
    P.setFontSize(8);
    txt('Page ' + page, X + W, 289, { align: 'right' });
    txt(co.nom + ' · comptes établis à partir de la comptabilité tenue dans le logiciel', X, 289);
    yy = 33;
  };
  // tableau générique : `cols` donne les largeurs (la première est celle du libellé)
  const table = (cols: number[], hdr: Entete, rows: Ligne[]): void => {
    const x0 = X;
    const hH = 12;
    const xs = [x0];
    cols.forEach((w) => xs.push((xs[xs.length - 1] as number) + w));
    const xAt = (i: number): number => xs[i] as number;
    const col0 = cols[0] as number;
    P.setLineWidth(0.3);
    P.setDrawColor(0);
    P.rect(x0, yy, W, hH);
    P.setFont('helvetica', 'bold');
    P.setFontSize(10);
    txt(hdr.title, x0 + col0 / 2, yy + 7, { align: 'center' });
    P.setFontSize(6.5);
    hdr.groups.forEach((g) => {
      const gx = xAt(g.from);
      const gw = xAt(g.to + 1) - xAt(g.from);
      P.line(gx, yy, gx, yy + hH);
      g.lines.forEach((l, i) => {
        P.setFont('helvetica', i === 1 ? 'bold' : 'normal');
        txt(l, gx + gw / 2, yy + 3.2 + i * 2.9, { align: 'center' });
      });
    });
    yy += hH + 2;
    P.setFont('helvetica', 'normal');
    P.setFontSize(6.5);
    const sy = yy;
    P.rect(xAt(1), sy, W - col0, 4);
    hdr.sub.forEach((t, i) => {
      txt(t, xAt(i + 1) + (cols[i + 1] as number) / 2, sy + 2.9, { align: 'center' });
      if (i) P.line(xAt(i + 1), sy, xAt(i + 1), sy + 4);
    });
    yy += 5;
    const top = yy;
    rows.forEach((r) => {
      const h = 4.4;
      const b = r.k === 't' || r.k === 'h';
      P.setFont('helvetica', r.k === 'h' ? 'bolditalic' : b ? 'bold' : 'normal');
      P.setFontSize(r.k === 'h' ? 8.5 : 7.6);
      if (r.k === 't') {
        P.setLineWidth(0.3);
        P.line(x0, yy, x0 + W, yy);
      }
      txt(
        (r.i ? '   '.repeat(r.i) : '') + r.l,
        r.k === 't' ? xAt(1) - 2 : x0 + 1.5,
        yy + 3.1,
        r.k === 't' ? { align: 'right' } : undefined,
      );
      (r.v || []).forEach((v, i) => {
        if (v !== '' && v != null) {
          txt(typeof v === 'number' ? n0(v) : v, xAt(i + 2) - 1.5, yy + 3.1, { align: 'right' });
        }
      });
      yy += h;
      if (r.k === 't') P.line(x0, yy, x0 + W, yy);
    });
    P.setLineWidth(0.3);
    P.rect(x0, top, W, yy - top);
    for (let i = 1; i < xs.length - 1; i++) P.line(xAt(i), top, xAt(i), yy);
    yy += 4;
  };

  // ---- page de garde
  page++;
  P.setFont('helvetica', 'bold');
  P.setFontSize(13);
  txt(
    (co.forme && /^(sas|sarl|sasu|eurl|sa|sci|snc)\b/i.test(co.forme)
      ? (co.forme.split(' ')[0] as string).toUpperCase() + ' '
      : '') + co.nom.toUpperCase(),
    105,
    45,
    { align: 'center' },
  );
  P.setFont('helvetica', 'normal');
  P.setFontSize(11);
  let gy = 52;
  [
    co.forme &&
      co.forme.replace(
        /^(sas|sarl|sasu|eurl|sa)\b\s*/i,
        (m) => FORMES[m.trim().toLowerCase()] || m,
      ),
    co.adr1 && 'Siège social : ' + co.adr1,
    co.ville,
    co.siren && co.siren + ' RCS ' + (co.rcs || ''),
  ]
    .filter(Boolean)
    .forEach((l) => {
      txt(l, 105, gy, { align: 'center' });
      gy += 6;
    });
  P.setLineWidth(0.4);
  P.rect(X, gy + 12, W, 14);
  P.setFont('helvetica', 'bold');
  P.setFontSize(12);
  txt("COMPTES DE L'EXERCICE CLOS LE 31 DÉCEMBRE " + y, 105, gy + 21, { align: 'center' });
  P.setFontSize(11);
  txt('Certifiés conformes', 105, 215, { align: 'center' });
  txt('LE PRÉSIDENT', 105, 221, { align: 'center' });
  P.line(91, 222, 119, 222);
  P.setFont('helvetica', 'italic');
  P.setFontSize(8);
  P.setTextColor(90);
  txt(
    "Comptes établis à partir de la comptabilité tenue dans le logiciel, à faire valider par l'expert-comptable avant approbation et dépôt.",
    105,
    280,
    { align: 'center' },
  );
  P.setTextColor(0);

  // ---- bilan actif
  head('Bilan');
  const A = N.A;
  const Am = M && M.A;
  const netM = (k: 'immoCorp' | keyof ActifAnnuel): number | '' =>
    Am ? (k === 'immoCorp' ? Am.immoCorpB - Am.immoCorpA : Am[k]) : '';
  const aRow = (
    l: string,
    b: number,
    a: number,
    km: number | '' | 'immoCorp' | keyof ActifAnnuel,
    o: Partial<Ligne> = {},
  ): Ligne => {
    const net = r2(b - (a || 0));
    const pm = typeof km === 'number' ? km : km ? netM(km) : '';
    return {
      l,
      v: [
        b || '',
        a || '',
        net || '',
        pm === '' ? '' : pm,
        pm === '' && !net ? '' : r2(net - (pm || 0)) || '',
      ],
      ...o,
    };
  };
  const precedent = M ? (M.ouverture ? '(ouverture)' : '(12 mois)') : '';
  const hA: Entete = {
    title: 'ACTIF',
    groups: [
      { from: 1, to: 3, lines: ['Exercice clos le', '31/12/' + y, '(12 mois)'] },
      { from: 4, to: 4, lines: ['Exercice précédent', '31/12/' + (y - 1), precedent] },
      { from: 5, to: 5, lines: ['', 'Variation', ''] },
    ],
    sub: ['Brut', 'Amort.prov.', 'Net', 'Net', ''],
  };
  table([70, 22, 22, 22, 22, 22], hA, [
    { l: 'Capital souscrit non appelé', v: [] },
    { l: 'Actif immobilisé', k: 'h' },
    { l: "Frais d'établissement", v: [] },
    aRow(
      'Concessions, brevets, droits similaires',
      A.immoIncB,
      A.immoIncA,
      Am ? r2(Am.immoIncB - Am.immoIncA) : '',
    ),
    { l: 'Fonds commercial', v: [] },
    { l: 'Autres immobilisations incorporelles', v: [] },
    { l: 'Terrains', v: [] },
    { l: 'Constructions', v: [] },
    { l: 'Installations techniques, matériel et outillage industriels', v: [] },
    aRow('Autres immobilisations corporelles', A.immoCorpB, A.immoCorpA, 'immoCorp'),
    { l: 'Immobilisations en cours', v: [] },
    { l: 'Participations', v: [] },
    { l: 'Prêts', v: [] },
    aRow('Autres immobilisations financières', A.immoFin, 0, 'immoFin'),
    {
      l: 'TOTAL (I)',
      k: 't',
      v: [
        TN.immoB,
        TN.immoA,
        TN.immoNet,
        TM ? TM.immoNet : '',
        TM ? r2(TN.immoNet - TM.immoNet) : '',
      ],
    },
    { l: 'Actif circulant', k: 'h' },
    { l: 'Matières premières, approvisionnements', v: [] },
    { l: 'En-cours de production de biens et services', v: [] },
    { l: 'Produits intermédiaires et finis', v: [] },
    aRow('Marchandises', A.stock, A.depStock, Am ? r2(Am.stock - Am.depStock) : ''),
    aRow('Avances et acomptes versés sur commandes', A.avances, 0, 'avances'),
    aRow('Clients et comptes rattachés', A.clients, A.depCli, Am ? r2(Am.clients - Am.depCli) : ''),
    { l: 'Autres créances', v: [] },
    aRow('Fournisseurs débiteurs', A.fournDeb, 0, 'fournDeb', { i: 1 }),
    aRow('Personnel', A.personnelD, 0, 'personnelD', { i: 1 }),
    aRow('Organismes sociaux', A.sociauxD, 0, 'sociauxD', { i: 1 }),
    aRow('État, impôts sur les bénéfices', A.etatIsD, 0, 'etatIsD', { i: 1 }),
    aRow("État, taxes sur le chiffre d'affaires", A.etatTvaD, 0, 'etatTvaD', { i: 1 }),
    aRow('Autres', A.autresD, 0, 'autresD', { i: 1 }),
    { l: 'Capital souscrit et appelé, non versé', v: [] },
    { l: 'Valeurs mobilières de placement', v: [] },
    aRow('Disponibilités', A.dispo, 0, 'dispo'),
    aRow("Charges constatées d'avance", A.cca, 0, 'cca'),
    {
      l: 'TOTAL (II)',
      k: 't',
      v: [TN.circB, TN.circDep || '', TN.circ, TM ? TM.circ : '', TM ? r2(TN.circ - TM.circ) : ''],
    },
    { l: 'Charges à répartir sur plusieurs exercices (III)', v: [] },
    { l: 'Écarts de conversion actif (IV)', v: [] },
    {
      l: 'TOTAL ACTIF (I à IV)',
      k: 't',
      v: [
        r2(TN.immoB + TN.circB),
        r2(TN.immoA + TN.circDep) || '',
        TN.actif,
        TM ? TM.actif : '',
        TM ? r2(TN.actif - TM.actif) : '',
      ],
    },
  ]);

  // ---- bilan passif
  head('Bilan (suite)');
  const Pp = N.P;
  const Pm = M && M.P;
  const pRow = (l: string, k: keyof PassifAnnuel, o: Partial<Ligne> = {}): Ligne => {
    const v = Pp[k];
    const m: number | '' = Pm ? Pm[k] : '';
    return {
      l,
      v: [v || '', m === '' ? '' : m || '', Pm && (v || m) ? r2(v - (m as number)) || '' : ''],
      ...o,
    };
  };
  const hP: Entete = {
    title: 'PASSIF',
    groups: [
      { from: 1, to: 1, lines: ['Exercice clos le', '31/12/' + y, '(12 mois)'] },
      { from: 2, to: 2, lines: ['Exercice précédent', '31/12/' + (y - 1), precedent] },
      { from: 3, to: 3, lines: ['', 'Variation', ''] },
    ],
    sub: ['', '', ''],
  };
  const ecartRow: Ligne[] =
    Math.abs(TN.ecart) >= 1
      ? [
          {
            l: "Écart à justifier (opérations manquantes ou bilan d'ouverture incomplet)",
            v: [TN.ecart, '', ''],
          },
        ]
      : [];
  table([114, 22, 22, 22], hP, [
    { l: 'Capitaux propres', k: 'h' },
    pRow('Capital social ou individuel', 'capital'),
    { l: "Primes d'émission, de fusion, d'apport", v: [] },
    { l: 'Écarts de réévaluation', v: [] },
    pRow('Réserve légale', 'resLeg'),
    { l: 'Réserves statutaires ou contractuelles', v: [] },
    { l: 'Réserves réglementées', v: [] },
    pRow('Autres réserves', 'autresRes'),
    pRow('Report à nouveau', 'ran'),
    pRow("Résultat de l'exercice", 'resultat'),
    { l: "Subventions d'investissement", v: [] },
    { l: 'Provisions réglementées', v: [] },
    { l: 'TOTAL (I)', k: 't', v: [TN.cp, TM ? TM.cp : '', TM ? r2(TN.cp - TM.cp) : ''] },
    { l: 'Produits des émissions de titres participatifs', v: [] },
    { l: 'Avances conditionnées', v: [] },
    { l: 'TOTAL (II)', k: 't', v: [] },
    { l: 'Provisions pour risques et charges', k: 'h' },
    pRow('Provisions pour risques et charges', 'provisions'),
    { l: 'TOTAL (III)', k: 't', v: [TN.prov || '', TM ? TM.prov || '' : '', ''] },
    { l: 'Emprunts et dettes', k: 'h' },
    { l: 'Emprunts obligataires', v: [] },
    { l: 'Emprunts et dettes auprès des établissements de crédit', v: [] },
    pRow('Emprunts', 'emprunts', { i: 1 }),
    pRow('Découverts, concours bancaires', 'decouverts', { i: 1 }),
    { l: 'Emprunts et dettes financières diverses', v: [] },
    pRow('Associés', 'associes', { i: 1 }),
    pRow('Avances et acomptes reçus sur commandes en cours', 'avancesRecues'),
    pRow('Dettes fournisseurs et comptes rattachés', 'fournisseurs'),
    { l: 'Dettes fiscales et sociales', v: [] },
    pRow('Personnel', 'personnel', { i: 1 }),
    pRow('Organismes sociaux', 'sociaux', { i: 1 }),
    pRow('État, impôts sur les bénéfices (estimés)', 'etatIs', { i: 1 }),
    pRow("État, taxes sur le chiffre d'affaires", 'etatTva', { i: 1 }),
    pRow('Autres impôts, taxes et assimilés', 'autresImpots', { i: 1 }),
    { l: 'Dettes sur immobilisations et comptes rattachés', v: [] },
    pRow('Autres dettes', 'autresDettes'),
    pRow("Produits constatés d'avance", 'pca'),
    ...ecartRow,
    {
      l: 'TOTAL (IV)',
      k: 't',
      v: [
        r2(TN.dettes + (ecartRow.length ? TN.ecart : 0)),
        TM ? TM.dettes : '',
        TM ? r2(TN.dettes - TM.dettes) : '',
      ],
    },
    { l: 'Écarts de conversion passif (V)', v: [] },
    {
      l: 'TOTAL PASSIF (I à V)',
      k: 't',
      v: [
        r2(TN.passif + (ecartRow.length ? TN.ecart : 0)),
        TM ? TM.passif : '',
        TM ? r2(TN.passif - TM.passif) : '',
      ],
    },
  ]);

  // ---- compte de résultat
  const C = N.CR;
  const Cm = M && M.CR;
  const cRow = (l: string, k: keyof CompteResultat, o: Partial<Ligne> = {}): Ligne => {
    const v = C[k];
    const m: number | '' = Cm ? Cm[k] : '';
    return {
      l,
      v: [
        v || '',
        m === '' ? '' : m || '',
        Cm && (v || m) ? r2(v - (m as number)) || '' : '',
        Cm ? pctS(v, m as number) : '',
      ],
      ...o,
    };
  };
  head('Compte de résultat');
  // tableau du chiffre d'affaires
  table(
    [70, 22, 22, 22, 22, 22],
    {
      title: '',
      groups: [
        { from: 1, to: 3, lines: ['Exercice clos le', '31/12/' + y, '(12 mois)'] },
        {
          from: 4,
          to: 4,
          lines: ['Exercice précédent', '31/12/' + (y - 1), Cm ? '(12 mois)' : ''],
        },
        { from: 5, to: 5, lines: ['Variation', 'absolue', ''] },
      ],
      sub: ['France', 'Exportations', 'Total', 'Total', ''],
    },
    [
      {
        l: 'Ventes de marchandises',
        v: [
          C.ventesFr,
          C.ventesEx,
          C.ventes,
          Cm ? Cm.ventes : '',
          Cm ? r2(C.ventes - Cm.ventes) : '',
        ],
      },
      { l: 'Production vendue biens', v: [] },
      {
        l: 'Production vendue services',
        v: [
          C.prodServ,
          '',
          C.prodServ,
          Cm ? Cm.prodServ : '',
          Cm ? r2(C.prodServ - Cm.prodServ) : '',
        ],
      },
      {
        l: "Chiffre d'affaires net",
        k: 't',
        v: [
          r2(C.ventesFr + C.prodServ),
          C.ventesEx,
          C.ca,
          Cm ? Cm.ca : '',
          Cm ? r2(C.ca - Cm.ca) : '',
        ],
      },
    ],
  );
  const hR: Entete = {
    title: '',
    groups: [
      { from: 1, to: 1, lines: ['Exercice clos le', '31/12/' + y, '(12 mois)'] },
      { from: 2, to: 2, lines: ['Exercice précédent', '31/12/' + (y - 1), Cm ? '(12 mois)' : ''] },
      { from: 3, to: 3, lines: ['Variation', 'absolue', ''] },
      { from: 4, to: 4, lines: ['', '%', ''] },
    ],
    sub: ['', '', '', ''],
  };
  table([92, 22, 22, 22, 22], hR, [
    cRow('Production stockée', 'prodStockee'),
    { l: 'Production immobilisée', v: [] },
    cRow("Subventions d'exploitation", 'subv'),
    cRow('Reprises sur amortissements et provisions, transferts de charges', 'reprises'),
    cRow('Autres produits', 'autresProd'),
    { ...cRow("Total des produits d'exploitation (I)", 'prodExpl'), k: 't' },
    cRow('Achats de marchandises (y compris droits de douane)', 'achatsMarch'),
    cRow('Variation de stock (marchandises)', 'varStock'),
    cRow('Achats de matières premières et autres approvisionnements', 'achatsMP'),
    cRow('Variation de stock (matières premières)', 'varMP'),
    cRow('Autres achats et charges externes', 'externes'),
    cRow('Impôts, taxes et versements assimilés', 'impots'),
    cRow('Salaires et traitements', 'salaires'),
    cRow('Charges sociales', 'charSoc'),
    cRow('Dotations aux amortissements et provisions', 'dotations'),
    cRow('Autres charges', 'autresCh'),
    { ...cRow("Total des charges d'exploitation (II)", 'chExpl'), k: 't' },
    { ...cRow("RÉSULTAT D'EXPLOITATION (I - II)", 'resExpl'), k: 't' },
    cRow('Produits financiers (III)', 'prodFin'),
    cRow('Charges financières (IV)', 'chFin'),
    { ...cRow('RÉSULTAT FINANCIER (III - IV)', 'resFin'), k: 't' },
    { ...cRow('RÉSULTAT COURANT AVANT IMPÔT', 'rcai'), k: 't' },
  ]);
  head('Compte de résultat (suite)');
  table([92, 22, 22, 22, 22], hR, [
    cRow('Produits exceptionnels', 'prodExc'),
    { ...cRow('Total des produits exceptionnels (V)', 'prodExc'), k: 't' },
    cRow('Charges exceptionnelles', 'chExc'),
    { ...cRow('Total des charges exceptionnelles (VI)', 'chExc'), k: 't' },
    { ...cRow('RÉSULTAT EXCEPTIONNEL (V - VI)', 'resExc'), k: 't' },
    { l: 'Participation des salariés', v: [] },
    cRow('Impôts sur les bénéfices (estimés)', 'is'),
    { ...cRow('Total des produits', 'totProd'), k: 't' },
    { ...cRow('Total des charges', 'totCh'), k: 't' },
    { ...cRow('RÉSULTAT NET', 'net'), k: 't' },
  ]);

  // ---- annexe
  const annexeHead = (t: string): void => {
    head('Annexe ' + y);
    P.setLineWidth(0.5);
    P.roundedRect(X, yy, W, 14, 1.5, 1.5);
    P.setFont('helvetica', 'bold');
    P.setFontSize(9);
    txt(co.nom, X + 3, yy + 5);
    P.setFontSize(12);
    txt('ANNEXE', 105, yy + 6, { align: 'center' });
    P.setFont('helvetica', 'normal');
    P.setFontSize(7);
    txt('Période du 01/01/' + y + ' au 31/12/' + y, X + 3, yy + 11);
    txt('Aux comptes annuels présentée en euros', 105, yy + 11, { align: 'center' });
    yy += 20;
    if (t) {
      P.setLineWidth(0.3);
      P.rect(X + 8, yy, W - 16, 6);
      P.setFont('helvetica', 'bold');
      P.setFontSize(9);
      txt(t, X + 10, yy + 4.3);
      yy += 11;
    }
  };
  const para = (s: string, o: { b?: boolean; after?: number } = {}): void => {
    P.setFont('helvetica', o.b ? 'bold' : 'normal');
    P.setFontSize(9);
    P.splitTextToSize(pdfT(s), W - 24).forEach((l) => {
      P.text(l, X + 12, yy);
      yy += 4.4;
    });
    yy += o.after ?? 2.5;
  };
  annexeHead('PRÉAMBULE');
  para(
    "Au bilan avant répartition de l'exercice clos le 31/12/" +
      y +
      ' dont le total est de ' +
      eur(TN.actif) +
      " et au compte de résultat de l'exercice dégageant un " +
      (C.net >= 0 ? 'bénéfice' : 'déficit') +
      ' de ' +
      eur(Math.abs(C.net)) +
      ', présenté sous forme de liste.',
  );
  para(
    "L'exercice a une durée de 12 mois, recouvrant la période du 01/01/" +
      y +
      ' au 31/12/' +
      y +
      '.',
  );
  para('Les notes et tableaux ci-après font partie intégrante des comptes annuels.');
  yy += 2;
  P.setLineWidth(0.3);
  P.rect(X + 8, yy, W - 16, 6);
  P.setFont('helvetica', 'bold');
  P.setFontSize(9);
  txt('1 - RÈGLES ET MÉTHODES COMPTABLES', X + 10, yy + 4.3);
  yy += 11;
  para(
    "Les conventions générales comptables ont été appliquées dans le respect du principe de prudence, conformément aux hypothèses de base : continuité de l'exploitation, permanence des méthodes comptables d'un exercice à l'autre, indépendance des exercices, et conformément aux règles générales d'établissement et de présentation des comptes annuels.",
  );
  para(
    "La méthode de base retenue pour l'évaluation des éléments inscrits en comptabilité est la méthode des coûts historiques.",
  );
  para('1.1 - Stocks', { b: true, after: 0.5 });
  para(
    "Les stocks de marchandises sont évalués au coût moyen unitaire pondéré. La valeur brute comprend le prix d'achat, les droits de douane et les frais accessoires.",
  );
  para('1.2 - Créances et dettes', { b: true, after: 0.5 });
  para(
    "Les créances et les dettes sont valorisées à leur valeur nominale. Une dépréciation est pratiquée lorsque la valeur d'inventaire est inférieure à la valeur comptable.",
  );
  para('1.3 - Impôt sur les sociétés', { b: true, after: 0.5 });
  para(
    "L'impôt sur les bénéfices est une estimation calculée au taux réduit de 15 % jusqu'au plafond prévu par la loi, puis au taux normal de 25 %.",
  );
  para("1.4 - Écritures d'inventaire", { b: true, after: 0.5 });
  para(
    "Les amortissements, provisions, charges à payer, produits à recevoir et charges ou produits constatés d'avance sont à compléter par l'expert-comptable lors de l'arrêté des comptes.",
  );

  // échéances
  annexeHead('2 - ÉTAT DES ÉCHÉANCES DES CRÉANCES ET DES DETTES');
  const ech = (hd: string, rows: Ligne[]): void => {
    table(
      [108, 24, 24, 24],
      {
        title: hd,
        groups: [
          { from: 1, to: 1, lines: ['', 'Montant brut', ''] },
          { from: 2, to: 2, lines: ['', 'À un an au plus', ''] },
          { from: 3, to: 3, lines: ['', "À plus d'un an", ''] },
        ],
        sub: ['', '', ''],
      },
      rows,
    );
  };
  const creances: [string, number, number?, number?][] = [
    ['Autres immobilisations financières', A.immoFin, 0, A.immoFin],
    ['Clients et comptes rattachés', A.clients],
    ['Personnel et comptes rattachés', A.personnelD],
    ['Sécurité sociale, autres organismes sociaux', A.sociauxD],
    ['État : T.V.A.', A.etatTvaD],
    ['Groupe, associés et débiteurs divers', r2(A.autresD + A.fournDeb)],
    ["Charges constatées d'avance", A.cca],
  ];
  const cr: Ligne[] = creances.map(([l, v, a, b]) => ({
    l,
    v: [v || '', (a ?? v) || '', b || ''],
  }));
  const somme = (L: Ligne[], i: number): number => r2(L.reduce((s, r) => s + num(r.v?.[i]), 0));
  ech('ÉTAT DES CRÉANCES', [
    ...cr,
    { l: 'TOTAL GÉNÉRAL', k: 't', v: [somme(cr, 0), somme(cr, 1), A.immoFin || ''] },
  ]);
  const dettes: [string, number, ''?, string?][] = [
    [
      'Emprunts auprès des établissements de crédit',
      Pp.emprunts,
      '',
      Pp.emprunts ? 'à préciser' : '',
    ],
    ['Découverts bancaires', Pp.decouverts],
    ['Fournisseurs et comptes rattachés', Pp.fournisseurs],
    ['Personnel et comptes rattachés', Pp.personnel],
    ['Sécurité sociale et autres organismes sociaux', Pp.sociaux],
    ['État : impôts sur les bénéfices', Pp.etatIs],
    ['État : T.V.A.', Pp.etatTva],
    ['Groupe et associés', Pp.associes],
    ['Autres dettes', r2(Pp.autresDettes + Pp.avancesRecues)],
    ["Produits constatés d'avance", Pp.pca],
  ];
  const dt: Ligne[] = dettes.map(([l, v, a, b]) => ({
    l,
    v: [v || '', a === '' ? '' : v || '', b || ''],
  }));
  ech('ÉTAT DES DETTES', [
    ...dt,
    {
      l: 'TOTAL GÉNÉRAL',
      k: 't',
      v: [
        somme(dt, 0),
        r2(dt.reduce((s, r) => s + num(typeof r.v?.[1] === 'number' ? r.v[1] : 0), 0)),
        '',
      ],
    },
  ]);

  // résultats des derniers exercices
  annexeHead('3 - RÉSULTATS DES DERNIERS EXERCICES');
  const ys: number[] = [];
  for (let k = y; k >= Math.max(ouvYear(d, y), y - 4); k--) ys.push(k);
  const DY = ys.map((k) => (k === y ? N : annualData(d, k, y))) as (Annuel & {
    CR: CompteResultat;
  })[];
  table(
    [90, ...ys.map(() => 90 / ys.length)],
    {
      title: 'Nature des indications',
      groups: ys.map((k, i) => ({ from: i + 1, to: i + 1, lines: ['', '31/12/' + k, '12 mois'] })),
      sub: ys.map(() => ''),
    },
    [
      { l: "I - Situation financière en fin d'exercice", k: 'h' },
      { l: 'Capital social', v: DY.map((x) => x.P.capital) },
      { l: 'II - Résultat global des opérations effectives', k: 'h' },
      { l: "Chiffre d'affaires hors taxes", v: DY.map((x) => x.CR.ca) },
      {
        l: 'Bénéfice avant impôt, amortissements et provisions',
        v: DY.map((x) => r2(x.CR.net + x.CR.is + x.CR.dotations)),
      },
      { l: 'Impôt sur les bénéfices', v: DY.map((x) => x.CR.is) },
      { l: 'Bénéfice après impôt, amortissements et provisions', v: DY.map((x) => x.CR.net) },
      { l: 'III - Personnel', k: 'h' },
      { l: 'Nombre de salariés au 31 décembre', v: DY.map((x) => String(x.eff)) },
      { l: 'Montant de la masse salariale', v: DY.map((x) => x.CR.salaires) },
      { l: 'Sommes versées au titre des avantages sociaux', v: DY.map((x) => x.CR.charSoc) },
    ],
  );

  // affectation du résultat
  P.addPage();
  page++;
  P.setFont('helvetica', 'bold');
  P.setFontSize(12);
  txt(co.nom.toUpperCase(), 105, 30, { align: 'center' });
  P.setFont('helvetica', 'normal');
  P.setFontSize(10);
  let ay = 36;
  [
    co.forme,
    co.adr1 && 'Siège social : ' + co.adr1,
    co.ville,
    co.siren && co.siren + ' RCS ' + co.rcs,
  ]
    .filter(Boolean)
    .forEach((l) => {
      txt(l, 105, ay, { align: 'center' });
      ay += 5;
    });
  P.setFont('helvetica', 'bolditalic');
  P.setFontSize(11);
  txt("PROJET D'AFFECTATION DU RÉSULTAT DE L'EXERCICE CLOS", 105, ay + 14, { align: 'center' });
  txt('LE 31 DÉCEMBRE ' + y + ' PRÉSENTÉ AUX ASSOCIÉS', 105, ay + 20, { align: 'center' });
  P.line(40, ay + 21, 170, ay + 21);
  yy = ay + 34;
  const res = C.net;
  const cap = Pp.capital;
  // Réserve légale : 5 % du bénéfice jusqu'au dixième du capital
  // (article L232-10 du Code de commerce, règle reprise de la v1).
  const legMax = r2(cap * 0.1);
  const leg = res > 0 ? Math.min(r2(res * 0.05), Math.max(0, r2(legMax - Pp.resLeg))) : 0;
  if (res > 0) {
    para(
      "L'assemblée générale, sur proposition du Président, décide d'affecter le bénéfice de l'exercice clos le 31 décembre " +
        y +
        ", s'élevant à la somme de " +
        eur(res) +
        ', comme suit :',
    );
    const L = (
      [
        ['Réserve légale', leg],
        [
          'Report à nouveau (ou autres réserves, ou dividendes, selon la décision des associés)',
          r2(res - leg),
        ],
      ] as [string, number][]
    ).filter((x) => x[1] > 0);
    yy += 2;
    L.forEach(([l, v]) => {
      P.setFont('helvetica', 'normal');
      P.setFontSize(9.5);
      P.text(pdfT(l), X + 12, yy, { maxWidth: 120 });
      P.text(pdfT(eur(v)), X + W - 12, yy, { align: 'right' });
      yy += 8;
    });
    P.setFont('helvetica', 'bold');
    P.text('Total', X + 12, yy);
    P.text(pdfT(eur(res)), X + W - 12, yy, { align: 'right' });
    yy += 10;
    if (leg > 0) {
      para(
        "La réserve légale reçoit 5 % du bénéfice tant qu'elle n'atteint pas le dixième du capital social (article L232-10 du Code de commerce).",
      );
    }
  } else {
    para(
      "L'assemblée générale, sur proposition du Président, décide d'affecter la perte de l'exercice clos le 31 décembre " +
        y +
        ", s'élevant à " +
        eur(Math.abs(res)) +
        ', en totalité au compte « Report à nouveau ».',
    );
  }
  para(
    "Conformément aux dispositions de l'article 243 bis du Code général des impôts, l'assemblée générale prend acte des dividendes distribués au titre des trois derniers exercices (à compléter).",
  );
  P.setFont('helvetica', 'italic');
  P.setFontSize(8);
  P.setTextColor(90);
  txt("Projet à adapter et à faire valider par l'expert-comptable avant l'assemblée.", 105, 270, {
    align: 'center',
  });
  P.setTextColor(0);
  return { ok: true, nom: 'comptes-annuels-' + y + '.pdf', pdf: P };
}
