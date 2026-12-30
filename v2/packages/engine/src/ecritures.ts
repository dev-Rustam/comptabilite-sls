/**
 * Écritures comptables : journaux VT (ventes), HA (achats), BQ (banque) et OD
 * (opérations diverses), balance et fichier des écritures comptables (FEC).
 *
 * Repris de la v1 (`04-comptabilite`, `11-immobilisations`). Les numéros de
 * pièce sont construits à partir des identifiants, comme en v1.
 */
import { endOfMonth, inYear } from './dates';
import { amortAcc, dotAcc, immoLab, plan } from './immobilisations';
import { OD_T, type TypeInventaire } from './inventaire';
import { num, r2, type Nombre } from './nombres';
import { compteAvance } from './personnes';
import { JLIB, accLab, compteDe, keyOf } from './plan-comptable';
import { stockValue } from './stock';
import { cmp, eur } from './texte';
import { buyT, invT } from './totaux';
import type { Modification } from './modifications';
import { NOM_TRAJET, estTrajet } from './trajets';
import { bankSale, bankTva, compteVente, ventilationBanque } from './tva';
import type { Bulletin, Dossier, EcritureInventaire, LigneBanque, MarqueBis } from './types';
import { ventilationAchat, ventilationVente, type LigneVentilee } from './ventilation';

/** Une ligne d'écriture. */
export interface Ecriture {
  /** Journal : VT, HA, BQ, CA (caisse, dans la Situation) ou OD. */
  j: string;
  /** Date AAAA-MM-JJ. */
  d: string;
  /** Numéro de pièce. */
  p: string;
  /** Numéro de compte. */
  c: string;
  /** Libellé. */
  l: string;
  /** Débit et crédit. */
  de: number;
  cr: number;
  /** Nom du justificatif (« MANQUANT » pour un achat sans justificatif). */
  ju: string;
  /** Tiers : client, fournisseur ou salarié. */
  aux: string;
}

/** Choisit les dates à garder. */
export type FiltreDate = (date: string | undefined) => boolean;

/** Totaux d'un bulletin de paie tels qu'ils sont comptabilisés. */
export interface TotauxPaie {
  brut: number;
  net: number;
  pas: number;
  cotSal: number;
  cotPat: number;
  /** Coût total employeur. */
  cout: number;
  /** Écart entre le brut et net + impôt + cotisations salariales. */
  ecart: number;
}

/** Totaux d'un bulletin. Sans cotisations salariales saisies : brut − net − impôt. */
export function payT(x: Bulletin): TotauxPaie {
  const brut = num(x.brut);
  const net = num(x.net);
  const pas = num(x.pas);
  const cotPat = num(x.cotPat);
  const cotSal = x.cotSal === '' || x.cotSal == null ? r2(brut - net - pas) : num(x.cotSal);
  return {
    brut,
    net,
    pas,
    cotSal,
    cotPat,
    cout: r2(brut + cotPat),
    ecart: r2(brut - net - pas - cotSal),
  };
}

type Passer = (
  j: string,
  d: string,
  p: string,
  c: string,
  l: string,
  de: Nombre,
  cr: Nombre,
  ju?: string,
  aux?: string,
) => void;

/**
 * Passe la part de chaque compte d'une ventilation. Une ligne de signe
 * contraire (remise, commission retenue) passe dans l'autre colonne.
 */
function repartir(
  L: readonly LigneVentilee[],
  passer: (l: LigneVentilee, normal: number, contraire: number) => void,
): void {
  const total = L.reduce((s, l) => s + l.ht, 0);
  for (const l of L) {
    if (L.length > 1 && l.ht * total < 0) passer(l, 0, -l.ht);
    else passer(l, l.ht, 0);
  }
}

