/**
 * Une facture électronique reçue en XML, lue en entier pour être montrée :
 * vendeur, client, lignes, TVA, totaux et paiement. Ajouté par la v2 ; la v1
 * n'en lisait que les montants (`parseEInvoice`), et c'est toujours elle qui
 * sert à la comptabilité. Rien n'est recalculé ici : on montre ce qui est écrit.
 *
 * Les deux formats de la norme européenne EN 16931 sont lus : UBL (`Invoice`,
 * `CreditNote`) et CII (`CrossIndustryInvoice`, celui de Factur-X).
 */
import { parseXml, xmlTexte, type XmlElement } from './xml';

/** Le vendeur ou le client. */
export interface PartieFacture {
  nom: string;
  /** Rue, complément, code postal et ville, pays s'il n'est pas la France. */
  adresse: string[];
  /** SIREN ou SIRET. */
  siren: string;
  tva: string;
  /** Nom, téléphone, courriel. */
  contact: string[];
}

export interface LigneFactureLisible {
  numero: string;
  designation: string;
  /** Description, référence de l'article, remise de la ligne. */
  details: string[];
  quantite: number | null;
  unite: string;
  prix: number | null;
  taux: number | null;
  montant: number | null;
}

export interface TvaFactureLisible {
  taux: number | null;
  base: number | null;
  montant: number | null;
  /** Pourquoi la TVA n'est pas facturée. */
  motif: string;
}

export interface FactureLisible {
  format: 'UBL' | 'CII';
  /** Facture, Avoir, Facture d'acompte… */
  titre: string;
  numero: string;
  date: string;
  echeance: string;
  devise: string;
  vendeur: PartieFacture;
  client: PartieFacture;
  /** Commande, contrat, facture d'origine, période, livraison… */
  references: { libelle: string; valeur: string }[];
  lignes: LigneFactureLisible[];
  /** Lignes du fichier qui ne sont pas montrées (au-delà du maximum). */
  lignesEnPlus: number;
  /** Total des lignes, avant les remises et les frais. */
  totalLignes: number | null;
  /** Remises (négatives) et frais (positifs) sur toute la facture. */
  remises: { libelle: string; montant: number }[];
  tva: TvaFactureLisible[];
  totaux: { libelle: string; montant: number; fort?: boolean }[];
  /** Moyen de paiement, IBAN, conditions… */
  paiement: { libelle: string; valeur: string }[];
  notes: string[];
  /** Noms des fichiers joints dans le XML. */
  pieces: string[];
}

/** Au-delà, un fichier anormal ferait un document sans fin. */
const LIGNES_MAX = 2000;
const NOTES_MAX = 40;
const TEXTE_MAX = 4000;

/** Types de document, liste UNTDID 1001 reprise par la norme EN 16931 (champ BT-3). */
const TITRES: Readonly<Record<string, string>> = {
  '380': 'Facture',
  '381': 'Avoir',
  '384': 'Facture rectificative',
  '386': "Facture d'acompte",
  '389': 'Facture (autofacturation)',
};

/** Moyens de paiement, liste UNTDID 4461 (champ BT-81). */
const MOYENS: Readonly<Record<string, string>> = {
  '10': 'Espèces',
  '20': 'Chèque',
  '30': 'Virement',
  '42': 'Virement',
  '48': 'Carte bancaire',
  '49': 'Prélèvement',
  '54': 'Carte de crédit',
  '55': 'Carte de débit',
  '58': 'Virement SEPA',
  '59': 'Prélèvement SEPA',
};

/** Unités, recommandations 20 et 21 de la CEE-ONU (champ BT-130). Une unité inconnue garde son code. */
const UNITES: Readonly<Record<string, string>> = {
  C62: '',
  H87: '',
  EA: '',
  XPP: '',
  LS: 'forfait',
  HUR: 'h',
  MIN: 'min',
  DAY: 'j',
  WEE: 'sem.',
  MON: 'mois',
  ANN: 'an',
  KGM: 'kg',
  GRM: 'g',
  TNE: 't',
  LTR: 'l',
  MTR: 'm',
  KMT: 'km',
  MTK: 'm²',
  MTQ: 'm³',
  KWH: 'kWh',
};

/** Catégories de TVA, liste UNTDID 5305 (champ BT-118), quand la facture n'explique pas elle-même. */
const SANS_TVA: Readonly<Record<string, string>> = {
  Z: 'Taux zéro',
  E: 'Exonéré de TVA',
  AE: 'Autoliquidation : TVA due par le client',
  K: 'Livraison dans un autre pays de l’Union européenne',
  G: 'Exportation hors de l’Union européenne',
  O: 'Hors du champ de la TVA',
};

