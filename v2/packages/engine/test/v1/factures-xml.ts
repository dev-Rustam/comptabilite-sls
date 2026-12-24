/**
 * Factures électroniques d'essai (UBL et CII, le format de Factur-X).
 * Tout y est inventé : noms, numéros SIREN, montants.
 */

export interface DonneesFacture {
  numero?: string;
  /** 380 : facture, 381 : avoir. */
  type?: string;
  date?: string;
  echeance?: string;
  vendeur?: string;
  vendeurId?: string;
  acheteur?: string;
  acheteurId?: string;
  ht?: string;
  tva?: string;
  ttc?: string;
  devise?: string;
}

const balise = (nom: string, valeur: string | undefined, attributs = ''): string =>
  valeur === undefined ? '' : `<${nom}${attributs}>${valeur}</${nom}>`;

/** Une facture CII. `p` est le préfixe des éléments (`ram:` ou rien). */
export function cii(
  f: DonneesFacture,
  options: {
    /** Sans préfixes : tout est dans l'espace de noms par défaut. */
    sansPrefixe?: boolean;
    /** Une seconde TVA, dans une autre monnaie, placée avant la bonne. */
    tvaAutreMonnaie?: string;
    sansEntete?: boolean;
  } = {},
): string {
  const r = options.sansPrefixe ? '' : 'rsm:';
  const a = options.sansPrefixe ? '' : 'ram:';
  const u = options.sansPrefixe ? '' : 'udt:';
  const espaces = options.sansPrefixe
    ? ' xmlns="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"'
    : ' xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"';
  const jour = (v: string | undefined): string =>
    v === undefined ? '' : `<${u}DateTimeString format="102">${v}</${u}DateTimeString>`;
  const partie = (nom: string, raison: string | undefined, id: string | undefined): string =>
    raison === undefined && id === undefined
      ? ''
      : `<${a}${nom}>
        ${balise(a + 'Name', raison)}
        ${id === undefined ? '' : `<${a}SpecifiedLegalOrganization>${balise(a + 'ID', id, ' schemeID="0002"')}</${a}SpecifiedLegalOrganization>`}
        <${a}PostalTradeAddress><${a}CountryID>FR</${a}CountryID></${a}PostalTradeAddress>
      </${a}${nom}>`;
  return `${options.sansEntete ? '' : '<?xml version="1.0" encoding="UTF-8"?>\n'}<${r}CrossIndustryInvoice${espaces}>
  <!-- facture d'essai, données inventées -->
  <${r}ExchangedDocumentContext><${a}GuidelineSpecifiedDocumentContextParameter><${a}ID>urn:factur-x.eu:1p0:basicwl</${a}ID></${a}GuidelineSpecifiedDocumentContextParameter></${r}ExchangedDocumentContext>
  <${r}ExchangedDocument>
    ${balise(a + 'ID', f.numero)}
    ${balise(a + 'TypeCode', f.type)}
    ${f.date === undefined ? '' : `<${a}IssueDateTime>${jour(f.date)}</${a}IssueDateTime>`}
  </${r}ExchangedDocument>
  <${r}SupplyChainTradeTransaction>
    <${a}ApplicableHeaderTradeAgreement>
      ${partie('SellerTradeParty', f.vendeur, f.vendeurId)}
      ${partie('BuyerTradeParty', f.acheteur, f.acheteurId)}
    </${a}ApplicableHeaderTradeAgreement>
    <${a}ApplicableHeaderTradeDelivery/>
    <${a}ApplicableHeaderTradeSettlement>
      ${balise(a + 'InvoiceCurrencyCode', f.devise)}
      ${f.echeance === undefined ? '' : `<${a}SpecifiedTradePaymentTerms><${a}DueDateDateTime>${jour(f.echeance)}</${a}DueDateDateTime></${a}SpecifiedTradePaymentTerms>`}
      <${a}SpecifiedTradeSettlementHeaderMonetarySummation>
        ${balise(a + 'LineTotalAmount', f.ht)}
        ${balise(a + 'TaxBasisTotalAmount', f.ht)}
        ${balise(a + 'TaxTotalAmount', options.tvaAutreMonnaie, ' currencyID="USD"')}
        ${balise(a + 'TaxTotalAmount', f.tva, ` currencyID='${f.devise ?? 'EUR'}'`)}
        ${balise(a + 'GrandTotalAmount', f.ttc)}
        ${balise(a + 'DuePayableAmount', f.ttc)}
      </${a}SpecifiedTradeSettlementHeaderMonetarySummation>
    </${a}ApplicableHeaderTradeSettlement>
  </${r}SupplyChainTradeTransaction>
</${r}CrossIndustryInvoice>`;
}

