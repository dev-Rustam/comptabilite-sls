/**
 * Le logo d'une facture : une image PNG ou JPEG, reconnue à son contenu et
 * mesurée sans la décompresser. Ajouté par la v2.
 */

export interface LogoPdf {
  donnees: Uint8Array;
  format: 'PNG' | 'JPEG';
  /** En pixels. */
  largeur: number;
  hauteur: number;
}

/**
 * Limites d'un logo. L'écran réduit l'image avant de l'envoyer ; au-delà, elle
 * n'est pas dessinée : une image piégée ne doit pas pouvoir remplir la mémoire.
 */
export const LOGO_OCTETS_MAX = 2 * 1024 * 1024;
export const LOGO_COTE_MAX = 1600;

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function taillePng(o: Uint8Array): [number, number] | null {
  if (o.length < 24 || SIGNATURE_PNG.some((v, i) => o[i] !== v)) return null;
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  return [v.getUint32(16), v.getUint32(20)];
}

function tailleJpeg(o: Uint8Array): [number, number] | null {
  if (o[0] !== 0xff || o[1] !== 0xd8) return null;
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  let i = 2;
  while (i + 9 < o.length) {
    if (o[i] !== 0xff) return null;
    const marque = o[i + 1] as number;
    // début d'image (SOF0 à SOF15), sauf les tables qui portent un numéro voisin
    if (marque >= 0xc0 && marque <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marque))
      return [v.getUint16(i + 7), v.getUint16(i + 5)];
    i += marque === 0xff ? 1 : 2 + v.getUint16(i + 2);
  }
  return null;
}

/** L'image d'un logo prête à dessiner, ou `null` si elle n'est pas utilisable. */
export function lireLogo(donnees: Uint8Array): LogoPdf | null {
  if (donnees.length > LOGO_OCTETS_MAX) return null;
  const png = taillePng(donnees);
  const taille = png ?? tailleJpeg(donnees);
  if (!taille) return null;
  const [largeur, hauteur] = taille;
  if (!largeur || !hauteur || Math.max(largeur, hauteur) > LOGO_COTE_MAX) return null;
  return { donnees, format: png ? 'PNG' : 'JPEG', largeur, hauteur };
}