/** Écritures des immobilisations, du stock et de l'inventaire de fin d'année. */
function odEntries(d: Dossier, f: FiltreDate, P: Passer): void {
  d.immos.forEach((im) => {
    const compte = String(im.compte ?? '');
    const lib = im.libelle || immoLab(compte);
    const pc = 'IM-' + String(im.id).slice(0, 6);
    if (im.horsBanque && im.dateAcq && f(im.dateAcq)) {
      const tv = num(im.tva);
      P('OD', im.dateAcq, pc, compte, 'Acquisition ' + lib, num(im.valeur), 0);
      if (tv) P('OD', im.dateAcq, pc, '44562', 'TVA sur immobilisation ' + lib, tv, 0);
      P(
        'OD',
        im.dateAcq,
        pc,
        '404',
        "Fournisseur d'immobilisation " + lib,
        0,
        r2(num(im.valeur) + tv),
      );
    }
    // apport en nature à la création : le bien entre en face de ce que devait l'associé (compte 4561).
    // Dans une société qui existait déjà, il est compris dans le bilan de départ.
    if (im.apporteur && d.ouv.nouvelle === 'oui' && im.dateAcq && f(im.dateAcq)) {
      const valeur = num(im.valeur);
      P('OD', im.dateAcq, pc, compte, 'Apport en nature ' + lib, valeur, 0);
      P('OD', im.dateAcq, pc, '45611', 'Apport en nature ' + lib, 0, valeur);
    }
    plan(im).forEach((r) => {
      const fin = r.y + '-12-31';
      const dd =
        im.sortie && im.sortie.date && +im.sortie.date.slice(0, 4) === r.y ? im.sortie.date : fin;
      if (f(dd)) {
        P('OD', dd, 'DOT-' + r.y, dotAcc(compte), 'Dotation aux amortissements ' + lib, r.dot, 0);
        P('OD', dd, 'DOT-' + r.y, amortAcc(compte), 'Amortissement ' + lib, 0, r.dot);
      }
    });
    if (im.sortie && im.sortie.date && f(im.sortie.date)) {
      const date = im.sortie.date;
      const cum = (plan(im).slice(-1)[0] || { cum: 0 }).cum;
      const vnc = r2(num(im.valeur) - cum);
      const prix = num(im.sortie.prix);
      const pcs = 'CES-' + String(im.id).slice(0, 6);
      if (cum) P('OD', date, pcs, amortAcc(compte), 'Sortie ' + lib + ' : amortissements', cum, 0);
      if (vnc) P('OD', date, pcs, '657', 'Valeur nette comptable ' + lib, vnc, 0);
      P('OD', date, pcs, compte, 'Sortie ' + lib, 0, num(im.valeur));
      if (prix) {
        P('OD', date, pcs, '462', 'Prix de cession ' + lib, prix, 0);
        P('OD', date, pcs, '757', 'Prix de cession ' + lib, 0, prix);
      }
    }
  });
  // variation de stock de marchandises (stock initial annulé, stock final constaté)
  const ys = [
    ...new Set(
      [...d.factures, ...d.achats, ...d.banque]
        .map((x) => +String(x.date || '').slice(0, 4))
        .filter(Boolean),
    ),
  ];
  ys.forEach((y) => {
    const date = y + '-12-31';
    if (!f(date)) return;
    const si = stockValue(d, y - 1 + '-12-31');
    const sf = stockValue(d, date);
    if (si) {
      P('OD', date, 'STK-' + y, '6037', 'Annulation du stock initial', si, 0);
      P('OD', date, 'STK-' + y, '37', 'Annulation du stock initial', 0, si);
    }
    if (sf) {
      P('OD', date, 'STK-' + y, '37', 'Stock final de marchandises', sf, 0);
      P('OD', date, 'STK-' + y, '6037', 'Stock final de marchandises', 0, sf);
    }
  });
  // écritures d'inventaire saisies
  const byKey = new Map<string, EcritureInventaire[]>();
  [...d.odinv]
    .sort((a, b) => Number(a.annee) - Number(b.annee))
    .forEach((o) => {
      if (!o.cle) return;
      const liste = byKey.get(o.cle) ?? [];
      liste.push(o);
      byKey.set(o.cle, liste);
    });
  d.odinv.forEach((o) => {
    const y = Number(o.annee);
    const date = y + '-12-31';
    const pc = 'INV-' + y + '-' + String(o.id).slice(0, 4);
    const T: TypeInventaire | undefined = Object.hasOwn(OD_T, o.type ?? '')
      ? OD_T[o.type ?? '']
      : undefined;
    if (!T) return;
    const m = num(o.montant);
    const tv = num(o.tva);
    const l = o.libelle || T.l;
    if (T.provision) {
      const prev = ((o.cle ? byKey.get(o.cle) : undefined) ?? [])
        .filter((x) => Number(x.annee) < y)
        .slice(-1)[0];
      const was = prev ? num(prev.montant) : 0;
      const diff = r2(m - was);
      if (o.type === 'depclient' && !prev && o.ttc && f(date)) {
        P('OD', date, pc, '416', 'Créance douteuse ' + l, num(o.ttc), 0);
        P('OD', date, pc, '411', 'Créance douteuse ' + l, 0, num(o.ttc));
      }
      if (diff > 0 && f(date)) {
        P('OD', date, pc, T.dot, 'Dotation : ' + l, diff, 0);
        P('OD', date, pc, T.cpt(o), 'Dotation : ' + l, 0, diff);
      }
      if (diff < 0 && f(date)) {
        P('OD', date, pc, T.cpt(o), 'Reprise : ' + l, -diff, 0);
        P('OD', date, pc, T.rep, 'Reprise : ' + l, 0, -diff);
      }
      return;
    }
    const lines = T.lines(o, m, tv);
    if (f(date)) lines.forEach(([c, de, cr]) => P('OD', date, pc, c, l, de, cr));
    if (T.extourne) {
      const d2 = y + 1 + '-01-01';
      if (f(d2))
        lines.forEach(([c, de, cr]) => P('OD', d2, 'EXT-' + pc, c, 'Extourne : ' + l, cr, de));
    }
  });
}

