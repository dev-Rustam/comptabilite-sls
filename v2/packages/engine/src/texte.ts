/**
 * Texte : comparaison sans accents ni majuscules, tri français, montants en euros.
 */
import { r2, type Nombre } from './nombres';

/** Minuscules, sans accents, espaces simples : pour chercher et comparer. */
export const normTxt = (t: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Ce qui reconnaît un même client ou fournisseur : son nom sans accents, majuscules ni ponctuation. */
export const cleTiers = (nom: unknown): string =>
  normTxt(nom)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Ordre alphabétique français. La v1 triait avec la langue du navigateur ;
 * la v2 fixe le français pour donner le même ordre partout.
 */
export const cmp = (a: string, b: string): number => a.localeCompare(b, 'fr');

const FORMAT_EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

/** Montant en euros à la française : 1 234,56 €. */
export const eur = (n: Nombre): string => FORMAT_EUR.format(r2(n));

/** Remplace chaque montant en euros d'une phrase : « Collectée 120,00 € » devient « Collectée •••• € ». */
export const cacherMontants = (texte: string): string =>
  texte.replace(/-?\d[\d\u202f\u00a0]*(?:,\d+)?[\u202f\u00a0 ]?€/g, '••••\u00a0€');

const FORMAT_2 = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Montant dans la monnaie d'une facture, donnée par son code : 1 234,56 USD. */
export const montantEnMonnaie = (n: Nombre, monnaie: string): string =>
  FORMAT_2.format(r2(n)) + '\u00a0' + monnaie;

/** Montant à deux décimales avec des espaces simples (pour les PDF) : 1 234,56. */
export const montantPdf = (n: Nombre): string =>
  FORMAT_2.format(r2(n)).replace(/[\u202f\u00a0]/g, ' ');