/** Une facture ou un avoir UBL. */
export function ubl(
  f: DonneesFacture,
  options: {
    racine?: 'Invoice' | 'CreditNote';
    /** Le nom légal manque : seul le nom d'usage est donné. */
    nomUsage?: boolean;
    /** Seul le « net à payer » est donné, pas le total TTC. */
    seulementNetAPayer?: boolean;
    /** Monnaie de la comptabilité, si ce n'est pas celle de la facture (TaxCurrencyCode). */
    monnaieCompta?: string;
    /** Les TVA à écrire, dans l'ordre, à la place de `f.tva` : montant et monnaie. */
    tvas?: [montant: string, monnaie: string][];
  } = {},
): string {
  const racine = options.racine ?? 'Invoice';
  const monnaie = ` currencyID="${f.devise ?? 'EUR'}"`;
  const taxe = (montant: string, attribut: string): string =>
    `<cac:TaxTotal>${balise('cbc:TaxAmount', montant, attribut)}<cac:TaxSubtotal>${balise('cbc:TaxAmount', '0.01', attribut)}</cac:TaxSubtotal></cac:TaxTotal>`;
  const partie = (nom: string, raison: string | undefined, id: string | undefined): string =>
    raison === undefined && id === undefined
      ? ''
      : `<cac:${nom}><cac:Party>
      ${raison === undefined ? '' : `<cac:PartyName><cbc:Name>${raison}${options.nomUsage ? '' : ' (enseigne)'}</cbc:Name></cac:PartyName>`}
      <cac:PartyLegalEntity>${options.nomUsage ? '' : balise('cbc:RegistrationName', raison)}${balise('cbc:CompanyID', id)}</cac:PartyLegalEntity>
    </cac:Party></cac:${nom}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<${racine} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${racine}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID>
  ${balise('cbc:ID', f.numero)}
  ${balise('cbc:IssueDate', f.date)}
  ${balise('cbc:DueDate', f.echeance)}
  ${racine === 'Invoice' ? balise('cbc:InvoiceTypeCode', f.type) : balise('cbc:CreditNoteTypeCode', f.type)}
  ${balise('cbc:DocumentCurrencyCode', f.devise)}
  ${balise('cbc:TaxCurrencyCode', options.monnaieCompta)}
  ${partie('AccountingSupplierParty', f.vendeur, f.vendeurId)}
  ${partie('AccountingCustomerParty', f.acheteur, f.acheteurId)}
  ${options.tvas ? options.tvas.map(([m, c]) => taxe(m, ` currencyID="${c}"`)).join('\n  ') : f.tva === undefined ? '' : taxe(f.tva, monnaie)}
  <cac:LegalMonetaryTotal>
    ${balise('cbc:LineExtensionAmount', f.ht, monnaie)}
    ${balise('cbc:TaxExclusiveAmount', f.ht, monnaie)}
    ${options.seulementNetAPayer ? '' : balise('cbc:TaxInclusiveAmount', f.ttc, monnaie)}
    ${balise('cbc:PayableAmount', f.ttc, monnaie)}
  </cac:LegalMonetaryTotal>
  <cac:${racine}Line><cbc:ID>1</cbc:ID><cac:Item><cbc:Name>Article inventé</cbc:Name></cac:Item></cac:${racine}Line>
</${racine}>`;
}

/** SIRET de la société des essais : inventé. */
export const SIRET_SOCIETE = '000 000 026 00013';
const NOUS = '000000026';