/**
 * Les écritures d'une ligne de Banque bis : une seule pièce, avec sa charge ou son produit, sa TVA
 * et la banque (512) ou la caisse (530). Le même numéro suit la pièce dans tous les documents.
 */
function ecrituresBis(bis: MarqueBis, b: LigneBanque, P: Passer): void {
  const l = bis.lignes[b.id];
  if (!l) return;
  const m = num(b.montant);
  const lib = b.libelle ?? '';
  const j = l.caisse ? 'CA' : 'BQ';
  /** Passe un montant du côté de la dépense (débit) ou de l'encaissement (crédit) ; négatif, il change de côté. */
  const passer = (c: string, texte: string, montant: number, aux = ''): void => {
    const debit = m < 0 ? montant : -montant;
    P(j, b.date ?? '', l.numero, c, texte, Math.max(debit, 0), Math.max(-debit, 0), l.piece, aux);
  };
  const tresorerie = (): void => {
    passer(l.caisse ? '530' : '512', lib, -Math.abs(m));
  };
  if (m > 0) tresorerie();
  const tva = new Map<string, number>();
  const cumuler = (c: string, v: number): void => {
    if (v) tva.set(c, r2((tva.get(c) ?? 0) + v));
  };
  for (const v of l.V) {
    // le grand livre et le FEC disent quel client, quel fournisseur ou quel salarié
    passer(v.compte, v.libelle || lib, v.ht, /^(401|411|421)/.test(v.compte) ? lib : '');
    if (v.auto) {
      cumuler('44566', v.auto);
      cumuler('4452', -v.auto);
    } else
      cumuler(compteVente(v.compte) ? '44571' : /^2/.test(v.compte) ? '44562' : '44566', v.tva);
  }
  for (const [c, v] of tva) {
    passer(
      c,
      lib + (c === '44571' ? ' TVA collectée' : c === '4452' ? ' TVA autoliquidée' : ' TVA'),
      v,
    );
  }
  if (m <= 0) tresorerie();
}

/** Les écritures d'un document : une facture, un achat ou une opération de banque ; le reste ensemble. */
export interface EcrituresDocument {
  collection: 'factures' | 'achats' | 'banque' | null;
  id: string;
  lignes: Ecriture[];
}

