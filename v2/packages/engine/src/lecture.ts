/**
 * Lecture d'un justificatif : texte d'un PDF ou d'une photo (règles fixes,
 * sans IA), factures électroniques UBL, CII et Factur-X (`05-justificatifs`
 * de la v1).
 */
import { num, r2 } from './nombres';
import { CATS } from './plan-comptable';
import { decodeur } from './plateforme';
import { montantEnMonnaie } from './texte';
import type { Piece } from './types';
import { parseXml, xmlTexte, xmlTous, type XmlElement } from './xml';

/** Un morceau de texte d'une page de PDF, tel que pdf.js le donne. */
export interface MorceauPdf {
  str: string;
  /** Matrice de placement : `transform[4]` = x, `transform[5]` = y. */
  transform: number[];
}

/**
 * Texte d'une page de PDF, ligne par ligne : les morceaux à la même hauteur
 * (à 3 points près) forment une ligne, lue de gauche à droite.
 * La v1 lit ainsi les 6 premières pages.
 */
export function texteDePage(items: readonly MorceauPdf[]): string {
  const rows: { y: number; items: { s: string; x: number }[] }[] = [];
  items.forEach((it) => {
    const s = it.str.trim();
    if (!s) return;
    const y = Math.round(it.transform[5] as number);
    let r = rows.find((row) => Math.abs(row.y - y) <= 3);
    if (!r) {
      r = { y, items: [] };
      rows.push(r);
    }
    r.items.push({ s, x: it.transform[4] as number });
  });
  let t = '';
  rows
    .sort((a, b) => b.y - a.y)
    .forEach((r) => {
      t +=
        r.items
          .sort((a, b) => a.x - b.x)
          .map((i) => i.s)
          .join(' ') + '\n';
    });
  return t;
}

/** Nombre de pages lues dans un PDF. */
export const PAGES_LUES = 6;

/** Ce que les règles fixes trouvent dans le texte d'une facture. */
export interface LectureTexte {
  sens: 'achat';
  fournisseur: string;
  numero: string;
  date: string;
  ht: number | null;
  tva: number;
  ttc: number | null;
  /** Plus gros montant du document, proposé si le TTC n'est pas trouvé. */
  guess: number | null;
  /** Tous les montants du document (60 au plus). */
  montants: number[];
  devise: 'EUR';
  description: '';
  categorie: '';
  fiable: false;
}

const AM = '(\\d{1,3}(?:[ .\\u00a0\\u202f]?\\d{3})*,\\d{2})';

/**
 * Vrai si ce texte peut être un numéro de facture : il contient un chiffre, et
 * ce n'est ni une date ni une année seule. « Date », « Client » ou « 12/03/2026 »
 * n'en sont pas.
 */
export const numeroVraisemblable = (n: string): boolean =>
  /\d/.test(n) &&
  !/^\d{1,2}[-/]\d{1,2}([-/]\d{2,4})?$/.test(n) &&
  !/^\d{4}-\d{2}-\d{2}$/.test(n) &&
  !/^(19|20)\d{2}$/.test(n);

const NUMERO = '([A-Z0-9][A-Z0-9\\-/]*[A-Z0-9])(?![A-Z0-9À-ÿ])';
const NO = '(?:n[°ºo]\\.?|num[ée]ro)';

