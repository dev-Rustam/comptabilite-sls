import { describe, expect, it } from 'vitest';
import {
  type FabriquePdf,
  type SurfacePdf,
  ecrivable,
  factureLisiblePdf,
  lireFactureXml,
  parseEInvoice,
  r2,
} from '../src';
import { CII_COMPLETE, UBL_COMPLETE } from './factures-completes';
import { FACTURES_XML } from './v1/factures-xml';

/** Une feuille d'essai : elle note les textes écrits, page par page. */
function feuille(): { nouveau: FabriquePdf; pages: string[][]; positions: number[] } {
  const pages: string[][] = [[]];
  const positions: number[] = [];
  const P = new Proxy(
    {
      text: (t: string | string[], _x: number, y: number) => {
        pages.at(-1)?.push(...[t].flat());
        positions.push(y);
      },
      addPage: () => pages.push([]),
      splitTextToSize: (t: string, largeur: number) =>
        t
          .split('\n')
          .flatMap((l) => l.match(new RegExp(`.{1,${Math.ceil(largeur / 2)}}`, 'gsu')) ?? ['']),
    },
    { get: (o, k) => (Reflect.get(o, k) as unknown) ?? (() => undefined) },
  ) as unknown as SurfacePdf;
  return { nouveau: () => P, pages, positions };
}

describe('lire une facture électronique en entier', () => {
  it('UBL et CII donnent la même facture', () => {
    const u = lireFactureXml(UBL_COMPLETE);
    const c = lireFactureXml(CII_COMPLETE);
    expect(u).toEqual({ ...c, format: 'UBL' });
    expect(u).toMatchObject({
      titre: 'Facture',
      numero: 'FA-2026-118',
      date: '2026-03-12',
      echeance: '2026-04-11',
      devise: 'EUR',
      vendeur: {
        nom: 'Quincaillerie Dupré & Fils',
        adresse: ['12 rue des Essais', 'Bâtiment B', '00100 Villefictive'],
        siren: '000000018',
        tva: 'FR00000000018',
      },
      client: { nom: 'Société Fictive 1', adresse: ['1 place du Test', '1000 Bruxelles', 'BE'] },
      totalLignes: 250,
      remises: [
        { libelle: 'Remise fidélité', montant: -10 },
        { libelle: 'Frais de port', montant: 15 },
      ],
      tva: [
        { taux: 20, base: 205, montant: 41, motif: '' },
        { taux: 0, base: 50, montant: 0, motif: 'Autoliquidation : TVA due par le client' },
      ],
      // la TVA donnée en dollars n'est pas celle de la facture
      totaux: [
        { libelle: 'Total HT', montant: 255 },
        { libelle: 'Total TVA', montant: 41 },
        { libelle: 'Total TTC', montant: 296, fort: true },
        { libelle: 'Déjà payé', montant: 96 },
        { libelle: 'Net à payer', montant: 200, fort: true },
      ],
      pieces: ['bon-de-livraison.pdf'],
    });
    expect(u?.lignes[0]).toEqual({
      numero: '1',
      designation: 'Vis 5 × 50',
      details: ['Réf. V550', 'Acier zingué, tête fraisée', 'Livré en deux colis'],
      quantite: 400,
      unite: '',
      // 50 € les 100
      prix: 0.5,
      taux: 20,
      montant: 200,
    });
    expect(u?.lignes[1]).toMatchObject({ quantite: 1.5, unite: 'h', prix: 33.3333 });
  });

  it('montre les mêmes montants que ceux qui servent à la comptabilité', () => {
    let vues = 0;
    let avecHt = 0;
    for (const { nom, xml } of [
      ...FACTURES_XML,
      { nom: 'UBL complète', xml: UBL_COMPLETE },
      { nom: 'CII complète', xml: CII_COMPLETE },
    ]) {
      const compta = parseEInvoice(xml, '');
      if (!compta) continue;
      const F = lireFactureXml(xml);
      expect(F, nom).toMatchObject({
        numero: compta.numero,
        date: compta.date,
        echeance: compta.echeance,
        devise: compta.devise,
      });
      expect(F?.vendeur.nom, nom).toBe(compta.fournisseur.replace(/\s+/g, ' '));
      const lu = (libelle: string): number | null => {
        const m = F?.totaux.find((t) => t.libelle === libelle)?.montant;
        return m == null ? null : r2(m);
      };
      // un montant absent de la facture est déduit par la comptabilité, jamais inventé ici
      if (lu('Total HT') != null) {
        expect(lu('Total HT'), nom).toBe(compta.ht);
        avecHt++;
      }
      expect(lu('Total TTC'), nom).toBe(compta.ttc);
      if (nom === 'UBL complète') {
        // Écart connu, repris de la v1 : quand une facture UBL donne sa TVA dans deux
        // monnaies, la comptabilité retient la première, ici en dollars. La version
        // lisible montre celle de la facture (la v1 fait ce choix, mais en CII seulement).
        expect(compta.tva).toBe(99.99);
        expect(lu('Total TVA')).toBe(41);
      } else if (lu('Total TVA') != null) expect(lu('Total TVA'), nom).toBe(compta.tva);
      vues++;
    }
    expect(vues).toBeGreaterThan(6);
    expect(avecHt).toBeGreaterThan(4);
  });

  it('un avoir, une devise étrangère, une unité inconnue : dits tels quels', () => {
    const avoir = UBL_COMPLETE.replaceAll('InvoiceLine', 'CreditNoteLine')
      .replaceAll('InvoicedQuantity', 'CreditedQuantity')
      .replace(/<(\/?)Invoice/g, '<$1CreditNote')
      .replace(
        'InvoiceTypeCode>380</cbc:InvoiceTypeCode',
        'CreditNoteTypeCode>381</cbc:CreditNoteTypeCode',
      )
      .replaceAll('unitCode="HUR"', 'unitCode="ZZZ"');
    const F = lireFactureXml(avoir);
    expect(F).toMatchObject({ titre: 'Avoir', numero: 'FA-2026-118' });
    expect(F?.lignes[1]?.unite).toBe('ZZZ');
    expect(F?.lignes).toHaveLength(2);
  });

  it('ce qui n’est pas une facture est refusé, même piégé', () => {
    for (const xml of [
      '',
      'bonjour',
      '<html><body/></html>',
      '<Invoice/>',
      '<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><Invoice><LegalMonetaryTotal>&a;</LegalMonetaryTotal></Invoice>',
      // des éléments emboîtés sans fin : la pile ne doit pas faire tomber le serveur
      '<Invoice>' + '<a>'.repeat(200_000),
      '<Invoice>' + '<a>'.repeat(50_000) + '</a>'.repeat(50_000) + '</Invoice>',
    ])
      expect(lireFactureXml(xml), xml.slice(0, 40)).toBeNull();
  });
});

