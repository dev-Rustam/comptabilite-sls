import { describe, expect, it } from 'vitest';
import {
  type PageFacture,
  type TexteLu,
  completerModele,
  couleursDominantes,
  modeleDepuisPage,
  refusModele,
} from '../src';

const t = (texte: string, x: number, y: number, h = 3.5, police = 'sans-serif'): TexteLu => ({
  texte,
  x,
  y,
  h,
  l: texte.length * h * 0.5,
  police,
});

// facture inventée : bandeau bleu, logo à droite, titre à gauche
const TEXTES: TexteLu[] = [
  t('FACTURE', 15, 20, 8),
  t('N° F-77', 15, 27),
  t('Atelier Exemple', 140, 45),
  t('Adresse de facturation', 15, 60),
  t('Menuiserie Exemple', 15, 66),
  t('Description', 17, 95),
  t('Quantité', 110, 95),
  t('Prix', 140, 95),
  t('unitaire', 148, 95),
  t('TVA', 165, 95),
  t('Montant HT', 176, 95),
  t('Vanne essai', 17, 103),
  t('2', 118, 103),
  t('Paiement sous 45 jours par virement bancaire.', 15, 150),
  t('IBAN FR76 0000 0000 0000', 15, 155),
  t('Merci de votre visite et à bientôt.', 15, 165),
  t('Tout retard entraîne des pénalités (art. L441-10 du Code de commerce) et une', 15, 270, 2.5),
  t('indemnité de 40 €. Aucun escompte en cas de paiement anticipé.', 15, 274, 2.5),
];
const page = (o: Partial<PageFacture> = {}): PageFacture => ({
  textes: TEXTES,
  images: [
    { x: 0, y: 0, l: 210, h: 297 },
    { x: 150, y: 8, l: 45, h: 18 },
  ],
  couleurs: ['#d9480f'],
  fond: (_x, y) => (y < 32 || (y > 88 && y < 97) ? '#1f4e79' : '#ffffff'),
  ...o,
});

describe('reprendre le style d’une facture importée', () => {
  it('retrouve le logo, la couleur, les colonnes, les places et les phrases', () => {
    const r = modeleDepuisPage(page());
    expect(r.modele).toMatchObject({
      couleur: '#1f4e79',
      entete: 'bandeau',
      tableau: 'plein',
      police: 'moderne',
      titrePlace: 'gauche',
      clientPlace: 'gauche',
      logoPlace: 'droite',
      logoLargeur: 45,
      colonneTva: true,
      titres: {
        desc: 'Description',
        qte: 'Quantité',
        pu: 'Prix unitaire',
        tva: 'TVA',
        total: 'Montant HT',
      },
      conditions: { texte: 'Paiement sous 45 jours par virement bancaire.' },
      message: { texte: 'Merci de votre visite et à bientôt.' },
      penalites: {
        texte:
          'Tout retard entraîne des pénalités (art. L441-10 du Code de commerce) et une indemnité de 40 €.',
      },
      escompte: { texte: 'Aucun escompte en cas de paiement anticipé.' },
    });
    expect(r.logo).toEqual({ x: 150, y: 8, l: 45, h: 18 });
    expect([...r.mentions].sort()).toEqual(['conditions', 'escompte', 'message', 'penalites']);
    expect(refusModele(r.modele)).toBeNull();
    // les phrases trouvées n'activent rien toutes seules : la question reste posée
    expect(completerModele(r.modele).conditions.actif).toBe(false);
  });

  it('une facture sans aplat donne un tableau à lignes et la couleur dominante', () => {
    const r = modeleDepuisPage(page({ fond: () => '#ffffff', images: [] }));
    expect(r.modele).toMatchObject({ couleur: '#d9480f', entete: 'simple', tableau: 'lignes' });
    expect(r.logo).toBeNull();
  });

  it('une photo sans texte ne donne que ses couleurs', () => {
    const r = modeleDepuisPage(page({ textes: [], images: [], fond: () => '#f1efe9' }));
    expect(r).toMatchObject({ logo: null, mentions: [], trouve: ['la couleur'] });
    expect(refusModele(r.modele)).toBeNull();
    const rien = modeleDepuisPage({ textes: [], images: [], couleurs: [], fond: () => '#ffffff' });
    expect(rien.trouve).toEqual([]);
    expect(completerModele(rien.modele).couleur).toBe('#0b0b0b');
  });

  it('les titres trop longs et les textes sans fin restent acceptables', () => {
    const r = modeleDepuisPage(
      page({
        textes: [
          t('Désignation des travaux et fournitures', 17, 95, 2),
          t('Total', 176, 95),
          t('Paiement comptant exigé à la livraison '.repeat(40), 15, 200, 0.2),
        ],
      }),
    );
    expect(refusModele(r.modele)).toBeNull();
  });

  it('classe les couleurs vives et oublie le noir, le blanc et les gris', () => {
    const pixels = (c: number[], n: number): number[] => Array.from({ length: n }, () => c).flat();
    expect(
      couleursDominantes([
        ...pixels([255, 255, 255, 255], 900),
        ...pixels([20, 20, 20, 255], 300),
        ...pixels([31, 78, 121, 255], 60),
        ...pixels([33, 80, 124, 255], 30),
        ...pixels([217, 72, 15, 255], 40),
        ...pixels([0, 200, 0, 0], 500),
      ]),
    ).toEqual(['#1f4e79', '#d9480f']);
    expect(couleursDominantes([])).toEqual([]);
  });
});