/** Les écritures dont la date passe le filtre, rangées par document d'origine. */
export function ecrituresParDocument(d: Dossier, f: FiltreDate): EcrituresDocument[] {
  const D: EcrituresDocument[] = [];
  let E: Ecriture[] = [];
  const ouvrir = (collection: EcrituresDocument['collection'], id: string): void => {
    E = [];
    D.push({ collection, id, lignes: E });
  };
  const P: Passer = (j, date, p, c, l, debit, credit, ju, aux) => {
    const de = r2(debit);
    const cr = r2(credit);
    if (de || cr) E.push({ j, d: date, p, c, l, de, cr, ju: ju || '', aux: aux || '' });
  };
  d.factures
    .filter((x) => f(x.date))
    .forEach((x) => {
      ouvrir('factures', x.id);
      const t = invT(x);
      const l = 'Facture ' + x.numero + ' ' + x.client;
      const date = x.date ?? '';
      const p = x.numero ?? '';
      P('VT', date, p, '411', l, t.ttc, 0, '', x.client);
      repartir(ventilationVente(x), (v, cr, de) => P('VT', date, p, v.compte, l, de, cr));
      P('VT', date, p, '44571', l, 0, t.tva);
    });
  d.achats
    .filter((a) => f(a.date))
    .sort((a, b) => cmp(a.date ?? '', b.date ?? ''))
    .forEach((a) => {
      ouvrir('achats', a.id);
      const t = buyT(a);
      const date = a.date ?? '';
      const p = 'A-' + a.id.slice(0, 8);
      const l = a.fournisseur + (a.libelle ? ' ' + a.libelle : '');
      const ju = a.justif ? a.justif.name : estTrajet(a) ? NOM_TRAJET : 'MANQUANT';
      if (a.avoir) {
        // un avoir est un achat en moins : chaque montant passe dans l'autre colonne (v2)
        repartir(ventilationAchat(a), (v, de, cr) => P('HA', date, p, v.compte, l, -cr, -de, ju));
        P('HA', date, p, '44566', l, 0, -t.tva, ju);
        P('HA', date, p, '401', l, -r2(t.ht + t.tva), 0, ju, a.fournisseur);
      } else if (a.type === 'import') {
        repartir(ventilationAchat(a), (v, de, cr) =>
          P('HA', date, p, v.compte, l + ' marchandises', de, cr, ju),
        );
        P('HA', date, p, '401', l, 0, t.ht, ju, a.fournisseur);
        P('HA', date, p, '607', l + ' droits de douane', t.droits, 0, ju);
        P('HA', date, p, '401', l + ' douane', 0, t.droits, ju, 'Douane');
        P('OD', date, p, '44566', l + ' TVA import autoliquidée', t.auto, 0, ju);
        P('OD', date, p, '4452', l + ' TVA import autoliquidée', 0, t.auto, ju);
      } else {
        repartir(ventilationAchat(a), (v, de, cr) => P('HA', date, p, v.compte, l, de, cr, ju));
        P('HA', date, p, '44566', l, t.tva, 0, ju);
        // une note de frais est due à la personne qui a payé, pas au fournisseur (v2)
        const du = a.avance
          ? { compte: compteAvance(a.avance), nom: a.avance.nom }
          : { compte: '401', nom: a.fournisseur };
        P('HA', date, p, du.compte, l, 0, r2(t.ht + t.tva), ju, du.nom);
      }
    });
  ouvrir(null, '');
  d.paie
    .filter((x) => x.mois && f(endOfMonth(x.mois)))
    .forEach((x) => {
      const t = payT(x);
      const mois = x.mois ?? '';
      const date = endOfMonth(mois);
      const p = 'PAIE-' + mois + '-' + x.id.slice(0, 4);
      const s = x.salarie || 'salarié';
      P('OD', date, p, '641', 'Salaire brut ' + s, t.brut, 0);
      P('OD', date, p, '645', 'Charges patronales ' + s, t.cotPat, 0);
      P('OD', date, p, '421', 'Net à payer ' + s, 0, t.net, '', s);
      P('OD', date, p, '431', 'Cotisations URSSAF ' + s, 0, r2(t.cotSal + t.cotPat));
      P('OD', date, p, '4421', 'Prélèvement à la source ' + s, 0, t.pas);
    });
  d.banque
    .filter((b) => f(b.date))
    .forEach((b) => {
      ouvrir('banque', b.id);
      if (d.bis) {
        ecrituresBis(d.bis, b, P);
        return;
      }
      const m = num(b.montant);
      const date = b.date ?? '';
      const p = 'BQ-' + b.id.slice(1, 9);
      const lib = b.libelle ?? '';
      // règlement d'une facture d'avant le logiciel : le client ou le fournisseur est noté sur l'opération
      const tiersDe = (compte: string): string | undefined =>
        /^4[01]/.test(compte)
          ? b.tiers
          : b.frais && compteAvance(b.frais) === compte
            ? b.frais.nom
            : undefined;
      let c = '471';
      let aux: string | undefined = '';
      const lien = b.lien;
      if (lien) {
        if (lien.type === 'inv') {
          c = '411';
          aux = d.factures.find((i) => i.id === lien.id)?.client;
        } else if (lien.type === 'buy') {
          c = '401';
          aux = d.achats.find((i) => i.id === lien.id)?.fournisseur;
        } else {
          c = compteDe(lien.id) || '471';
          aux = tiersDe(c);
        }
      }
      const tv = bankTva(d, b);
      const sv = bankSale(b);
      const V = ventilationBanque(d, b);
      if (V) {
        if (m > 0) {
          P('BQ', date, p, '512', lib, m, 0);
          repartir(V, (v, cr, de) =>
            P('BQ', date, p, v.compte, v.libelle || lib, de, cr, '', tiersDe(v.compte)),
          );
          if (sv) P('BQ', date, p, '44571', lib + ' TVA collectée', 0, sv.tva);
        } else {
          repartir(V, (v, de, cr) =>
            P('BQ', date, p, v.compte, v.libelle || lib, de, cr, '', tiersDe(v.compte)),
          );
          const immo = r2(V.reduce((s, v) => s + (/^2/.test(v.compte) ? v.tva : 0), 0));
          P('BQ', date, p, '44562', lib + ' TVA', immo, 0);
          P('BQ', date, p, '44566', lib + ' TVA', r2(tv - immo), 0);
          P('BQ', date, p, '512', lib, 0, -m);
        }
      } else if (sv) {
        P('BQ', date, p, '512', lib, m, 0);
        P('BQ', date, p, '707', lib, 0, sv.ht);
        P('BQ', date, p, '44571', b.libelle + ' TVA collectée', 0, sv.tva);
      } else if (m > 0) {
        P('BQ', date, p, '512', lib, m, 0);
        P('BQ', date, p, c, lib, 0, m, '', aux);
      } else {
        P('BQ', date, p, c, lib, -m - tv, 0, '', aux);
        if (tv) P('BQ', date, p, /^2/.test(c) ? '44562' : '44566', b.libelle + ' TVA', tv, 0);
        P('BQ', date, p, '512', lib, 0, -m);
      }
    });
  ouvrir(null, '');
  odEntries(d, f, P);
  return D;
}

