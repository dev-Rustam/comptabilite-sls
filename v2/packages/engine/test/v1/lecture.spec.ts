import { deflateSync, inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PAGES_LUES,
  estJustificatif,
  fromEInvoice,
  messageRelues,
  mimeJustificatif,
  montantEnMonnaie,
  nouvellePiece,
  paiementApresLecture,
  parseEInvoice,
  parseXml,
  pieceDepuisIa,
  piecesARelire,
  rawPdfXml,
  readPiece,
  regexRead,
  numeroLu,
  numeroVraisemblable,
  texteDePage,
  xmlTexte,
  xmlTous,
  type Dossier,
  type FactureElectronique,
  type LecturePiece,
  type LectureTexte,
  type MorceauPdf,
  type OutilsLecture,
  type Piece,
  type ReponseIa,
  type XmlElement,
  dossierVide,
} from '../../src';
import { AUJOURDHUI, chargerV1, type V1 } from './charger';
import {
  FACTURES_AUTRE_MONNAIE,
  FACTURES_UBL_TVA_AUTRE_MONNAIE,
  FACTURES_XML,
  SIRET_SOCIETE,
  cii,
  ubl,
} from './factures-xml';
import { copieJson, hasard, jeuComplet } from './jeux';

/**
 * Même lecture que la v1, au centime près. Seule différence voulue : la v1
 * prend parfois un mot ou une date pour le numéro, la v2 jamais.
 */
function memeLecture(texte: string, v1: LectureTexte): void {
  const v2 = regexRead(texte);
  const attendu = numeroVraisemblable(v1.numero) ? v1.numero : v2.numero;
  expect(v2, texte).toEqual({ ...v1, numero: attendu });
  expect(v2.numero === '' || numeroVraisemblable(v2.numero), v2.numero).toBe(true);
}

/** Textes de factures et de tickets, inventés, tels qu'un PDF ou l'OCR les donne. */
const TEXTES: string[] = [
  `Quincaillerie Dupré
12 rue des Acacias
75000 Paris
SIRET 000 000 018 00011
Facture n° FA-2026-0042
Date : 12/03/2026
Désignation Quantité Prix
Visserie 10 4,50 45,00
Total HT 100,00 €
TVA 20 % 20,00 €
Total TTC 120,00 €`,
  `BOULANGERIE DES LILAS
Bienvenue
Ticket n°45879
05/04/26 12:31
2 Sandwich 9,80
1 Boisson 2,10
TVA 10% 1,08
Total 11,90
CB 11,90
Merci de votre visite`,
  `Garage Tournesol SARL Facture F-778
Date 03-02-2026
Base HT TVA TTC
208,33 41,67 250,00
Net à payer 250,00 €`,
  `Papeterie Inventée
Montant TVA Montant TTC
6,00 36,00
Total à payer : 36,00`,
  `Micro Entreprise Inventée
Facture #2026-07
le 01.04.2026
Prestation de conseil 850,00
TVA non applicable, art. 293 B du CGI
TVA 0,00
Total 850,00 €`,
  `Document sans montant
Bon de livraison
Date 02/01/2026`,
  `Total 1 234,56
Total 99,00`,
  `Fournisseur Étranger GmbH
Invoice INV-2026-001
Total EUR 1.234,56
dont TVA 205,76`,
  `Station Service Inventée
Taux TVA 20 %
Total TVA 8.33
Montant TTC 50.00
Carte bancaire 50.00`,
  `Hôtel du Phare
Facture N° 2026/118 Date 15/06/2026 Client Société Fictive
Nuitée 2 x 89,00
TVA 10 % 16,18
Sous-total 161,82
Montant dû 178,00 €`,
  `Librairie du Coin
TVA 5,5 % 1,04
A payer 20,00`,
  `Assurance Inventée
Échéance du 01/02/2026
Montant TTC 1 250 000,00
Total TTC 480,00`,
  `Facture 12345678901234567890
Montant 12,5
total ttc`,
  `12/03 2026
Total TTC : 15,00 EUR TVA 20,00 % : 2,50`,
  `Société Très Longue Dénomination Sociale Qui Dépasse Largement Les Soixante Caractères Autorisés SAS
Total TTC 10,00`,
  `Exonéré de TVA
Total TVA 12,00
Total TTC 72,00`,
  `Péage Autoroute Inventée
Date: 07-08-2026
CB 23,40 €
TVA 20 % 3,90`,
  '',
  '   \n  ',
  `Total TTC 1\u00a0234,56
Total HT 1\u202f028,80
TVA 205,76`,
];

