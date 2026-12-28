import type { Cadre } from '@compta/engine';

/** Côté le plus long d'un logo envoyé, en points : net à l'impression, léger à dessiner. */
const COTE_LOGO = 900;

/** Une image ramenée à une taille raisonnable, en PNG (la transparence est gardée). */
export async function enPng(
  source: CanvasImageSource,
  largeur: number,
  hauteur: number,
  cote = COTE_LOGO,
): Promise<Uint8Array> {
  const k = Math.min(1, cote / Math.max(largeur, hauteur));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(largeur * k));
  c.height = Math.max(1, Math.round(hauteur * k));
  const x = c.getContext('2d');
  if (!x) throw new Error('image impossible à préparer');
  x.imageSmoothingQuality = 'high';
  x.drawImage(source, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  if (!blob) throw new Error('image impossible à préparer');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Ouvre une photo ou une image choisie (dans le sens où elle a été prise). */
export async function ouvrirImage(
  f: Blob,
): Promise<{ image: HTMLImageElement; largeur: number; hauteur: number }> {
  const adresse = URL.createObjectURL(f);
  try {
    const image = new Image();
    image.src = adresse;
    await image.decode();
    if (!image.naturalWidth) throw new Error('image vide');
    return { image, largeur: image.naturalWidth, hauteur: image.naturalHeight };
  } finally {
    // l'image décodée reste en mémoire : l'adresse ne sert plus
    setTimeout(() => URL.revokeObjectURL(adresse), 10_000);
  }
}

/** Découpe une partie d'une image et retire ses marges unies ; rend un PNG et la couleur du fond. */
export async function decouper(
  source: HTMLCanvasElement,
  c: Cadre,
): Promise<{ png: Uint8Array; fond: string }> {
  const x0 = Math.max(0, Math.round(c.x));
  const y0 = Math.max(0, Math.round(c.y));
  const l = Math.max(1, Math.min(source.width - x0, Math.round(c.l)));
  const h = Math.max(1, Math.min(source.height - y0, Math.round(c.h)));
  const x = source.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('image impossible à découper');
  const { data } = x.getImageData(x0, y0, l, h);
  const point = (i: number, j: number): [number, number, number] => {
    const k = (j * l + i) * 4;
    return [data[k] ?? 255, data[k + 1] ?? 255, data[k + 2] ?? 255];
  };
  const [r, v, b] = point(0, 0);
  const dehors = (i: number, j: number): boolean => {
    const p = point(i, j);
    return Math.abs(p[0] - r) + Math.abs(p[1] - v) + Math.abs(p[2] - b) < 40;
  };
  const colonneVide = (i: number): boolean => {
    for (let j = 0; j < h; j++) if (!dehors(i, j)) return false;
    return true;
  };
  const ligneVide = (j: number): boolean => {
    for (let i = 0; i < l; i++) if (!dehors(i, j)) return false;
    return true;
  };
  let [gauche, droite, haut, bas] = [0, l - 1, 0, h - 1];
  while (gauche < droite && colonneVide(gauche)) gauche++;
  while (droite > gauche && colonneVide(droite)) droite--;
  while (haut < bas && ligneVide(haut)) haut++;
  while (bas > haut && ligneVide(bas)) bas--;
  const vide = droite - gauche < 3 || bas - haut < 3;
  const [px, py, pl, ph] = vide
    ? [0, 0, l, h]
    : [gauche, haut, droite - gauche + 1, bas - haut + 1];
  const morceau = document.createElement('canvas');
  morceau.width = pl;
  morceau.height = ph;
  morceau.getContext('2d')?.drawImage(source, x0 + px, y0 + py, pl, ph, 0, 0, pl, ph);
  const hex = (n: number): string => n.toString(16).padStart(2, '0');
  return { png: await enPng(morceau, pl, ph), fond: '#' + hex(r) + hex(v) + hex(b) };
}