// ───────────── Lire le XML ─────────────

/** Les enfants qui suivent ce chemin (noms sans préfixe). */
function tous(e: XmlElement | null | undefined, ...chemin: string[]): XmlElement[] {
  let L = e ? [e] : [];
  for (const nom of chemin) L = L.flatMap((x) => x.enfants.filter((y) => y.local === nom));
  return L;
}
const un = (e: XmlElement | null | undefined, ...chemin: string[]): XmlElement | undefined =>
  tous(e, ...chemin)[0];

const propre = (t: string): string =>
  t
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, TEXTE_MAX);
const lire = (e: XmlElement | null | undefined, ...chemin: string[]): string =>
  propre(xmlTexte(un(e, ...chemin)));

/** Un nombre écrit à la façon du XML (`1234.50`) ; `null` s'il n'y en a pas. */
function nombre(t: string): number | null {
  const x = /^[+-]?\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN;
  return Number.isFinite(x) ? x : null;
}

/** `20260312` ou `2026-03-12` → `2026-03-12`. */
function jour(t: string): string {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

const paire = (libelle: string, valeur: string): { libelle: string; valeur: string }[] =>
  valeur ? [{ libelle, valeur }] : [];
const somme = (
  libelle: string,
  montant: number | null,
  fort = false,
): { libelle: string; montant: number; fort?: boolean }[] =>
  montant == null ? [] : [{ libelle, montant, ...(fort ? { fort } : {}) }];

/** Un total sans intérêt quand il vaut zéro (remises, acompte, arrondi…). */
const siUtile = (n: number | null): number | null => (n ? n : null);

const pays = (code: string): string => (code && code.toUpperCase() !== 'FR' ? code : '');
const unite = (code: string): string => UNITES[code] ?? code;
const francais = (iso: string): string => iso.split('-').reverse().join('/');
const periode = (debut: string, fin: string): string =>
  debut && fin ? `du ${francais(debut)} au ${francais(fin)}` : francais(debut || fin);

function motifTva(motif: string, categorie: string, taux: number | null): string {
  return motif || (taux ? '' : (SANS_TVA[categorie] ?? ''));
}

/** Une remise (ou des frais) : son nom et son montant signé. */
function remise(
  frais: boolean,
  motif: string,
  montant: number | null,
): { libelle: string; montant: number }[] {
  if (!montant) return [];
  return [{ libelle: motif || (frais ? 'Frais' : 'Remise'), montant: frais ? montant : -montant }];
}

/** Le détail d'une ligne : sans répéter ce que la désignation dit déjà. */
const details = (designation: string, L: readonly string[]): string[] => [
  ...new Set(L.filter((t) => t && t !== designation)),
];

/** Le prix d'une unité, quand il est donné pour plusieurs (« 12 € les 100 »). */
const prixUnitaire = (prix: number | null, pour: number | null): number | null =>
  prix != null && pour ? prix / pour : prix;

// ───────────── UBL ─────────────

function partieUbl(p: XmlElement | undefined): PartieFacture {
  const a = un(p, 'PostalAddress');
  return {
    nom: lire(p, 'PartyLegalEntity', 'RegistrationName') || lire(p, 'PartyName', 'Name'),
    adresse: [
      lire(a, 'StreetName'),
      lire(a, 'AdditionalStreetName'),
      lire(a, 'AddressLine', 'Line'),
      [lire(a, 'PostalZone'), lire(a, 'CityName')].filter(Boolean).join(' '),
      pays(lire(a, 'Country', 'IdentificationCode')),
    ].filter(Boolean),
    siren: lire(p, 'PartyLegalEntity', 'CompanyID'),
    tva: lire(p, 'PartyTaxScheme', 'CompanyID'),
    contact: [
      lire(p, 'Contact', 'Name'),
      lire(p, 'Contact', 'Telephone'),
      lire(p, 'Contact', 'ElectronicMail'),
    ].filter(Boolean),
  };
}

function lireUbl(top: XmlElement): FactureLisible {
  const avoir = top.local === 'CreditNote';
  const type = avoir ? lire(top, 'CreditNoteTypeCode') || '381' : lire(top, 'InvoiceTypeCode');
  const total = un(top, 'LegalMonetaryTotal');
  const devise = lire(top, 'DocumentCurrencyCode') || 'EUR';
  // la TVA peut être donnée une seconde fois, dans une autre monnaie
  const taxes = tous(top, 'TaxTotal');
  const taxe =
    taxes.find((t) => (un(t, 'TaxAmount')?.attrs.currencyID ?? devise) === devise) ?? taxes[0];
  const lignes = tous(top, avoir ? 'CreditNoteLine' : 'InvoiceLine');
  const moyen = un(top, 'PaymentMeans');
  const compte = un(moyen, 'PayeeFinancialAccount');
  const n = (e: XmlElement | undefined, ...chemin: string[]): number | null =>
    nombre(lire(e, ...chemin));
  return {
    format: 'UBL',
    titre: TITRES[type] ?? (avoir ? 'Avoir' : 'Facture'),
    numero: lire(top, 'ID'),
    date: jour(lire(top, 'IssueDate')),
    echeance: jour(lire(top, 'DueDate') || lire(moyen, 'PaymentDueDate')),
    devise,
    vendeur: partieUbl(un(top, 'AccountingSupplierParty', 'Party')),
    client: partieUbl(un(top, 'AccountingCustomerParty', 'Party')),
    references: [
      ...paire('Référence du client', lire(top, 'BuyerReference')),
      ...paire('Commande', lire(top, 'OrderReference', 'ID')),
      ...paire('Contrat', lire(top, 'ContractDocumentReference', 'ID')),
      ...paire(
        "Facture d'origine",
        tous(top, 'BillingReference', 'InvoiceDocumentReference')
          .map((e) => lire(e, 'ID'))
          .filter(Boolean)
          .join(', '),
      ),
      ...paire(
        'Période',
        periode(
          jour(lire(top, 'InvoicePeriod', 'StartDate')),
          jour(lire(top, 'InvoicePeriod', 'EndDate')),
        ),
      ),
      ...paire('Livraison', francais(jour(lire(top, 'Delivery', 'ActualDeliveryDate')))),
    ],
    lignes: lignes.slice(0, LIGNES_MAX).map((l): LigneFactureLisible => {
      const quantite = un(l, avoir ? 'CreditedQuantity' : 'InvoicedQuantity');
      const designation = lire(l, 'Item', 'Name') || lire(l, 'Item', 'Description');
      const reference = lire(l, 'Item', 'SellersItemIdentification', 'ID');
      return {
        numero: lire(l, 'ID'),
        designation,
        details: details(designation, [
          reference && 'Réf. ' + reference,
          lire(l, 'Item', 'Description'),
          lire(l, 'Note'),
        ]),
        quantite: nombre(propre(xmlTexte(quantite))),
        unite: unite(quantite?.attrs.unitCode ?? ''),
        prix: prixUnitaire(n(l, 'Price', 'PriceAmount'), n(l, 'Price', 'BaseQuantity')),
        taux: n(l, 'Item', 'ClassifiedTaxCategory', 'Percent'),
        montant: n(l, 'LineExtensionAmount'),
      };
    }),
    lignesEnPlus: Math.max(0, lignes.length - LIGNES_MAX),
    totalLignes: n(total, 'LineExtensionAmount'),
    remises: tous(top, 'AllowanceCharge').flatMap((r) =>
      remise(
        lire(r, 'ChargeIndicator') === 'true',
        lire(r, 'AllowanceChargeReason'),
        n(r, 'Amount'),
      ),
    ),
    tva: tous(taxe, 'TaxSubtotal').map((s) => {
      const taux = n(s, 'TaxCategory', 'Percent') ?? n(s, 'Percent');
      return {
        taux,
        base: n(s, 'TaxableAmount'),
        montant: n(s, 'TaxAmount'),
        motif: motifTva(
          lire(s, 'TaxCategory', 'TaxExemptionReason'),
          lire(s, 'TaxCategory', 'ID'),
          taux,
        ),
      };
    }),
    totaux: [
      ...somme('Total HT', n(total, 'TaxExclusiveAmount')),
      ...somme('Total TVA', n(taxe, 'TaxAmount')),
      ...somme('Total TTC', n(total, 'TaxInclusiveAmount'), true),
      ...somme('Déjà payé', siUtile(n(total, 'PrepaidAmount'))),
      ...somme('Arrondi', siUtile(n(total, 'PayableRoundingAmount'))),
      ...somme('Net à payer', n(total, 'PayableAmount'), true),
    ],
    paiement: [
      ...paire('Moyen de paiement', MOYENS[lire(moyen, 'PaymentMeansCode')] ?? ''),
      ...paire('Référence à indiquer', lire(moyen, 'PaymentID')),
      ...paire('Titulaire', lire(compte, 'Name')),
      ...paire('IBAN', lire(compte, 'ID')),
      ...paire('BIC', lire(compte, 'FinancialInstitutionBranch', 'ID')),
      ...paire('Conditions', lire(top, 'PaymentTerms', 'Note')),
    ],
    notes: tous(top, 'Note')
      .slice(0, NOTES_MAX)
      .map((e) => propre(xmlTexte(e)))
      .filter(Boolean),
    pieces: tous(top, 'AdditionalDocumentReference').flatMap((r) => {
      const f = un(r, 'Attachment', 'EmbeddedDocumentBinaryObject');
      return f ? [propre(f.attrs.filename ?? '') || lire(r, 'ID') || 'fichier joint'] : [];
    }),
  };
}

// ───────────── CII ─────────────

function partieCii(p: XmlElement | undefined): PartieFacture {
  const a = un(p, 'PostalTradeAddress');
  const contact = un(p, 'DefinedTradeContact');
  const fiscal = tous(p, 'SpecifiedTaxRegistration').map((e) => un(e, 'ID'));
  return {
    nom: lire(p, 'Name'),
    adresse: [
      lire(a, 'LineOne'),
      lire(a, 'LineTwo'),
      lire(a, 'LineThree'),
      [lire(a, 'PostcodeCode'), lire(a, 'CityName')].filter(Boolean).join(' '),
      pays(lire(a, 'CountryID')),
    ].filter(Boolean),
    siren: lire(p, 'SpecifiedLegalOrganization', 'ID'),
    tva: propre(xmlTexte(fiscal.find((e) => e?.attrs.schemeID === 'VA'))),
    contact: [
      lire(contact, 'PersonName') || lire(contact, 'DepartmentName'),
      lire(contact, 'TelephoneUniversalCommunication', 'CompleteNumber'),
      lire(contact, 'EmailURIUniversalCommunication', 'URIID'),
    ].filter(Boolean),
  };
}

function lireCii(top: XmlElement): FactureLisible {
  const doc = un(top, 'ExchangedDocument');
  const vente = un(top, 'SupplyChainTradeTransaction');
  const accord = un(vente, 'ApplicableHeaderTradeAgreement');
  const livraison = un(vente, 'ApplicableHeaderTradeDelivery');
  const reglement = un(vente, 'ApplicableHeaderTradeSettlement');
  const total = un(reglement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const devise = lire(reglement, 'InvoiceCurrencyCode') || 'EUR';
  const taxes = tous(total, 'TaxTotalAmount');
  const taxe = taxes.find((t) => (t.attrs.currencyID ?? devise) === devise) ?? taxes[0];
  const lignes = tous(vente, 'IncludedSupplyChainTradeLineItem');
  const moyen = un(reglement, 'SpecifiedTradeSettlementPaymentMeans');
  const n = (e: XmlElement | undefined, ...chemin: string[]): number | null =>
    nombre(lire(e, ...chemin));
  const date = (e: XmlElement | undefined, ...chemin: string[]): string =>
    jour(lire(e, ...chemin, 'DateTimeString'));
  return {
    format: 'CII',
    titre: TITRES[lire(doc, 'TypeCode')] ?? 'Facture',
    numero: lire(doc, 'ID'),
    date: date(doc, 'IssueDateTime'),
    echeance: date(reglement, 'SpecifiedTradePaymentTerms', 'DueDateDateTime'),
    devise,
    vendeur: partieCii(un(accord, 'SellerTradeParty')),
    client: partieCii(un(accord, 'BuyerTradeParty')),
    references: [
      ...paire('Référence du client', lire(accord, 'BuyerReference')),
      ...paire('Commande', lire(accord, 'BuyerOrderReferencedDocument', 'IssuerAssignedID')),
      ...paire('Contrat', lire(accord, 'ContractReferencedDocument', 'IssuerAssignedID')),
      ...paire(
        "Facture d'origine",
        tous(reglement, 'InvoiceReferencedDocument')
          .map((e) => lire(e, 'IssuerAssignedID'))
          .filter(Boolean)
          .join(', '),
      ),
      ...paire(
        'Période',
        periode(
          date(reglement, 'BillingSpecifiedPeriod', 'StartDateTime'),
          date(reglement, 'BillingSpecifiedPeriod', 'EndDateTime'),
        ),
      ),
      ...paire(
        'Livraison',
        francais(date(livraison, 'ActualDeliverySupplyChainEvent', 'OccurrenceDateTime')),
      ),
    ],
    lignes: lignes.slice(0, LIGNES_MAX).map((l): LigneFactureLisible => {
      const produit = un(l, 'SpecifiedTradeProduct');
      const quantite = un(l, 'SpecifiedLineTradeDelivery', 'BilledQuantity');
      const prix = un(l, 'SpecifiedLineTradeAgreement', 'NetPriceProductTradePrice');
      const r = un(l, 'SpecifiedLineTradeSettlement');
      const designation = lire(produit, 'Name') || lire(produit, 'Description');
      const reference = lire(produit, 'SellerAssignedID');
      return {
        numero: lire(l, 'AssociatedDocumentLineDocument', 'LineID'),
        designation,
        details: details(designation, [
          reference && 'Réf. ' + reference,
          lire(produit, 'Description'),
          lire(l, 'AssociatedDocumentLineDocument', 'IncludedNote', 'Content'),
        ]),
        quantite: nombre(propre(xmlTexte(quantite))),
        unite: unite(quantite?.attrs.unitCode ?? ''),
        prix: prixUnitaire(n(prix, 'ChargeAmount'), n(prix, 'BasisQuantity')),
        taux: n(r, 'ApplicableTradeTax', 'RateApplicablePercent'),
        montant: n(r, 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount'),
      };
    }),
    lignesEnPlus: Math.max(0, lignes.length - LIGNES_MAX),
    totalLignes: n(total, 'LineTotalAmount'),
    remises: tous(reglement, 'SpecifiedTradeAllowanceCharge').flatMap((r) =>
      remise(
        lire(r, 'ChargeIndicator', 'Indicator') === 'true',
        lire(r, 'Reason'),
        n(r, 'ActualAmount'),
      ),
    ),
    tva: tous(reglement, 'ApplicableTradeTax').map((t) => {
      const taux = n(t, 'RateApplicablePercent');
      return {
        taux,
        base: n(t, 'BasisAmount'),
        montant: n(t, 'CalculatedAmount'),
        motif: motifTva(lire(t, 'ExemptionReason'), lire(t, 'CategoryCode'), taux),
      };
    }),
    totaux: [
      ...somme('Total HT', n(total, 'TaxBasisTotalAmount')),
      ...somme('Total TVA', taxe ? nombre(propre(xmlTexte(taxe))) : null),
      ...somme('Total TTC', n(total, 'GrandTotalAmount'), true),
      ...somme('Déjà payé', siUtile(n(total, 'TotalPrepaidAmount'))),
      ...somme('Arrondi', siUtile(n(total, 'RoundingAmount'))),
      ...somme('Net à payer', n(total, 'DuePayableAmount'), true),
    ],
    paiement: [
      ...paire('Moyen de paiement', MOYENS[lire(moyen, 'TypeCode')] ?? lire(moyen, 'Information')),
      ...paire('Référence à indiquer', lire(reglement, 'PaymentReference')),
      ...paire('Titulaire', lire(moyen, 'PayeePartyCreditorFinancialAccount', 'AccountName')),
      ...paire('IBAN', lire(moyen, 'PayeePartyCreditorFinancialAccount', 'IBANID')),
      ...paire('BIC', lire(moyen, 'PayeeSpecifiedCreditorFinancialInstitution', 'BICID')),
      ...paire('Conditions', lire(reglement, 'SpecifiedTradePaymentTerms', 'Description')),
    ],
    notes: tous(doc, 'IncludedNote', 'Content')
      .slice(0, NOTES_MAX)
      .map((e) => propre(xmlTexte(e)))
      .filter(Boolean),
    pieces: tous(accord, 'AdditionalReferencedDocument').flatMap((r) => {
      const f = un(r, 'AttachmentBinaryObject');
      return f
        ? [propre(f.attrs.filename ?? '') || lire(r, 'IssuerAssignedID') || 'fichier joint']
        : [];
    }),
  };
}

/** Lit une facture électronique pour la montrer ; `null` si ce fichier n'en est pas une. */
export function lireFactureXml(xml: string): FactureLisible | null {
  const top = parseXml(xml);
  if (top?.local === 'CrossIndustryInvoice') return lireCii(top);
  if (top?.local === 'Invoice' || top?.local === 'CreditNote') {
    // un fichier « Invoice » qui n'est pas de l'UBL n'a ni total ni vendeur
    return un(top, 'LegalMonetaryTotal') || un(top, 'AccountingSupplierParty')
      ? lireUbl(top)
      : null;
  }
  return null;
}