/** Texte de facture tiré au hasard : libellés et montants dans tous les sens. */
function texteAuHasard(graine: number): string {
  const h = hasard(graine);
  const LIBELLES = [
    'Total TTC',
    'Total HT',
    'TVA 20 %',
    'TVA 20,00%',
    'TVA',
    'Total TVA',
    'Montant TTC',
    'Montant HT',
    'Net à payer',
    'A payer',
    'Montant dû',
    'Total',
    'Sous-total',
    'Base HT',
    'dont TVA',
    'Taux TVA 20 %',
    'TVA 10 %',
    'TVA 5,5 %',
    'CB',
    'Carte bancaire',
    'Total EUR',
    'Montant TVA',
    'Remise',
    'Article',
  ];
  const SEULES = [
    'Facture n° FA-' + h.entier(1, 999),
    'Invoice #INV-2026-' + h.entier(1, 99),
    'Ticket n°' + h.entier(1000, 99999),
    'Date : 12/03/2026',
    '05-04-26',
    'le 12.03. 2026',
    'TVA non applicable, art. 293 B du CGI',
    'Exonéré de TVA',
    'HT TVA TTC',
    'TVA TTC',
    'Désignation Quantité Prix',
    'SARL Exemple Bâtiment',
    'Garage Tournesol',
    '12 rue des Acacias',
    '75000 Paris',
    'SIRET 000 000 018 00011',
    'Tél. 01 00 00 00 00',
    'www.exemple.test',
    'Merci de votre visite',
    'Client : Société Fictive',
    'Menuiserie Inventée Facture 77',
  ];
  const montant = (): string => {
    const v = h.montant(0, h.chance(0.2) ? 20000 : 600);
    const [e, c = ''] = v.toFixed(2).split('.');
    const entier = e as string;
    const forme = h.entier(0, 5);
    const groupe = (sep: string): string => entier.replace(/\B(?=(\d{3})+$)/g, sep);
    const corps =
      forme === 0
        ? entier + ',' + c
        : forme === 1
          ? groupe(' ') + ',' + c
          : forme === 2
            ? groupe('.') + ',' + c
            : forme === 3
              ? entier + '.' + c
              : forme === 4
                ? entier + ' , ' + c
                : groupe('\u00a0') + ',' + c;
    return corps + h.choix(['', '', ' €', '€', ' EUR']);
  };
  const lignes: string[] = [];
  const n = h.entier(2, 14);
  for (let i = 0; i < n; i++) {
    const r = h.n();
    if (r < 0.3) lignes.push(h.choix(SEULES));
    else if (r < 0.85)
      lignes.push(h.choix(LIBELLES) + h.choix([' ', ' : ', '  ', ' ...... ']) + montant());
    else lignes.push([montant(), montant(), montant()].slice(0, h.entier(2, 3)).join(' '));
  }
  return lignes.join('\n');
}

describe('lecture du texte d’une facture : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
  });
  afterAll(() => v1?.fermer());

  it.each(TEXTES.map((t, i) => [i + 1, t] as const))('texte n° %i', (_, texte) => {
    memeLecture(texte, v1.appeler('regexRead', texte));
  });

  it('exemples connus', () => {
    expect(regexRead(TEXTES[0] as string)).toMatchObject({
      fournisseur: 'Quincaillerie Dupré',
      numero: 'FA-2026-0042',
      date: '2026-03-12',
      ht: 100,
      tva: 20,
      ttc: 120,
    });
    expect(regexRead(TEXTES[2] as string)).toMatchObject({ ht: 208.33, tva: 41.67, ttc: 250 });
    expect(regexRead(TEXTES[5] as string)).toMatchObject({ ttc: null, guess: null, montants: [] });
  });

  it.each([
    ['FACTURE\nDate : 12/03/2026\nNuméro : F-2026-014', 'F-2026-014'],
    ['Facture numéro 2026-014\nDate : 12/03/2026', '2026-014'],
    ['Facture N° : F-2026-014\nDu 12/03/2026', 'F-2026-014'],
    ['Facture n° F-2026-014', 'F-2026-014'],
    ['FACTURE DE VENTE\nF-2026-014\n12/03/2026', 'F-2026-014'],
    ['FACTURE CLIENT F-2026-014', 'F-2026-014'],
    ['FACTURE 12/03/2026 F-2026-014', 'F-2026-014'],
    ['Facture acquittée n° FA0014', 'FA0014'],
    ['Facture no. 14/2026', '14/2026'],
    ['Date de facture\n12/03/2026\nN° de facture\nFA-14', 'FA-14'],
    ['FACTURE\nClient Exemple\nN° FA-14', 'FA-14'],
    ['FACTURE\n75000 PARIS\nN° de facture : 118', '118'],
    // pas de numéro sûr : vide, plutôt qu'un mot ou une date
    ['FACTURE\nDate : 12/03/2026\nClient Exemple', ''],
    ['Facture du 12 mars 2026\nN° SIRET 000 000 018 00011', ''],
    ['Facturé à\nClient Exemple\nN° client 4512', ''],
    ['FACTURE\nN° TVA FR00000000018', ''],
  ])('numéro de facture lu dans %j', (texte, numero) => {
    expect(numeroLu(texte)).toBe(numero);
  });

  it('400 textes tirés au hasard', () => {
    const textes = Array.from({ length: 400 }, (_, i) => texteAuHasard(i + 1));
    const attendu = v1.appeler<LectureTexte[]>('__map', 'regexRead', textes);
    textes.forEach((t, i) => memeLecture(t, attendu[i] as LectureTexte));
    // le jeu doit couvrir les deux cas : montant trouvé ou non
    const lus = textes.map((t) => regexRead(t));
    expect(lus.filter((r) => r.ttc != null).length).toBeGreaterThan(100);
    expect(lus.filter((r) => r.ttc == null).length).toBeGreaterThan(10);
    expect(lus.filter((r) => r.tva > 0).length).toBeGreaterThan(50);
  });

  it('texte d’un PDF : les morceaux sont remis en lignes, 6 pages au plus', async () => {
    const h = hasard(7);
    const pages: MorceauPdf[][] = Array.from({ length: 8 }, (_, n) =>
      Array.from({ length: h.entier(0, 40) }, () => ({
        str: h.choix([
          'Total',
          'TTC',
          '120,00',
          ' ',
          '',
          'Facture',
          'n°',
          'page ' + (n + 1),
          '  HT ',
        ]),
        transform: [
          1,
          0,
          0,
          1,
          h.entier(20, 560) + h.n(),
          h.entier(5, 40) * 20 + h.entier(-4, 4) + h.n(),
        ],
      })),
    );
    v1.fenetre.__pages = pages;
    v1.executer(
      `loadPdfJs = async () => ({ getDocument: () => ({ promise: Promise.resolve({
        numPages: __pages.length,
        getPage: async (i) => ({ getTextContent: async () => ({ items: __pages[i - 1] }) }),
      }) }) })`,
    );
    const attendu = await (v1.executer('pdfText(new ArrayBuffer(4))') as Promise<string>);
    expect(PAGES_LUES).toBe(6);
    expect(pages.slice(0, PAGES_LUES).map(texteDePage).join('')).toBe(attendu);
    expect(attendu).toContain('page 6');
    expect(attendu).not.toContain('page 7');
  });
});