/** Où chercher le numéro quand la lecture de la v1 n'a rien donné de bon, du plus sûr au moins sûr. */
const LIEUX_NUMERO: readonly RegExp[] = [
  // « Facture acquittée n° : F-12 »
  new RegExp(`(?:facture|invoice)[^\\n]{0,40}?${NO}\\s*[:#]?\\s*${NUMERO}`, 'gi'),
  // « N° de facture : F-12 »
  new RegExp(`${NO}\\s*(?:de\\s+)?(?:la\\s+)?facture\\s*[:#]?\\s*${NUMERO}`, 'gi'),
  // une ligne « N° : F-12 »
  new RegExp(`(?:^|\\n)\\s*${NO}\\s*[:#]?\\s*${NUMERO}[^\\S\\n]*(?=\\n|$)`, 'gi'),
  // « Facture client F-12 », « Facture de vente » puis « F-12 » seul sur sa ligne
  /(?:facture|invoice)[^\n]*?[\s:](?!\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?(?!\d))((?=[A-Z0-9\-/]*\d)[A-Z]+[A-Z0-9\-/]*[A-Z0-9]|\d+[-/][A-Z0-9\-/]*[A-Z0-9])(?![A-Z0-9À-ÿ])/gi,
  /(?:facture|invoice)[^\n]*\n\s*([A-Z]{1,5}[-/]?\d[A-Z0-9\-/]*|\d+[-/][A-Z0-9\-/]*[A-Z0-9])[^\S\n]*(?=\n|$)/gi,
];

const finDe = (m: RegExpMatchArray): number => (m.index ?? 0) + m[0].length;

/**
 * Le numéro d'une facture dans son texte. La lecture de la v1 est gardée quand
 * elle donne un vrai numéro. Mais elle prenait souvent le mot qui suit
 * « Facture » (« Date », « Client ») : deux factures du même modèle avaient alors
 * le même numéro, et la seconde était refusée à l'import. Dans ce cas on cherche
 * ailleurs, et à défaut le numéro reste vide, à compléter.
 */