/** Jeu de factures électroniques : valides, incomplètes ou illisibles. */
export const FACTURES_XML: { nom: string; xml: string }[] = [
  {
    nom: 'CII reçue, avec échéance',
    xml: cii({
      numero: 'FA-2026-0042',
      type: '380',
      date: '20260312',
      echeance: '20260411',
      vendeur: 'Quincaillerie Dupré &amp; Fils',
      vendeurId: '000000018',
      acheteur: 'Société Fictive 1',
      acheteurId: NOUS + '00013',
      ht: '100.00',
      tva: '20.00',
      ttc: '120.00',
      devise: 'EUR',
    }),
  },
  {
    nom: 'CII émise par la société (vente)',
    xml: cii({
      numero: 'F-17',
      type: '380',
      date: '2026-01-31',
      vendeur: 'Société Fictive 1',
      vendeurId: NOUS + '00013',
      acheteur: 'Client Inventé SAS',
      acheteurId: '000000034',
      ht: '1250,50',
      tva: '250,10',
      ttc: '1500,60',
      devise: 'EUR',
    }),
  },
  {
    nom: 'CII avoir reçu',
    xml: cii({
      numero: 'AV-3',
      type: '381',
      date: '20260215',
      vendeur: 'Garage Tournesol',
      vendeurId: '000000042',
      ht: '50.00',
      tva: '10.00',
      ttc: '60.00',
    }),
  },
  {
    nom: 'CII avoir émis par la société',
    xml: cii({
      numero: 'AV-4',
      type: '381',
      date: '20260216',
      vendeur: 'Société Fictive 1',
      vendeurId: NOUS,
      acheteur: 'Client Inventé SAS',
      ht: '10.00',
      tva: '2.00',
      ttc: '12.00',
    }),
  },
  {
    nom: 'CII sans préfixes, TVA dans deux monnaies',
    xml: cii(
      {
        numero: 'INV/2026/7',
        type: '380',
        date: '20260301',
        vendeur: '<![CDATA[Atelier <Bois> & Fer]]>',
        acheteur: 'Société Fictive 1',
        ht: '200.00',
        tva: '40.00',
        ttc: '240.00',
        devise: 'EUR',
      },
      { sansPrefixe: true, tvaAutreMonnaie: '43.21' },
    ),
  },
  {
    nom: 'CII sans TVA ni HT',
    xml: cii({
      numero: 'T-1',
      date: '20260401',
      vendeur: 'Micro Entreprise Inventée',
      ttc: '85.00',
    }),
  },
  {
    nom: 'CII sans vendeur : le numéro de l’acheteur est pris pour celui du vendeur',
    xml: cii({
      numero: 'T-2',
      date: '20260402',
      acheteur: 'Société Fictive 1',
      acheteurId: NOUS + '00013',
      ht: '10.00',
      ttc: '12.00',
    }),
  },
  {
    nom: 'CII sans total TTC',
    xml: cii({ numero: 'T-3', date: '20260403', vendeur: 'Sans Total', ht: '10.00', tva: '2.00' }),
  },
  {
    nom: 'CII avec date illisible et montant illisible',
    xml: cii({
      numero: 'T-4',
      date: '12/03/2026',
      vendeur: 'Dates Bizarres',
      ht: 'dix',
      tva: '2.004',
      ttc: '12.005',
    }),
  },
  {
    nom: 'CII sans déclaration XML',
    xml: cii(
      {
        numero: 'T-5',
        date: '20260505',
        vendeur: 'Sans Entête',
        ht: '1.00',
        tva: '0.20',
        ttc: '1.20',
      },
      { sansEntete: true },
    ),
  },
  {
    nom: 'UBL reçue',
    xml: ubl({
      numero: 'F-2026-17',
      type: '380',
      date: '2026-02-03',
      echeance: '2026-03-05',
      vendeur: 'Garage Tournesol SARL',
      vendeurId: 'FR 000 000 042',
      acheteur: 'Société Fictive 1',
      acheteurId: NOUS,
      ht: '208.33',
      tva: '41.67',
      ttc: '250.00',
      devise: 'EUR',
    }),
  },
  {
    nom: 'UBL émise par la société, nom d’usage seulement',
    xml: ubl(
      {
        numero: 'V-9',
        type: '380',
        date: '2026-04-10T08:00:00',
        vendeur: 'Société Fictive 1',
        vendeurId: NOUS + '00013',
        acheteur: 'Boulangerie des Lilas',
        acheteurId: '000000059',
        ht: '80.00',
        tva: '4.40',
        ttc: '84.40',
      },
      { nomUsage: true },
    ),
  },
  {
    nom: 'UBL avoir',
    xml: ubl(
      {
        numero: 'CN-5',
        type: '381',
        date: '2026-05-02',
        vendeur: 'Papeterie Inventée',
        vendeurId: '000000067',
        ht: '30.00',
        tva: '6.00',
        ttc: '36.00',
      },
      { racine: 'CreditNote' },
    ),
  },
  {
    nom: 'UBL sans TVA ni HT',
    xml: ubl({ numero: 'U-1', date: '2026-05-03', vendeur: 'Sans Détail', ttc: '99.90' }),
  },
  {
    nom: 'UBL sans TVA, avec HT',
    xml: ubl({ numero: 'U-2', date: '2026-05-04', vendeur: 'Sans TVA', ht: '90.00', ttc: '99.00' }),
  },
  {
    nom: 'UBL avec seulement le net à payer',
    xml: ubl(
      {
        numero: 'U-3',
        date: '2026-05-05',
        vendeur: 'Net À Payer',
        ht: '10.00',
        tva: '2.00',
        ttc: '12.00',
      },
      { seulementNetAPayer: true },
    ),
  },
  { nom: 'autre document XML', xml: '<?xml version="1.0"?><Commande><ID>1</ID></Commande>' },
  { nom: 'XML mal fermé', xml: '<Invoice><ID>1</ID>' },
  { nom: 'pas du XML', xml: 'Total TTC 120,00' },
  { nom: 'vide', xml: '' },
  {
    nom: 'espaces avant la déclaration XML',
    xml: '\n  ' + ubl({ numero: 'U-4', date: '2026-05-06', vendeur: 'Espaces Avant', ttc: '5.00' }),
  },
  {
    nom: 'préfixe non déclaré',
    xml: '<Invoice><cbc:ID>1</cbc:ID><LegalMonetaryTotal><TaxInclusiveAmount>5</TaxInclusiveAmount></LegalMonetaryTotal></Invoice>',
  },
  {
    nom: 'UBL minimal sans espace de noms',
    xml: '<Invoice><ID> U-5 </ID><IssueDate>2026-05-07</IssueDate><LegalMonetaryTotal><TaxInclusiveAmount> 5.555 </TaxInclusiveAmount></LegalMonetaryTotal></Invoice>',
  },
  {
    nom: 'UBL avec TVA dans deux monnaies, celle de la facture en premier',
    xml: ubl(
      {
        numero: 'U-6',
        type: '380',
        date: '2026-05-08',
        vendeur: 'Outillage Inventé GmbH',
        ht: '100.00',
        ttc: '120.00',
        devise: 'EUR',
      },
      {
        monnaieCompta: 'USD',
        tvas: [
          ['20.00', 'EUR'],
          ['23.45', 'USD'],
        ],
      },
    ),
  },
  {
    nom: 'UBL avec TVA dans deux monnaies, aucune n’est celle de la facture : la première',
    xml: ubl(
      {
        numero: 'U-7',
        type: '380',
        date: '2026-05-09',
        vendeur: 'Monnaies Mélangées',
        ht: '100.00',
        ttc: '120.00',
        devise: 'EUR',
      },
      {
        monnaieCompta: 'USD',
        tvas: [
          ['23.45', 'USD'],
          ['17.89', 'GBP'],
        ],
      },
    ),
  },
];