describe('factures électroniques : v2 identique à la v1', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
    v1.definir({ cfg: { siret: SIRET_SOCIETE } });
  });
  afterAll(() => v1?.fermer());

  it.each(FACTURES_XML.map((f) => [f.nom, f.xml] as const))('%s', (_, xml) => {
    const attendu = v1.appeler<ReturnType<typeof parseEInvoice>>('parseEInvoice', xml);
    const lu = parseEInvoice(xml, SIRET_SOCIETE);
    expect(lu).toEqual(attendu);
    if (lu) {
      expect(fromEInvoice(lu, 'facture électronique (XML ' + lu.format + ')')).toEqual(
        v1.appeler('fromEInvoice', attendu, 'facture électronique (XML ' + lu.format + ')'),
      );
    }
  });

  it.each(FACTURES_UBL_TVA_AUTRE_MONNAIE.map((f) => [f.nom, f] as const))(
    'écart voulu : TVA lue dans la monnaie de la facture (la v1 lit la première) : %s',
    (_, f) => {
      const ancien = v1.appeler<ReturnType<typeof parseEInvoice>>('parseEInvoice', f.xml);
      expect(ancien).toMatchObject({ tva: f.tvaV1, ht: f.htV1 });
      // rien d'autre que la TVA (et le HT, s'il en est déduit) ne change
      expect(parseEInvoice(f.xml, SIRET_SOCIETE)).toEqual({ ...ancien, tva: f.tva, ht: f.ht });
    },
  );

  it.each(FACTURES_AUTRE_MONNAIE.map((f) => [f.nom, f] as const))(
    'écart voulu : pas en euros, les montants restent à taper (la v1 les prend pour des euros) : %s',
    (_, f) => {
      const lu = parseEInvoice(f.xml, SIRET_SOCIETE);
      // la lecture du fichier est la même, monnaie comprise
      expect(lu).toEqual(v1.appeler('parseEInvoice', f.xml));
      expect(lu).toMatchObject({ ht: f.ht, tva: f.tva, ttc: f.ttc, sens: f.sens });
      const ancien = v1.appeler<LecturePiece>('fromEInvoice', lu, 'essai');
      expect(ancien).toMatchObject({ status: 'lue', ttc: f.ttc, fiable: true });
      // rien d'autre que les montants et ce qui en dépend ne change
      const { err, ...fiche } = fromEInvoice(lu as FactureElectronique, 'essai');
      const { err: _err, ...reste } = ancien;
      expect(fiche).toEqual({
        ...reste,
        status: 'a_saisir',
        ht: null,
        tva: null,
        ttc: null,
        fiable: false,
        montants: [],
        devise: f.monnaie,
      });
      expect(err).toBe(
        `Facture en ${f.monnaie} (${montantEnMonnaie(f.ttc, f.monnaie)} TTC) : tape HT, TVA et TTC en euros`,
      );
    },
  );

  it('le jeu d’essai couvre les cas utiles', () => {
    const lus = FACTURES_XML.map((f) => parseEInvoice(f.xml, SIRET_SOCIETE));
    expect(lus.filter((e) => e === null).length).toBeGreaterThanOrEqual(8);
    expect(new Set(lus.map((e) => e?.sens))).toEqual(
      new Set(['achat', 'vente', 'avoir', undefined]),
    );
    expect(new Set(lus.map((e) => e?.format))).toEqual(new Set(['CII', 'UBL', undefined]));
    expect(lus[0]).toEqual({
      format: 'CII',
      numero: 'FA-2026-0042',
      type: '380',
      date: '2026-03-12',
      echeance: '2026-04-11',
      fournisseur: 'Quincaillerie Dupré & Fils',
      siren: '000000018',
      client: 'Société Fictive 1',
      clientSiren: '00000002600013',
      ht: 100,
      tva: 20,
      ttc: 120,
      devise: 'EUR',
      sens: 'achat',
    });
  });

  it('sans SIRET connu, tout est un achat', () => {
    v1.definir({ cfg: {} });
    for (const f of FACTURES_XML) {
      expect(parseEInvoice(f.xml, undefined), f.nom).toEqual(v1.appeler('parseEInvoice', f.xml));
    }
    v1.definir({ cfg: { siret: SIRET_SOCIETE } });
  });

  it('lecteur XML : même arbre que le navigateur, mêmes refus', () => {
    v1.executer(`globalThis.__arbre = (texte) => {
      let d; try { d = new DOMParser().parseFromString(texte, 'application/xml') } catch (e) { return null }
      if (!d || d.getElementsByTagName('parsererror').length) return null;
      const voir = (e) => ({
        nom: e.tagName, local: e.localName,
        attrs: Object.fromEntries([...e.attributes].map((a) => [a.name, a.value])),
        contenu: [...e.childNodes].filter((n) => [1, 3, 4].includes(n.nodeType)).map((n) => n.nodeType === 1 ? voir(n) : n.nodeValue),
      });
      return voir(d.documentElement);
    }`);
    type Arbre = {
      nom: string;
      local: string;
      attrs: Record<string, string>;
      contenu: (string | Arbre)[];
    };
    /** Recolle les textes voisins : seul le texte complet compte. */
    const recoller = (a: Arbre | null): Arbre | null => {
      if (!a) return null;
      const contenu: (string | Arbre)[] = [];
      for (const c of a.contenu) {
        const dernier = contenu[contenu.length - 1];
        if (typeof c === 'string' && typeof dernier === 'string')
          contenu[contenu.length - 1] = dernier + c;
        else contenu.push(typeof c === 'string' ? c : (recoller(c) as Arbre));
      }
      return {
        nom: a.nom,
        local: a.local,
        attrs: a.attrs,
        contenu: contenu.filter((c) => c !== ''),
      };
    };
    const arbre = (e: XmlElement | null): Arbre | null =>
      e && {
        nom: e.nom,
        local: e.local,
        attrs: e.attrs,
        contenu: e.contenu.map((c) => (typeof c === 'string' ? c : (arbre(c) as Arbre))),
      };
    const CAS = [
      ...FACTURES_XML.map((f) => f.xml),
      '<a/>',
      '<a></a>',
      '<a>texte</a>',
      '<a b="1" c=\'2\'>x<d/>y<e f="g">z</e></a>',
      '<a>&lt;&gt;&amp;&quot;&apos; &#233;&#xE9;&#x1F600;</a>',
      '<a b="&lt;&amp;&#233; \' "/>',
      '<a><![CDATA[<b>&amp;]]>suite<![CDATA[]]></a>',
      '<a>avant<!-- commentaire <b> -->après</a>',
      '<a>avant<?cible donnée?>après</a>',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<!-- c -->\n<a/>\n<!-- fin -->\n',
      '<!DOCTYPE a><a/>',
      '<!DOCTYPE a [<!ELEMENT a (#PCDATA)>]><a>x</a>',
      '<a xmlns="urn:x" xmlns:p="urn:y"><p:b p:c="1"/></a>',
      '<p:a xmlns:p="urn:y"><p:b/></p:a>',
      '<a b = "1"  c="2" />',
      '<a\n  b="1\n2\t3"\n>x\r\ny\rz</a>',
      '<a xml:lang="fr">x</a>',
      '\ufeff<a/>',
      // refusés
      '',
      'texte',
      '<a>',
      '<a></b>',
      '<a><b></a></b>',
      '<a/><b/>',
      '<a/>texte',
      'texte<a/>',
      '<a b="1" b="2"/>',
      '<a b=1/>',
      '<a b/>',
      '<a b="<"/>',
      '<a>&inconnue;</a>',
      '<a>&amp</a>',
      '<a>a & b</a>',
      '<a b="&inconnue;"/>',
      '<p:a/>',
      '<a p:b="1"/>',
      '<a><p:b xmlns:q="urn:q"/></a>',
      ' <?xml version="1.0"?><a/>',
      '<a><?xml version="1.0"?></a>',
      '<a><!DOCTYPE b></a>',
      '<a><![CDATA[x</a>',
      '<a><!-- x</a>',
      '<a',
      '< a/>',
      '<a></a >',
      '</a>',
    ];
    for (const xml of CAS) {
      expect(recoller(arbre(parseXml(xml))), JSON.stringify(xml)).toEqual(
        recoller(v1.appeler<Arbre | null>('__arbre', xml)),
      );
    }
  });

  it('lecteur XML : aucune entité déclarée par le fichier n’est suivie', () => {
    const bombe =
      '<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx"><!ENTITY y "&x;&x;&x;&x;&x;&x;&x;&x;">]><a>&y;</a>';
    expect(parseXml(bombe)).toBeNull();
    expect(parseXml('<!DOCTYPE a [<!ENTITY e SYSTEM "file:///etc/passwd">]><a>&e;</a>')).toBeNull();
    const racine = parseXml('<a><b>1</b><c><b>2</b></c></a>');
    expect(xmlTous(racine, 'b').map(xmlTexte)).toEqual(['1', '2']);
    expect(xmlTexte(racine)).toBe('12');
    expect(xmlTexte(null)).toBe('');
  });
});