export function numeroLu(txt: string): string {
  const v1 = txt.match(
    /(?:facture|invoice|n°\s*facture|ticket)\s*(?:n°|no|#|:)?\s*([A-Z0-9][A-Z0-9\-/]{2,})/i,
  );
  // « Avoir n° AV-77 » puis « annule la facture n° F-12 » : le numéro est celui de l'avoir
  const avoir = /\bavoir\s*(?:n°|no\b|num[ée]ro)\s*:?\s*([A-Z0-9][A-Z0-9\-/]+)/i.exec(txt);
  if (avoir && numeroVraisemblable(avoir[1] as string) && avoir.index <= (v1?.index ?? Infinity))
    return avoir[1] as string;
  if (v1) {
    const n = v1[1] as string;
    // « FACTURE » puis « 75000 Paris » à la ligne : un code postal, pas un numéro
    const adresse =
      /\n/.test(v1[0]) && /^\d+$/.test(n) && /^ +[a-zà-ÿ]/i.test(txt.slice(finDe(v1)));
    if (numeroVraisemblable(n) && !adresse) return n;
  }
  for (const lieu of LIEUX_NUMERO)
    for (const m of txt.matchAll(lieu)) {
      const n = m[1] as string;
      if (n.length >= 2 && numeroVraisemblable(n)) return n;
    }
  return '';
}

/** Lit le fournisseur, le numéro, la date et les montants dans le texte d'une facture. */
export function regexRead(texte: string): LectureTexte {
  const txt = texte.replace(/(\d)\s*[,.]\s*(\d{2})\b/g, '$1,$2').replace(/€/g, ' €');
  const N = (s: unknown): number => num(String(s).replace(/\s/g, ''));
  const lines = txt
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const find = (re: RegExp): RegExpExecArray | null => {
    let m: RegExpExecArray | null;
    let last: RegExpExecArray | null = null;
    const g = new RegExp(re.source, 'gi');
    while ((m = g.exec(txt))) last = m;
    return last;
  };
  const cand = (re: RegExp): number[] =>
    [...txt.matchAll(new RegExp(re.source + '[^\\d\\n]{0,30}' + AM, 'gi'))]
      .map((m) => N(m[1]))
      .filter((v) => v > 0);
  const strong = cand(
    /(?:total\s*ttc|net\s*[àa]\s*payer|montant\s*ttc|total\s*[àa]\s*payer|[àa]\s*payer|montant\s*d[uû]|total\s*eur|carte\s*bancaire|\bcb\b)/,
  );
  const weak = cand(/total/);
  const htM = find(
    new RegExp('(?:total\\s*ht|montant\\s*ht|sous[- ]total|base\\s*ht)[^\\d\\n]{0,30}' + AM),
  );
  const tvaM =
    find(new RegExp('(?:total\\s*tva|montant\\s*tva|dont\\s*tva)[^\\d\\n]{0,25}' + AM)) ||
    find(new RegExp('(?<!taux\\s{0,3})tva\\s*(?:20|20,0+)?\\s*%?[^\\d\\n]{0,12}' + AM));
  const dM =
    txt.match(/\b(\d{2})[/.-](\d{2})[/.-]\s?(\d{4})\b/) ||
    txt.match(/\b(\d{2})[/.-](\d{2})[/.:\s-]{1,3}(\d{4})\b/) ||
    txt.match(/\b(\d{2})[/.-](\d{2})[/.-](\d{2})\b/);
  let tva0: number | null = tvaM ? N(tvaM[1]) : null;
  let tab: { ht?: number; tva: number; ttc: number } | null = null;
  for (let k = 0; k < lines.length - 1 && !tab; k++) {
    const ligne = lines[k] as string;
    if (/tva/i.test(ligne) && /ttc/i.test(ligne)) {
      const v = [...(lines[k + 1] as string).matchAll(new RegExp(AM, 'g'))].map((m) => N(m[1]));
      if (v.length >= 3) {
        tab = {
          ht: v[v.length - 3] as number,
          tva: v[v.length - 2] as number,
          ttc: v[v.length - 1] as number,
        };
      } else if (v.length === 2) tab = { tva: v[0] as number, ttc: v[1] as number };
    }
  }
  if (
    tva0 != null &&
    /exon[ée]r|tva\s*non\s*applicable|art(icle)?\.?\s*293\s*b/i.test(txt) &&
    !/total\s*tva[^\d\n]{0,25}[1-9]/i.test(txt)
  ) {
    tva0 = 0;
  }
  if (tab && (tva0 == null || Math.abs((tab.ttc * 0.2) / 1.2 - tab.tva) < 0.05)) tva0 = tab.tva;
  const tvaLue = tva0;
  const fits = (v: number): boolean =>
    tvaLue != null &&
    tvaLue > 0 &&
    [0.2, 0.1, 0.055].some((r) => Math.abs((v * r) / (1 + r) - tvaLue) < 0.03);
  const all = [...txt.matchAll(new RegExp(AM, 'g'))]
    .map((m) => N(m[1]))
    .filter((v) => v > 0 && v < 1e6);
  const ttc: number | null =
    (tab && fits(tab.ttc) ? tab.ttc : null) ??
    [...strong, ...weak].find(fits) ??
    all.find(fits) ??
    (strong.length
      ? (strong[strong.length - 1] as number)
      : weak.length
        ? Math.max(...weak)
        : null);
  const tva = tva0;
  const ht = htM ? N(htM[1]) : ttc != null && tva != null ? r2(ttc - tva) : null;
  const y = dM ? ((dM[3] as string).length === 2 ? '20' + dM[3] : (dM[3] as string)) : '';
  const fournisseur = (
    lines
      .map((l) =>
        (l.split(/\s+(?:facture|invoice|date|n°|no\.|devis|document)\b/i)[0] as string).trim(),
      )
      .find(
        (l) =>
          (l.match(/[a-zà-ÿ]/gi) || []).length >= 3 &&
          !/(\brue\b|avenue|\bbd\b|boulevard|chemin|cedex|\b\d{5}\b|siret|siren|t[ée]l|tva|client|commande|www|@|d[ée]signation|montant|quantit|prix|total|article|page|date|facture|document|ticket|bienvenue|merci)/i.test(
            l,
          ) &&
          l.replace(/[^0-9]/g, '').length < l.length / 4,
      ) || ''
  )
    .replace(/[^\wÀ-ÿ&' .-]/g, '')
    .trim()
    .slice(0, 60);
  return {
    sens: 'achat',
    fournisseur,
    numero: numeroLu(txt),
    date: dM ? y + '-' + dM[2] + '-' + dM[1] : '',
    ht,
    tva: tva ?? 0,
    ttc,
    guess: all.length ? Math.max(...all) : null,
    montants: [...new Set(all)].slice(0, 60),
    devise: 'EUR',
    description: '',
    categorie: '',
    fiable: false,
  };
}

/** Une facture électronique lue. */
export interface FactureElectronique {
  format: 'CII' | 'UBL';
  numero: string;
  /** Code du type de document (380 : facture, 381 : avoir). */
  type: string;
  date: string;
  echeance: string;
  fournisseur: string;
  siren: string;
  client: string;
  clientSiren: string;
  ht: number;
  tva: number;
  ttc: number;
  /** Code de la monnaie de la facture (EUR, USD…) : c'est celle des trois montants. */
  devise: string;
  /** vente si le vendeur est la société, sinon achat (ou avoir reçu). */
  sens: 'vente' | 'achat' | 'avoir';
}

/**
 * Lit une facture électronique XML (UBL ou CII, le format de Factur-X).
 * Rend `null` si le fichier n'en est pas une ou n'a pas de montant TTC.
 *
 * @param siret SIRET de la société, pour savoir si c'est une vente ou un achat
 */
export function parseEInvoice(xmlText: string, siret: unknown): FactureElectronique | null {
  const top = parseXml(xmlText);
  if (!top) return null;
  // le document entier, racine comprise (comme `document.getElementsByTagNameNS`)
  const doc: XmlElement = { nom: '', local: '', attrs: {}, enfants: [top], contenu: [top] };
  const all = (n: string, root: XmlElement | null = doc): XmlElement[] => xmlTous(root, n);
  const one = (n: string, root: XmlElement | null = doc): XmlElement | null =>
    all(n, root)[0] || null;
  const tx = (e: XmlElement | null | undefined): string => (e ? xmlTexte(e).trim() : '');
  const within = (path: string[], root: XmlElement | null): XmlElement | null => {
    if (!root) return null;
    let cur = [root];
    for (const n of path) {
      cur = cur.flatMap((c) => c.enfants.filter((x) => x.local === n));
      if (!cur.length) return null;
    }
    return cur[0] ?? null;
  };
  const n = (v: string): number | null => {
    const x = parseFloat(v.replace(',', '.'));
    return isFinite(x) ? r2(x) : null;
  };
  const d8 = (valeur: string): string => {
    const v = valeur.trim();
    return /^\d{8}$/.test(v)
      ? v.slice(0, 4) + '-' + v.slice(4, 6) + '-' + v.slice(6, 8)
      : /^\d{4}-\d{2}-\d{2}/.test(v)
        ? v.slice(0, 10)
        : '';
  };
  const racine = top.local;
  let o: {
    format: 'CII' | 'UBL';
    numero: string;
    type: string;
    date: string;
    echeance: string;
    fournisseur: string;
    siren: string;
    client: string;
    clientSiren: string;
    ht: number | null;
    tva: number | null;
    ttc: number | null;
    devise: string;
  } | null = null;
  if (racine === 'CrossIndustryInvoice') {
    const sum = one('SpecifiedTradeSettlementHeaderMonetarySummation');
    const seller = one('SellerTradeParty');
    const buyer = one('BuyerTradeParty');
    const taxes = sum ? all('TaxTotalAmount', sum) : [];
    const cur = tx(one('InvoiceCurrencyCode')) || 'EUR';
    const tax = taxes.find((t) => !t.attrs.currencyID || t.attrs.currencyID === cur) || taxes[0];
    const echeance = one('DueDateDateTime');
    o = {
      format: 'CII',
      numero: tx(within(['ExchangedDocument', 'ID'], top)),
      type: tx(within(['ExchangedDocument', 'TypeCode'], top)),
      date: d8(tx(one('DateTimeString', one('IssueDateTime') || doc))),
      echeance: echeance ? d8(tx(one('DateTimeString', echeance))) : '',
      fournisseur: tx(within(['Name'], seller)),
      siren: tx(one('ID', one('SpecifiedLegalOrganization', seller || doc))),
      client: tx(within(['Name'], buyer)),
      clientSiren: tx(one('ID', one('SpecifiedLegalOrganization', buyer || doc))),
      ht: n(tx(one('TaxBasisTotalAmount', sum || doc))),
      tva: n(tx(tax)),
      ttc: n(tx(one('GrandTotalAmount', sum || doc))),
      devise: cur,
    };
  } else if (racine === 'Invoice' || racine === 'CreditNote') {
    const kid = (nom: string, r: XmlElement = top): XmlElement | null =>
      r.enfants.find((x) => x.local === nom) || null;
    const sup = within(['AccountingSupplierParty', 'Party'], top);
    const cus = within(['AccountingCustomerParty', 'Party'], top);
    const mon = kid('LegalMonetaryTotal');
    const cur = tx(kid('DocumentCurrencyCode')) || 'EUR';
    // La TVA peut être donnée une seconde fois, dans la monnaie de la comptabilité
    // (TaxCurrencyCode) : on lit celle de la monnaie de la facture, sinon la première.
    // Écart voulu avec la v1, qui lisait toujours la première.
    const taxes = top.enfants.filter((x) => x.local === 'TaxTotal');
    const taxT = taxes.find((t) => kid('TaxAmount', t)?.attrs.currencyID === cur) || taxes[0];
    const name = (pa: XmlElement | null): string =>
      pa
        ? tx(
            within(['PartyLegalEntity', 'RegistrationName'], pa) ||
              within(['PartyName', 'Name'], pa),
          )
        : '';
    o = {
      format: 'UBL',
      numero: tx(kid('ID')),
      type: racine === 'CreditNote' ? '381' : tx(kid('InvoiceTypeCode')),
      date: d8(tx(kid('IssueDate'))),
      echeance: d8(tx(kid('DueDate'))),
      fournisseur: name(sup),
      siren: sup ? tx(within(['PartyLegalEntity', 'CompanyID'], sup)) : '',
      client: name(cus),
      clientSiren: cus ? tx(within(['PartyLegalEntity', 'CompanyID'], cus)) : '',
      ht: mon ? n(tx(kid('TaxExclusiveAmount', mon))) : null,
      tva: taxT ? n(tx(kid('TaxAmount', taxT))) : null,
      // comme en v1 : seul le total TTC est lu (pas le « net à payer »)
      ttc: mon ? n(tx(kid('TaxInclusiveAmount', mon))) : null,
      devise: cur,
    };
  }
  if (!o || o.ttc == null) return null;
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  const me = String(siret || '')
    .replace(/\D/g, '')
    .slice(0, 9);
  const sir = (v: string): string => v.replace(/\D/g, '').slice(-9);
  let sens: FactureElectronique['sens'] = me && sir(o.siren) === me ? 'vente' : 'achat';
  if (o.type === '381') sens = sens === 'vente' ? 'vente' : 'avoir';
  const tva = o.tva == null ? (o.ht != null ? r2(o.ttc - o.ht) : 0) : o.tva;
  const ht = o.ht == null ? r2(o.ttc - tva) : o.ht;
  return { ...o, ht, tva, ttc: o.ttc, sens };
}

/**
 * Cherche une facture électronique cachée dans un PDF (Factur-X) : XML en
 * clair, sinon dans les 300 premiers blocs compressés.
 *
 * @param decompresser décompresse un bloc « deflate » (rend `null` s'il n'y arrive pas)
 */
export async function rawPdfXml(
  octets: Uint8Array,
  decompresser: (bloc: Uint8Array) => Promise<Uint8Array | null>,
): Promise<string | null> {
  const s = decodeur('latin1').decode(octets);
  const isX = (t: string): boolean =>
    /CrossIndustryInvoice|urn:oasis:names:specification:ubl:schema:xsd:(Invoice|CreditNote)/.test(
      t,
    );
  if (isX(s)) {
    const m = s.match(/<\?xml[\s\S]*?<\/(?:\w+:)?(?:CrossIndustryInvoice|Invoice|CreditNote)>/);
    if (m) {
      // un octet = un caractère dans cette lecture : on relit le même morceau en UTF-8,
      // pour garder les accents (la v1 les abîmait dans ce cas rare)
      const debut = m.index ?? 0;
      try {
        return decodeur('utf-8', { fatal: true }).decode(
          octets.subarray(debut, debut + m[0].length),
        );
      } catch {
        return m[0];
      }
    }
  }
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(s)) && n < 300) {
    n++;
    const st = m.index + m[0].length;
    const en = s.indexOf('endstream', st);
    if (en < 0) break;
    if (en - st > 4e6) continue;
    const hdr = s.slice(Math.max(0, m.index - 400), m.index);
    if (!/FlateDecode/.test(hdr)) continue;
    const out = await decompresser(octets.subarray(st, en));
    if (!out) continue;
    const t = decodeur('utf-8').decode(out);
    if (isX(t)) return t;
  }
  return null;
}

/** Ce que la lecture écrit dans la fiche d'un justificatif. */
export type LecturePiece = Partial<Omit<Piece, 'id'>>;

/**
 * La monnaie d'une facture électronique, si ce n'est pas l'euro (vide : elle
 * est en euros). Ses montants ne doivent alors pas entrer tels quels dans les
 * comptes. Ajouté par la v2 : la v1 les prenait pour des euros.
 */
export const autreMonnaie = (devise: string | null | undefined): string => {
  const code = String(devise || '')
    .trim()
    .toUpperCase()
    .slice(0, 10);
  return code === 'EUR' ? '' : code;
};

/**
 * Fiche d'un justificatif lu dans une facture électronique. Une facture dans
 * une autre monnaie que l'euro garde ses montants vides, à taper en euros :
 * aucun taux de change n'est deviné (écart voulu avec la v1).
 */
export const fromEInvoice = (e: FactureElectronique, how: string): LecturePiece => {
  const monnaie = autreMonnaie(e.devise);
  return {
    status: 'lue',
    err: '',
    sens: e.sens,
    fournisseur: String(e.sens === 'vente' ? e.client : e.fournisseur).slice(0, 80),
    numero: String(e.numero || '').slice(0, 40),
    date: e.date,
    echeance: e.echeance || '',
    ht: e.ht,
    tva: e.tva,
    ttc: e.ttc,
    description: 'Facture électronique ' + e.format,
    categorie: '',
    fiable: true,
    par: how,
    texte: (e.fournisseur + ' ' + e.client + ' ' + e.numero).toLowerCase(),
    montants: [e.ttc, e.ht].filter((v) => v != null),
    ...(monnaie
      ? {
          status: 'a_saisir',
          err: ERREUR_LECTURE.monnaie(monnaie, e.ttc),
          ht: null,
          tva: null,
          ttc: null,
          fiable: false,
          // un paiement de 1 200 € n'est pas celui d'une facture de 1 200 USD
          montants: [],
          devise: monnaie,
        }
      : {}),
  };
};

/** Comment un justificatif a été lu. */
export const LU_PAR = {
  xml: (format: string): string => 'facture électronique (XML ' + format + ')',
  facturX: 'Factur-X (XML dans le PDF)',
  pdf: 'lecture du PDF',
  scan: 'lecture du scan',
  photo: 'lecture de la photo',
  ia: 'IA (Claude)',
  saisie: 'toi',
} as const;

/** Messages quand la lecture n'aboutit pas. */
export const ERREUR_LECTURE = {
  xml: 'XML non reconnu (ni UBL, ni CII)',
  illisible: 'Texte illisible : tape le montant',
  sansMontant: 'Montant non trouvé : tape-le',
  ocr: (message: string): string => message + ' : tape le montant',
  ia: "Montant non trouvé par l'IA",
  /** @param ttc le total écrit sur la facture (`null` : inconnu) */
  monnaie: (monnaie: string, ttc: number | null): string =>
    `Facture en ${monnaie}${ttc == null ? '' : ` (${montantEnMonnaie(ttc, monnaie)} TTC)`} : tape HT, TVA et TTC en euros`,
} as const;

/**
 * Fiche d'un justificatif à partir du texte lu dans un PDF ou par l'OCR.
 *
 * @param how `LU_PAR.pdf`, `LU_PAR.scan` ou `LU_PAR.photo`
 */
export function pieceDepuisTexte(txt: string, how: string): LecturePiece {
  const data = txt.trim() ? regexRead(txt) : null;
  if (!data) return { status: 'a_saisir', err: ERREUR_LECTURE.illisible };
  const extra = {
    texte: txt.toLowerCase().replace(/\s+/g, ' ').slice(0, 4000),
    montants: data.montants || [],
  };
  if (data.ttc == null) {
    return {
      status: 'a_saisir',
      err: ERREUR_LECTURE.sansMontant,
      fournisseur: data.fournisseur,
      numero: data.numero,
      date: data.date,
      ttcGuess: data.guess ?? null,
      ...extra,
    };
  }
  const ttc = r2(num(data.ttc));
  const tva = r2(num(data.tva));
  const ht = data.ht == null ? r2(ttc - tva) : r2(num(data.ht));
  return {
    status: 'lue',
    err: '',
    sens: 'achat',
    fournisseur: String(data.fournisseur || '').slice(0, 80),
    numero: String(data.numero || '').slice(0, 40),
    date: data.date || '',
    ht,
    tva,
    ttc,
    description: '',
    categorie: '',
    fiable: false,
    par: how,
    ...extra,
  };
}

/** Réponse de l'IA à qui on a demandé de lire un document. */
export interface ReponseIa {
  sens?: string;
  fournisseur?: string;
  numero?: string;
  date?: string;
  ht?: unknown;
  tva?: unknown;
  ttc?: unknown;
  categorie?: string;
  /** haute, moyenne ou basse. */
  confiance?: string;
  /** Identifiant du paiement que l'IA a reconnu. */
  paiement_id?: string | null;
}

/** Fiche d'un justificatif à partir de la réponse de l'IA. */
export function pieceDepuisIa(o: ReponseIa): LecturePiece {
  const ttc = o.ttc != null ? r2(num(o.ttc)) : null;
  const tva = o.tva != null ? r2(num(o.tva)) : 0;
  return {
    status: ttc != null ? 'lue' : 'a_saisir',
    err: ttc != null ? '' : ERREUR_LECTURE.ia,
    sens: o.sens === 'vente' || o.sens === 'avoir' ? o.sens : 'achat',
    fournisseur: String(o.fournisseur || '').slice(0, 80),
    numero: String(o.numero || '').slice(0, 40),
    date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : '',
    ht: o.ht != null ? r2(num(o.ht)) : ttc != null ? r2(ttc - tva) : null,
    tva,
    ttc,
    categorie: o.categorie && Object.hasOwn(CATS, o.categorie) ? o.categorie : '',
    fiable: o.confiance === 'haute',
    par: LU_PAR.ia,
    iaPaiement: o.paiement_id || null,
    texte: String((o.fournisseur || '') + ' ' + (o.numero || '')).toLowerCase(),
    montants: ttc != null ? [ttc] : [],
  };
}

/** Vrai pour un fichier qu'on peut déposer comme justificatif (PDF, photo ou XML). */
export const estJustificatif = (type: string, nom: string): boolean =>
  /pdf|image|xml/.test(type) || /\.(pdf|jpe?g|png|webp|heic|xml)$/i.test(nom);

/** Type d'un fichier déposé, d'après ce que dit le navigateur ou son nom. */
export const mimeJustificatif = (type: string, nom: string): string =>
  type || (/\.xml$/i.test(nom) ? 'application/xml' : '');

export const estXml = (p: Pick<Piece, 'mime' | 'name'>): boolean =>
  /xml/i.test(p.mime || '') || /\.xml$/i.test(p.name ?? '');

export const estPdf = (p: Pick<Piece, 'mime' | 'name'>): boolean =>
  /pdf/i.test(p.mime || '') || /\.pdf$/i.test(p.name ?? '');
