import {
  type Cadre,
  type PageFacture,
  type PropositionModele,
  type TexteLu,
  couleursDominantes,
  modeleDepuisPage,
} from '@compta/engine';
import type { PDFPageProxy } from 'pdfjs-dist';
import { ouvrirImage } from './images';
import { ouvrirPdf } from './pdf';

/**
 * Lit le style d'une facture existante, dans le navigateur : la première page
 * est dessinée, puis le moteur propose un modèle. Le fichier n'est pas envoyé.
 */
export interface FactureImportee {
  /** La première page, en grand : le logo y est découpé. */
  image: HTMLCanvasElement;
  /** Points de l'image pour un millimètre de papier. */
  echelle: number;
  proposition: PropositionModele;
  couleurs: string[];
}

/** Largeur d'une page A4, en millimètres : toutes les mesures du moteur sont dans cette unité. */
const PAGE_MM = 210;
/** Largeur de l'image, en points (environ 240 points par pouce). */
const LARGEUR_IMAGE = 2000;

type Matrice = [number, number, number, number, number, number];
const fois = (a: Matrice, b: Matrice): Matrice => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const toile = (largeur: number, hauteur: number): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = Math.round(largeur);
  c.height = Math.round(hauteur);
  return c;
};
const pinceau = (c: HTMLCanvasElement): CanvasRenderingContext2D => {
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('image impossible à lire');
  return x;
};

/** Où sont les images de la page, en suivant les changements de repère du PDF. */
async function imagesDe(page: PDFPageProxy, vue: Matrice, mm: number): Promise<Cadre[]> {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { fnArray, argsArray } = await page.getOperatorList();
  const images: Cadre[] = [];
  const pile: Matrice[] = [];
  let repere = vue;
  fnArray.forEach((f, i) => {
    const args = argsArray[i] as unknown[] | null;
    if (f === OPS.save) pile.push(repere);
    else if (f === OPS.restore || f === OPS.paintFormXObjectEnd) repere = pile.pop() ?? vue;
    else if (f === OPS.transform) repere = fois(repere, args as unknown as Matrice);
    else if (f === OPS.paintFormXObjectBegin) {
      pile.push(repere);
      const m = args?.[0] as ArrayLike<number> | null | undefined;
      if (m) repere = fois(repere, Array.from(m) as Matrice);
    } else if (
      f === OPS.paintImageXObject ||
      f === OPS.paintInlineImageXObject ||
      f === OPS.paintImageMaskXObject
    ) {
      // une image occupe le carré de côté 1 du repère en cours
      const [a, b, c, d, e, g] = repere;
      const X = [e, e + a, e + c, e + a + c];
      const Y = [g, g + b, g + d, g + b + d];
      const x = Math.min(...X);
      const y = Math.min(...Y);
      images.push({
        x: x * mm,
        y: y * mm,
        l: (Math.max(...X) - x) * mm,
        h: (Math.max(...Y) - y) * mm,
      });
    }
  });
  return images;
}

async function lirePdf(octets: Uint8Array): Promise<{
  image: HTMLCanvasElement;
  textes: TexteLu[];
  images: Cadre[];
}> {
  const { pdf, detruire } = await ouvrirPdf(octets);
  try {
    const page = await pdf.getPage(1);
    const vue = page.getViewport({ scale: 1 });
    const mm = PAGE_MM / vue.width;
    const grande = page.getViewport({ scale: LARGEUR_IMAGE / vue.width });
    const image = toile(grande.width, grande.height);
    await page.render({ canvas: image, viewport: grande }).promise;
    const { items, styles } = await page.getTextContent();
    const textes = items.flatMap((it): TexteLu[] => {
      if (!('str' in it) || !it.str.trim()) return [];
      const t = it.transform as number[];
      const [x, y] = vue.convertToViewportPoint(t[4] ?? 0, t[5] ?? 0) as [number, number];
      return [
        {
          texte: it.str,
          x: x * mm,
          y: y * mm,
          l: it.width * mm,
          h: Math.hypot(t[2] ?? 0, t[3] ?? 0) * mm,
          police: styles[it.fontName]?.fontFamily ?? 'sans-serif',
        },
      ];
    });
    return { image, textes, images: await imagesDe(page, vue.transform as Matrice, mm) };
  } finally {
    detruire();
  }
}

export const MESSAGE_ILLISIBLE =
  'Ce fichier ne s’ouvre pas ici : choisis une facture en PDF, ou une photo en JPG ou en PNG.';

export async function lireFactureImportee(fichier: File): Promise<FactureImportee> {
  const octets = new Uint8Array(await fichier.arrayBuffer());
  const debut = new TextDecoder('latin1').decode(octets.subarray(0, 1024));
  let image: HTMLCanvasElement;
  let textes: TexteLu[] = [];
  let images: Cadre[] = [];
  if (debut.includes('%PDF-')) ({ image, textes, images } = await lirePdf(octets));
  else {
    const photo = await ouvrirImage(fichier);
    const l = Math.min(LARGEUR_IMAGE, photo.largeur);
    image = toile(l, (l * photo.hauteur) / photo.largeur);
    pinceau(image).drawImage(photo.image, 0, 0, image.width, image.height);
  }
  const echelle = image.width / PAGE_MM;

  // les couleurs se comptent sur une petite image, d'abord sans le logo ni les photos
  const petite = toile(300, (300 * image.height) / image.width);
  const x = pinceau(petite);
  x.drawImage(image, 0, 0, petite.width, petite.height);
  const lues = (): string[] =>
    couleursDominantes(x.getImageData(0, 0, petite.width, petite.height).data);
  const toutes = lues();
  const k = petite.width / PAGE_MM;
  for (const c of images) x.clearRect(c.x * k, c.y * k, c.l * k, c.h * k);
  const couleurs = [...new Set([...lues(), ...toutes])].slice(0, 6);

  const grand = pinceau(image);
  const page: PageFacture = {
    textes,
    images,
    couleurs,
    fond: (px, py) => {
      const [r = 255, v = 255, b = 255] = grand.getImageData(
        Math.min(image.width - 1, Math.max(0, Math.round(px * echelle))),
        Math.min(image.height - 1, Math.max(0, Math.round(py * echelle))),
        1,
        1,
      ).data;
      return '#' + [r, v, b].map((n) => n.toString(16).padStart(2, '0')).join('');
    },
  };
  return { image, echelle, proposition: modeleDepuisPage(page), couleurs };
}