describe('facture électronique cachée dans un PDF (Factur-X)', () => {
  let v1: V1;
  beforeAll(() => {
    v1 = chargerV1();
  });
  afterAll(() => v1?.fermer());

  const latin1 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'latin1'));
  const coller = (...parts: (string | Uint8Array)[]): Uint8Array =>
    Uint8Array.from(Buffer.concat(parts.map((p) => (typeof p === 'string' ? latin1(p) : p))));
  /** La décompression du navigateur, celle qu'utilise la v1. */
  const commeLeNavigateur = async (bloc: Uint8Array): Promise<Uint8Array | null> => {
    try {
      const ds = new DecompressionStream('deflate');
      const w = ds.writable.getWriter();
      w.write(new Uint8Array(bloc)).catch(() => undefined);
      w.close().catch(() => undefined);
      return new Uint8Array(await new Response(ds.readable).arrayBuffer());
    } catch {
      return null;
    }
  };
  const v1Lit = async (octets: Uint8Array): Promise<string | null> => {
    v1.fenetre.__octets = octets.buffer.slice(
      octets.byteOffset,
      octets.byteOffset + octets.byteLength,
    );
    return (await (v1.executer('rawPdfXml(__octets)') as Promise<string | null>)) ?? null;
  };

  const XML = cii({
    numero: 'FX-1',
    date: '20260312',
    vendeur: 'Vendeur Sans Accent',
    ht: '10.00',
    tva: '2.00',
    ttc: '12.00',
  });
  const UBL = ubl({
    numero: 'FX-2',
    date: '2026-03-12',
    vendeur: 'Vendeur Sans Accent',
    ttc: '12.00',
  });
  const compresse = Uint8Array.from(deflateSync(Buffer.from(XML, 'utf8')));
  const autre = Uint8Array.from(deflateSync(Buffer.from('BT /F1 12 Tf (Facture) Tj ET', 'latin1')));

  const PDFS: [string, Uint8Array][] = [
    [
      'XML en clair',
      coller(
        '%PDF-1.7\n1 0 obj\n<< /Type /EmbeddedFile >>\nstream\n',
        XML,
        '\nendstream\nendobj\n%%EOF',
      ),
    ],
    ['XML UBL en clair', coller('%PDF-1.7\n1 0 obj\n<<>>\nstream\n', UBL, '\nendstream\n%%EOF')],
    [
      'bloc compressé collé à sa fin',
      coller(
        '%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\r\n',
        compresse,
        'endstream\nendobj\n%%EOF',
      ),
    ],
    [
      'bloc compressé suivi d’un retour à la ligne',
      coller(
        '%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n',
        compresse,
        '\nendstream\nendobj\n%%EOF',
      ),
    ],
    [
      'deux blocs : texte de la page puis XML',
      coller(
        '%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n',
        autre,
        'endstream\nendobj\n2 0 obj\n<< /Filter /FlateDecode >>\nstream\n',
        compresse,
        'endstream\nendobj\n%%EOF',
      ),
    ],
    [
      'bloc non compressé ignoré',
      coller('%PDF-1.7\n1 0 obj\n<< /Length 5 >>\nstream\nabcde\nendstream\nendobj\n%%EOF'),
    ],
    ['bloc sans fin', coller('%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', compresse)],
    [
      'bloc abîmé',
      coller(
        '%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n',
        compresse.subarray(0, 40),
        'endstream\n%%EOF',
      ),
    ],
    ['PDF sans facture', coller('%PDF-1.7\n%%EOF')],
    [
      'mot-clé présent mais XML incomplet',
      coller('%PDF-1.7\n(CrossIndustryInvoice)\n<?xml version="1.0"?><a>\n%%EOF'),
    ],
  ];

  it.each(PDFS)('%s : comme la v1', async (_, octets) => {
    const attendu = await v1Lit(octets);
    expect(await rawPdfXml(octets, commeLeNavigateur)).toBe(attendu);
    if (attendu) {
      expect(parseEInvoice(attendu, SIRET_SOCIETE)).toEqual(v1.appeler('parseEInvoice', attendu));
    }
  });

  it('le jeu d’essai couvre les deux façons de trouver la facture', async () => {
    const lus = await Promise.all(PDFS.map(([, o]) => rawPdfXml(o, commeLeNavigateur)));
    expect(lus.map((x) => (x ? (parseEInvoice(x, '')?.numero ?? '?') : null))).toEqual([
      'FX-1',
      'FX-2',
      'FX-1',
      null,
      'FX-1',
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it('avec une décompression qui tolère le retour à la ligne final, la facture est trouvée', async () => {
    const tolerante = (bloc: Uint8Array): Promise<Uint8Array | null> => {
      try {
        return Promise.resolve(Uint8Array.from(inflateSync(bloc)));
      } catch {
        return Promise.resolve(null);
      }
    };
    const pdf = PDFS[3]?.[1] as Uint8Array;
    expect(await rawPdfXml(pdf, commeLeNavigateur)).toBeNull();
    expect(parseEInvoice((await rawPdfXml(pdf, tolerante)) ?? '', '')?.numero).toBe('FX-1');
  });

  it('écart voulu : les accents d’un XML en clair sont gardés (la v1 les abîmait)', async () => {
    const xml = cii({
      numero: 'FX-3',
      date: '20260312',
      vendeur: 'Société Écran Été',
      ttc: '12.00',
    });
    const pdf = coller(
      '%PDF-1.7\n1 0 obj\n<<>>\nstream\n',
      Uint8Array.from(Buffer.from(xml, 'utf8')),
      '\nendstream\n%%EOF',
    );
    expect(parseEInvoice((await rawPdfXml(pdf, commeLeNavigateur)) ?? '', '')?.fournisseur).toBe(
      'Société Écran Été',
    );
    expect(parseEInvoice((await v1Lit(pdf)) ?? '', '')?.fournisseur).not.toBe('Société Écran Été');
    // tout le reste est identique
    const { fournisseur: _a, ...v2 } =
      parseEInvoice((await rawPdfXml(pdf, commeLeNavigateur)) ?? '', '') ?? {};
    const { fournisseur: _b, ...ancien } = parseEInvoice((await v1Lit(pdf)) ?? '', '') ?? {};
    expect(v2).toEqual(ancien);
  });
});

/** Un dépôt de justificatif simulé : ce que rendent le fichier, le PDF, l'OCR et l'IA. */
interface Scenario {
  nom: string;
  p: Piece;
  fichier?: string;
  fichierErreur?: boolean;
  xmlPdf?: string | null;
  xmlErreur?: boolean;
  textePdf?: string;
  pdfErreur?: boolean;
  ocr?: string;
  ocrErreur?: string;
  iaActive?: boolean;
  ia?: ReponseIa;
  iaErreur?: string;
}

describe('lecture d’un justificatif de bout en bout : v2 identique à la v1', () => {
  let v1: V1;
  let d: Dossier;
  beforeAll(() => {
    v1 = chargerV1();
    d = dossierVide();
    d.cfg = { siret: SIRET_SOCIETE };
    d.banque = [
      { id: 'b01', date: '2026-03-14', libelle: 'CB QUINCAILLERIE DUPRE', montant: -120 },
      { id: 'b02', date: '2026-04-06', libelle: 'CB BOULANGERIE LILAS', montant: -11.9 },
      {
        id: 'b03',
        date: '2026-02-05',
        libelle: 'PRLV GARAGE TOURNESOL',
        montant: -250,
        justif: { id: 'f', name: 'f.pdf' },
      },
      { id: 'b04', date: '2026-06-16', libelle: 'CB HOTEL DU PHARE', montant: -178 },
      { id: 'b05', date: '2026-06-17', libelle: 'CB HOTEL DU PHARE', montant: -178 },
      { id: 'b06', date: '2026-05-02', libelle: 'VIR CLIENT INVENTE', montant: 1500.6 },
    ];
    d.pieces = [
      { id: 'pdeja', fileId: 'x', name: 'x.pdf', status: 'lue', bankId: 'b02', ttc: 11.9 },
    ];
    v1.definir({ ...copieJson(d) });
    v1.executer(`globalThis.__lecture = async (json) => {
      const t = JSON.parse(json);
      window.__VPS = true;
      IA.on = !!t.iaActive;
      pdfText = async () => { if (t.pdfErreur) throw new Error('x'); return t.textePdf || '' };
      ocrText = async () => { if (t.ocrErreur != null) throw new Error(t.ocrErreur); return t.ocr || '' };
      pdfEmbeddedXml = async () => { if (t.xmlErreur) throw new Error('x'); return t.xmlPdf || null };
      fetch = async (url) => url === '/api/ia/lire'
        ? { ok: t.iaErreur == null, json: async () => (t.iaErreur != null ? { message: t.iaErreur } : t.ia || {}) }
        : new Promise(() => {});
      const file = {
        text: async () => { if (t.fichierErreur) throw new Error('x'); return t.fichier || '' },
        arrayBuffer: async () => new ArrayBuffer(4),
      };
      return JSON.stringify(await readPiece(t.p, file));
    }`);
  });
  afterAll(() => v1?.fermer());

  const pdf = (nom = 'facture.pdf'): Piece => ({
    id: 'pnouveau',
    fileId: 'f1',
    name: nom,
    mime: 'application/pdf',
    status: 'a_lire',
    bankId: null,
  });
  const photo: Piece = {
    id: 'pnouveau',
    fileId: 'f2',
    name: 'ticket.jpg',
    mime: 'image/jpeg',
    status: 'a_lire',
    bankId: null,
  };
  const xml: Piece = {
    id: 'pnouveau',
    fileId: 'f3',
    name: 'facture.xml',
    mime: 'application/xml',
    status: 'a_lire',
    bankId: null,
  };
  const T = TEXTES as [string, string, string, string, string, string, ...string[]];
  const IA_OK: ReponseIa = {
    sens: 'achat',
    fournisseur: 'Hôtel du Phare',
    numero: '2026/118',
    date: '2026-06-15',
    ht: 161.82,
    tva: '16,18',
    ttc: 178,
    categorie: 'deplacements',
    confiance: 'haute',
    paiement_id: 'b04',
  };

  const SCENARIOS: Scenario[] = [
    { nom: 'XML CII', p: xml, fichier: FACTURES_XML[0]?.xml },
    {
      nom: 'XML UBL de vente',
      p: { ...xml, mime: '', name: 'Vente.XML' },
      fichier: FACTURES_XML[11]?.xml,
    },
    { nom: 'XML inconnu', p: xml, fichier: '<Commande/>' },
    { nom: 'XML illisible', p: xml, fichierErreur: true },
    {
      nom: 'XML inconnu, IA active : l’IA n’est pas appelée',
      p: xml,
      fichier: '<Commande/>',
      iaActive: true,
      ia: IA_OK,
    },
    { nom: 'PDF Factur-X', p: pdf(), xmlPdf: FACTURES_XML[0]?.xml, textePdf: T[1] },
    {
      nom: 'PDF dont le XML caché n’est pas une facture',
      p: pdf(),
      xmlPdf: '<Commande/>',
      textePdf: T[0],
    },
    { nom: 'PDF dont la recherche du XML échoue', p: pdf(), xmlErreur: true, textePdf: T[0] },
    { nom: 'PDF avec texte, paiement retrouvé', p: pdf(), textePdf: T[0] },
    {
      nom: 'PDF reconnu par son nom seulement',
      p: { ...pdf('Scan.PDF'), mime: '' },
      textePdf: T[0],
    },
    {
      nom: 'PDF avec texte, paiement retrouvé : l’IA n’est pas appelée',
      p: pdf(),
      textePdf: T[0],
      iaActive: true,
      ia: IA_OK,
    },
    {
      nom: 'PDF avec texte, paiement déjà justifié : IA appelée',
      p: pdf(),
      textePdf: T[2],
      iaActive: true,
      ia: IA_OK,
    },
    {
      nom: 'PDF avec texte, deux paiements possibles',
      p: pdf(),
      textePdf: T[9],
      iaActive: true,
      ia: IA_OK,
    },
    { nom: 'PDF avec texte sans montant', p: pdf(), textePdf: T[5] },
    {
      nom: 'PDF avec texte sans montant, IA qui trouve',
      p: pdf(),
      textePdf: T[5],
      iaActive: true,
      ia: IA_OK,
    },
    {
      nom: 'PDF avec texte sans montant, IA qui ne trouve pas',
      p: pdf(),
      textePdf: T[5],
      iaActive: true,
      ia: { fournisseur: 'Inconnu', confiance: 'basse' },
    },
    {
      nom: 'PDF avec texte sans montant, IA en panne',
      p: pdf(),
      textePdf: T[5],
      iaActive: true,
      iaErreur: 'Clé absente',
    },
    {
      nom: 'PDF avec texte sans montant, IA en panne sans message',
      p: pdf(),
      textePdf: T[5],
      iaActive: true,
      iaErreur: '',
    },
    {
      nom: 'PDF lu mais sans paiement, IA en panne',
      p: pdf(),
      textePdf: T[3],
      iaActive: true,
      iaErreur: 'Quota dépassé',
    },
    {
      nom: 'PDF lu mais sans paiement, IA qui ne trouve pas',
      p: pdf(),
      textePdf: T[3],
      iaActive: true,
      ia: {},
    },
    { nom: 'PDF scanné, OCR', p: pdf(), textePdf: '  ', ocr: T[0] },
    { nom: 'PDF illisible, OCR', p: pdf(), pdfErreur: true, ocr: T[1] },
    { nom: 'PDF scanné, OCR en panne', p: pdf(), textePdf: '', ocrErreur: 'lecture impossible' },
    { nom: 'PDF scanné, OCR vide', p: pdf(), textePdf: '', ocr: ' \n ' },
    {
      nom: 'PDF scanné, OCR vide, IA qui trouve',
      p: pdf(),
      ocr: '',
      iaActive: true,
      ia: {
        ...IA_OK,
        sens: 'vente',
        date: '15/06/2026',
        categorie: 'inconnue',
        confiance: 'moyenne',
        paiement_id: null,
      },
    },
    { nom: 'photo, OCR', p: photo, ocr: T[1] },
    { nom: 'photo, OCR sans montant', p: photo, ocr: T[5] },
    {
      nom: 'photo, OCR en panne, IA active',
      p: photo,
      ocrErreur: 'Tesseract absent',
      iaActive: true,
      ia: IA_OK,
    },
    { nom: 'photo, long texte', p: photo, ocr: (T[0] + '\n').repeat(60) },
    {
      nom: 'photo déposée depuis un paiement',
      p: { ...photo, bankId: 'b01' },
      ocr: T[0],
      iaActive: true,
      ia: IA_OK,
    },
  ];

  const outils = (t: Scenario): OutilsLecture => ({
    texteFichier: () =>
      t.fichierErreur ? Promise.reject(new Error('x')) : Promise.resolve(t.fichier ?? ''),
    xmlDuPdf: () =>
      t.xmlErreur ? Promise.reject(new Error('x')) : Promise.resolve(t.xmlPdf ?? null),
    textePdf: () =>
      t.pdfErreur ? Promise.reject(new Error('x')) : Promise.resolve(t.textePdf ?? ''),
    ocr: () =>
      t.ocrErreur != null ? Promise.reject(new Error(t.ocrErreur)) : Promise.resolve(t.ocr ?? ''),
    ...(t.iaActive
      ? {
          ia: () =>
            t.iaErreur != null
              ? Promise.reject(new Error(t.iaErreur || 'IA indisponible'))
              : Promise.resolve(t.ia ?? {}),
        }
      : {}),
  });

  it.each(SCENARIOS.map((t) => [t.nom, t] as const))('%s', async (_, t) => {
    const attendu = JSON.parse(
      await (v1.executer(`__lecture(${JSON.stringify(JSON.stringify(t))})`) as Promise<string>),
    ) as Record<string, unknown>;
    const lu = await readPiece(d, t.p, outils(t));
    expect(JSON.parse(JSON.stringify(lu))).toEqual(attendu);

    // puis le paiement auquel la v1 rattacherait le justificatif
    const fiche = { ...t.p, ...lu };
    v1.fenetre.__fiche = JSON.stringify(fiche);
    const b = paiementApresLecture(d, fiche, t.p.bankId);
    expect(b?.id ?? null).toBe(
      v1.lire(`(()=>{const p=JSON.parse(__fiche),bankId=p.bankId&&!p.status?null:${JSON.stringify(t.p.bankId)};
        const iaB=p.iaPaiement&&S.bank.find(x=>x.id===p.iaPaiement&&!x.justif);
        let b=null;if(bankId){b=S.bank.find(x=>x.id===bankId)}else if(iaB){b=iaB}else{b=matchBank(p)}
        return b?b.id:null})()`),
    );
  });

  it('les scénarios couvrent toutes les façons de lire', async () => {
    const pars = new Set<string>();
    const erreurs = new Set<string>();
    for (const t of SCENARIOS) {
      const r = await readPiece(d, t.p, outils(t));
      if (r.par) pars.add(r.par);
      if (r.err) erreurs.add(r.err);
    }
    expect([...pars].sort()).toEqual(
      [
        'Factur-X (XML dans le PDF)',
        'IA (Claude)',
        'facture électronique (XML CII)',
        'facture électronique (XML UBL)',
        'lecture de la photo',
        'lecture du PDF',
        'lecture du scan',
      ].sort(),
    );
    expect([...erreurs].sort()).toEqual(
      [
        'Montant non trouvé : tape-le',
        'Montant non trouvé : tape-le · IA : Clé absente',
        'Montant non trouvé : tape-le · IA : IA indisponible',
        "Montant non trouvé : tape-le · IA : Montant non trouvé par l'IA",
        'Texte illisible : tape le montant',
        'XML non reconnu (ni UBL, ni CII)',
        'lecture impossible : tape le montant',
      ].sort(),
    );
  });

  it('réponse de l’IA : une catégorie inconnue ou un nom d’objet ne passent pas', () => {
    expect(pieceDepuisIa({ ttc: 10, categorie: 'toString' }).categorie).toBe('');
    expect(pieceDepuisIa({ ttc: 10, categorie: 'fournitures' }).categorie).toBe(
      v1.lire(`CATS['fournitures']?'fournitures':''`),
    );
  });

  it('fiche d’un nouveau justificatif et fichiers acceptés', () => {
    expect(nouvellePiece({ id: 'f9', nom: 'Facture.XML', type: '' }, AUJOURDHUI)).toEqual({
      fileId: 'f9',
      name: 'Facture.XML',
      mime: 'application/xml',
      ajoute: AUJOURDHUI,
      status: 'a_lire',
      bankId: null,
    });
    expect(
      nouvellePiece({ id: 'f9', nom: 'a.pdf', type: 'application/pdf' }, AUJOURDHUI, 'b01').bankId,
    ).toBe('b01');
    const fichiers: [string, string][] = [
      ['application/pdf', 'a.pdf'],
      ['image/jpeg', 'a.jpg'],
      ['', 'a.HEIC'],
      ['', 'a.xml'],
      ['text/xml', 'a'],
      ['', 'a.docx'],
      ['text/plain', 'a.txt'],
      ['', 'a.jpeg'],
      ['application/zip', 'a.zip'],
    ];
    expect(fichiers.map(([type, nom]) => estJustificatif(type, nom))).toEqual(
      v1.lire(
        `${JSON.stringify(fichiers)}.map(([type,name])=>/pdf|image|xml/.test(type)||/\\.(pdf|jpe?g|png|webp|heic|xml)$/i.test(name))`,
      ),
    );
    expect(fichiers.map(([type, nom]) => mimeJustificatif(type, nom))).toEqual(
      v1.lire(
        `${JSON.stringify(fichiers)}.map(([type,name])=>type||(/\\.xml$/i.test(name)?'application/xml':''))`,
      ),
    );
  });

  it.each([1, 2, 3])('anciens justificatifs à relire, jeu n° %i', (graine) => {
    const jeu = copieJson(jeuComplet(graine));
    v1.definir({ ...jeu });
    expect(piecesARelire(jeu).map((p) => p.id)).toEqual(
      v1.lire(
        `S.pieces.filter(p=>!p.bankId&&p.sens!=='vente'&&p.texte==null&&p.fileId).slice(0,30).map(p=>p.id)`,
      ),
    );
    for (const n of [1, 2, 30]) {
      expect(messageRelues(n)).toBe(
        v1.lire(
          `(L=>L.length+' ancienne'+(L.length>1?'s':'')+' facture'+(L.length>1?'s':'')+' relue'+(L.length>1?'s':'')+' avec la nouvelle lecture')({length:${n}})`,
        ),
      );
    }
  });
});