/**
 * Toutes les écritures dont la date passe le filtre, triées par date puis par
 * numéro de pièce.
 */
export function entries(d: Dossier, f: FiltreDate): Ecriture[] {
  return ecrituresParDocument(d, f)
    .flatMap((x) => x.lignes)
    .sort((a, b) => cmp(a.d, b.d) || cmp(a.p, b.p));
}

/** Les écritures d'un seul document : ce que la ventilation donne en comptabilité. */
export function ecrituresDe(
  d: Dossier,
  collection: 'factures' | 'achats' | 'banque',
  id: string,
): Ecriture[] {
  const seul: Dossier = {
    ...d,
    factures: collection === 'factures' ? d.factures.filter((x) => x.id === id) : [],
    achats: collection === 'achats' ? d.achats.filter((x) => x.id === id) : [],
    banque: collection === 'banque' ? d.banque.filter((x) => x.id === id) : [],
    paie: [],
    immos: [],
    odinv: [],
    produits: [],
  };
  if (collection !== 'banque') return entries(seul, () => true);
  // le nom du client ou du fournisseur vient de la facture ou de l'achat relié
  const journal = entries({ ...seul, factures: d.factures, achats: d.achats }, () => true);
  return journal.filter((e) => e.j === 'BQ' || e.j === 'CA');
}

/**
 * Les écritures qu'un document aurait une fois ces modifications enregistrées :
 * l'aperçu d'une ventilation pendant qu'on la tape.
 */
export function apercuEcritures(
  d: Dossier,
  modifications: readonly Modification[],
  collection: 'factures' | 'achats' | 'banque',
  id: string,
): Ecriture[] {
  let suite = d;
  for (const m of modifications) {
    if (m.op !== 'modifier' && m.op !== 'remplacer') continue;
    const L = suite[m.collection] as { id: string }[];
    const avant = m.op === 'modifier' ? L.find((x) => x.id === m.id) : undefined;
    const fiche = { ...avant, ...m.donnees, id: m.id };
    suite = { ...suite, [m.collection]: [...L.filter((x) => x.id !== m.id), fiche] };
  }
  return ecrituresDe(suite, collection, id);
}