describe('la facture lisible en PDF', () => {
  const dessiner = (xml: string): { pages: string[][]; positions: number[]; nom: string } => {
    const F = lireFactureXml(xml);
    if (!F) throw new Error('pas une facture');
    const f = feuille();
    const R = factureLisiblePdf(f.nouveau, F);
    if (!R.ok) throw new Error(R.erreur);
    return { ...f, nom: R.nom };
  };

  it('porte tout ce qu’il faut pour vérifier la ventilation', () => {
    const { pages, nom } = dessiner(UBL_COMPLETE);
    expect(nom).toBe('Facture Quincaillerie Dupré & Fils FA-2026-118.pdf');
    const texte = pages.flat();
    for (const t of [
      'FACTURE',
      'N° FA-2026-118',
      'Vis 5 × 50',
      '400',
      '0,50 €',
      '20 %',
      '200,00 €',
      '1,5 h',
      '33,3333 €',
      'Total des lignes',
      '-10,00 €',
      'Net à payer',
      'BC-77',
    ])
      expect(texte, t).toContain(t);
    expect(texte.join('')).toContain('IBAN : FR7600000000000000000001234');
  });

  it('une très longue facture passe à la page suivante, sans rien écrire hors de la feuille', () => {
    const [ligne = ''] =
      /<cac:InvoiceLine><cbc:ID>1[\s\S]*?<\/cac:InvoiceLine>/.exec(UBL_COMPLETE) ?? [];
    const longue = UBL_COMPLETE.replace(
      ligne,
      ligne.replace('tête fraisée', 'mot '.repeat(900)) + ligne.repeat(2100),
    );
    const F = lireFactureXml(longue);
    expect(F?.lignes).toHaveLength(2000);
    expect(F?.lignesEnPlus).toBe(102);
    const { pages, positions } = dessiner(longue);
    expect(pages.length).toBeGreaterThan(20);
    expect(Math.max(...positions)).toBeLessThan(290);
    // les titres du tableau reviennent en haut de chaque page
    expect(pages[1]).toContain('Désignation');
    expect(pages.flat().join(' ')).toContain('102 autres lignes');
  });

  it('un caractère que la police ne connaît pas ne brouille pas la ligne', () => {
    expect(ecrivable('Œuvre à 5 € — l’été\u202f!')).toBe('Œuvre à 5 € — l’été !');
    expect(ecrivable('Kraków → Łódź ≥ 3')).toBe('Kraków -> ?ódz >= 3');
    expect(ecrivable('中文\u0007 ok')).toBe('?? ok');
  });
});