/**
 * Factures UBL dont la TVA est donnée d'abord dans une autre monnaie que celle de la
 * facture. À part des autres : la v1 lit alors la mauvaise TVA (`tvaV1`), la v2 la bonne.
 */
export const FACTURES_UBL_TVA_AUTRE_MONNAIE: {
  nom: string;
  xml: string;
  tva: number;
  ht: number;
  tvaV1: number;
  htV1: number;
}[] = [
  {
    nom: 'facture en euros, comptabilité du vendeur en dollars',
    xml: ubl(
      {
        numero: 'M-1',
        type: '380',
        date: '2026-06-01',
        echeance: '2026-07-01',
        vendeur: 'Outillage Inventé Inc.',
        acheteur: 'Société Fictive 1',
        acheteurId: NOUS,
        ht: '100.00',
        ttc: '120.00',
        devise: 'EUR',
      },
      {
        monnaieCompta: 'USD',
        tvas: [
          ['23.45', 'USD'],
          ['20.00', 'EUR'],
        ],
      },
    ),
    tva: 20,
    ht: 100,
    tvaV1: 23.45,
    htV1: 100,
  },
  {
    nom: 'facture en dollars émise par la société, comptabilité en euros',
    xml: ubl(
      {
        numero: 'M-2',
        type: '380',
        date: '2026-06-02',
        vendeur: 'Société Fictive 1',
        vendeurId: NOUS + '00013',
        acheteur: 'Client Inventé Inc.',
        ht: '1000.00',
        ttc: '1200.00',
        devise: 'USD',
      },
      {
        monnaieCompta: 'EUR',
        tvas: [
          ['170.55', 'EUR'],
          ['200.00', 'USD'],
        ],
      },
    ),
    tva: 200,
    ht: 1000,
    tvaV1: 170.55,
    htV1: 1000,
  },
  {
    nom: 'avoir en euros',
    xml: ubl(
      {
        numero: 'M-3',
        type: '381',
        date: '2026-06-03',
        vendeur: 'Papeterie Inventée',
        ht: '30.00',
        ttc: '36.00',
        devise: 'EUR',
      },
      {
        racine: 'CreditNote',
        monnaieCompta: 'GBP',
        tvas: [
          ['5.12', 'GBP'],
          ['6.00', 'EUR'],
        ],
      },
    ),
    tva: 6,
    ht: 30,
    tvaV1: 5.12,
    htV1: 30,
  },
  {
    nom: 'sans HT : il est déduit de la bonne TVA',
    xml: ubl(
      { numero: 'M-4', date: '2026-06-04', vendeur: 'Sans HT', ttc: '60.00', devise: 'EUR' },
      {
        monnaieCompta: 'USD',
        tvas: [
          ['11.70', 'USD'],
          ['10.00', 'EUR'],
        ],
      },
    ),
    tva: 10,
    ht: 50,
    tvaV1: 11.7,
    htV1: 48.3,
  },
  {
    nom: 'monnaie de la facture non précisée : l’euro',
    xml: ubl(
      { numero: 'M-5', date: '2026-06-05', vendeur: 'Sans Monnaie', ht: '10.00', ttc: '12.00' },
      {
        tvas: [
          ['2.34', 'USD'],
          ['2.00', 'EUR'],
        ],
      },
    ),
    tva: 2,
    ht: 10,
    tvaV1: 2.34,
    htV1: 10,
  },
];