/** Une ligne de la balance. */
export interface LigneBalance {
  c: string;
  de: number;
  cr: number;
  solde: number;
}

/** Balance : total des débits et des crédits par compte, triée par numéro de compte. */
export function balance(E: readonly Ecriture[]): LigneBalance[] {
  const B = new Map<string, { c: string; de: number; cr: number }>();
  E.forEach((e) => {
    let b = B.get(e.c);
    if (!b) {
      b = { c: e.c, de: 0, cr: 0 };
      B.set(e.c, b);
    }
    b.de += e.de;
    b.cr += e.cr;
  });
  return [...B.values()]
    .map((b) => ({ c: b.c, de: r2(b.de), cr: r2(b.cr), solde: r2(b.de - b.cr) }))
    .sort((a, b) => cmp(a.c, b.c));
}

export interface EcranBalance {
  /** Les comptes mouvementés dans l'année, avec leur intitulé. */
  lignes: (LigneBalance & { intitule: string })[];
  debit: number;
  credit: number;
  /** « Équilibrée » ou « Écart … ». */
  etat: string;
}

export const AUCUNE_ECRITURE = 'Aucune écriture cette année.';

/** La balance de l'année, avec ses totaux. */
export function ecranBalance(d: Dossier, y: number): EcranBalance {
  const B = balance(entries(d, (date) => inYear(date, y)));
  const tot = B.reduce((s, b) => ({ de: s.de + b.de, cr: s.cr + b.cr }), { de: 0, cr: 0 });
  return {
    lignes: B.map((b) => ({ ...b, intitule: accLab(b.c) })),
    debit: tot.de,
    credit: tot.cr,
    etat: Math.abs(tot.de - tot.cr) < 0.01 ? 'Équilibrée' : 'Écart ' + eur(tot.de - tot.cr),
  };
}

/** Les 18 colonnes du fichier des écritures comptables (article A47 A-1 du LPF). */
export const FEC_COLONNES = [
  'JournalCode',
  'JournalLib',
  'EcritureNum',
  'EcritureDate',
  'CompteNum',
  'CompteLib',
  'CompAuxNum',
  'CompAuxLib',
  'PieceRef',
  'PieceDate',
  'EcritureLib',
  'Debit',
  'Credit',
  'EcritureLet',
  'DateLet',
  'ValidDate',
  'Montantdevise',
  'Idevise',
] as const;

/** Fichier des écritures comptables de l'année `y` : texte tabulé, 18 colonnes. */
export function fec(d: Dossier, y: number): string {
  const E = entries(d, (date) => inYear(date, y));
  const nums = new Map<string, number>();
  let k = 0;
  const d8 = (date: string): string => date.replace(/-/g, '');
  const a = (v: number): string => v.toFixed(2).replace('.', ',');
  const cl = (s: string): string => String(s || '').replace(/[\t\r\n|]/g, ' ');
  const rows = E.map((e) => {
    const key = e.j + '|' + e.p;
    let n = nums.get(key);
    if (!n) {
      n = ++k;
      nums.set(key, n);
    }
    const aux =
      (e.c === '411' || e.c === '401' || e.c === '421') && e.aux
        ? (e.c === '411' ? 'C' : e.c === '401' ? 'F' : 'S') +
          keyOf(e.aux).replace(/ /g, '').toUpperCase().slice(0, 12)
        : '';
    return [
      e.j,
      JLIB[e.j],
      e.j + String(n).padStart(6, '0'),
      d8(e.d),
      e.c,
      accLab(e.c) || e.c,
      aux,
      aux ? cl(e.aux) : '',
      cl(e.p),
      d8(e.d),
      cl(e.l),
      a(e.de),
      a(e.cr),
      '',
      '',
      d8(e.d),
      '',
      '',
    ].join('\t');
  });
  return [FEC_COLONNES.join('\t'), ...rows].join('\r\n');
}

/** Nom du fichier FEC : SIREN + FEC + date de clôture. */
export function fecNom(d: Dossier, y: number): string {
  const siren =
    String(d.cfg.siret || '')
      .replace(/\D/g, '')
      .slice(0, 9) || '000000000';
  return siren + 'FEC' + y + '1231.txt';
}