/**
 * Factures dans une autre monnaie que l'euro. À part des autres : la v1
 * enregistre leurs montants comme des euros, la v2 les laisse à taper en euros.
 */
export const FACTURES_AUTRE_MONNAIE: {
  nom: string;
  xml: string;
  /** La monnaie notée par la v2, et le total écrit sur la facture. */
  monnaie: string;
  ht: number;
  tva: number;
  ttc: number;
  sens: 'achat' | 'vente' | 'avoir';
}[] = [
  {
    nom: 'UBL reçue, en dollars',
    xml: ubl({
      numero: 'USD-1',
      type: '380',
      date: '2026-06-10',
      echeance: '2026-07-10',
      vendeur: 'Outillage Inventé Inc.',
      acheteur: 'Société Fictive 1',
      acheteurId: NOUS,
      ht: '1000.00',
      tva: '200.00',
      ttc: '1200.00',
      devise: 'USD',
    }),
    monnaie: 'USD',
    ht: 1000,
    tva: 200,
    ttc: 1200,
    sens: 'achat',
  },
  {
    nom: 'CII reçue, en francs suisses, sans TVA',
    xml: cii({
      numero: 'CHF-1',
      type: '380',
      date: '20260611',
      vendeur: 'Horlogerie Inventée SA',
      acheteur: 'Société Fictive 1',
      acheteurId: NOUS,
      ht: '480.00',
      tva: '0.00',
      ttc: '480.00',
      devise: 'CHF',
    }),
    monnaie: 'CHF',
    ht: 480,
    tva: 0,
    ttc: 480,
    sens: 'achat',
  },
  {
    nom: 'avoir UBL reçu, en livres, code en minuscules',
    xml: ubl(
      {
        numero: 'GBP-1',
        type: '381',
        date: '2026-06-12',
        vendeur: 'Papeterie Inventée Ltd',
        ht: '30.00',
        tva: '6.00',
        ttc: '36.00',
        devise: 'gbp',
      },
      { racine: 'CreditNote' },
    ),
    monnaie: 'GBP',
    ht: 30,
    tva: 6,
    ttc: 36,
    sens: 'avoir',
  },
  {
    nom: 'UBL émise par la société, en dollars, TVA aussi donnée en euros',
    xml: ubl(
      {
        numero: 'USD-2',
        type: '380',
        date: '2026-06-13',
        echeance: '2026-07-13',
        vendeur: 'Société Fictive 1',
        vendeurId: NOUS,
        acheteur: 'Client Inventé Inc.',
        ht: '2000.00',
        ttc: '2400.00',
        devise: 'USD',
      },
      {
        monnaieCompta: 'EUR',
        tvas: [
          ['400.00', 'USD'],
          ['341.10', 'EUR'],
        ],
      },
    ),
    monnaie: 'USD',
    ht: 2000,
    tva: 400,
    ttc: 2400,
    sens: 'vente',
  },
  {
    nom: 'CII émise par la société, en dollars, sans TVA',
    xml: cii({
      numero: 'USD-3',
      type: '380',
      date: '20260614',
      vendeur: 'Société Fictive 1',
      vendeurId: NOUS,
      acheteur: 'Client Inventé Inc.',
      ht: '500.00',
      tva: '0.00',
      ttc: '500.00',
      devise: 'USD',
    }),
    monnaie: 'USD',
    ht: 500,
    tva: 0,
    ttc: 500,
    sens: 'vente',
  },
];
