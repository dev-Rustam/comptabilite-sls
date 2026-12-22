/**
 * Types de fichiers acceptés et contrôle de leur contenu (repris de la v1).
 *
 * Le type servi vient de l'extension, jamais de ce que le navigateur annonce,
 * et le début du fichier doit correspondre à cette extension (« magic bytes ») :
 * un faux PDF est refusé.
 */

/** Taille maximale d'un fichier : 20 Mo, comme en v1. */
export const TAILLE_FICHIER_MAX = 20 * 1024 * 1024;

/** Identifiant d'un fichier déposé : 32 caractères hexadécimaux et son extension. */
export const ID_FICHIER = /^[a-f0-9]{32}\.[a-z0-9]{1,5}$/;

/** Extension → type servi. Un XML est servi comme du texte : le navigateur ne l'exécute pas. */
export const TYPES: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heic',
  '.gif': 'image/gif',
  '.xml': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.doc': 'application/msword',
  '.xls': 'application/vnd.ms-excel',
};

/** Word et Excel sont toujours servis en téléchargement, jamais affichés dans la page. */
export const EN_TELECHARGEMENT: ReadonlySet<string> = new Set(['.docx', '.xlsx', '.doc', '.xls']);

/** Politique posée sur tout fichier servi sauf les PDF : rien ne s'exécute, rien ne se charge. */
export const CSP_FICHIER =
  "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

/** L'extension d'un nom de fichier, en minuscules (`''` si elle n'a pas une forme simple). */
export function extension(nom: string): string {
  const point = nom.lastIndexOf('.');
  // comme `path.extname` : pas d'extension pour « .pdf » seul ou « a/b.c/d »
  const base = nom.slice(Math.max(nom.lastIndexOf('/'), nom.lastIndexOf('\\')) + 1);
  if (point < 0 || base.lastIndexOf('.') <= 0) return '';
  const ext = base.slice(base.lastIndexOf('.')).toLowerCase();
  return /^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '';
}

/** Le contenu correspond-il à l'extension ? */
export function contenuConforme(ext: string, b: Uint8Array): boolean {
  const octets = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  const h = octets.subarray(0, 16);
  const s = h.toString('latin1');
  switch (ext) {
    case '.pdf':
      return octets.subarray(0, 1024).toString('latin1').includes('%PDF-');
    case '.png':
      return h[0] === 0x89 && s.slice(1, 4) === 'PNG';
    case '.jpg':
    case '.jpeg':
      return h[0] === 0xff && h[1] === 0xd8;
    case '.gif':
      return s.startsWith('GIF8');
    case '.webp':
      return s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP';
    case '.heic':
    case '.heif':
      return s.slice(4, 8) === 'ftyp';
    case '.xml':
      return /^\s*(\ufeff)?\s*</.test(octets.subarray(0, 200).toString('utf8'));
    case '.docx':
    case '.xlsx':
      return s.startsWith('PK');
    case '.doc':
    case '.xls':
      return h[0] === 0xd0 && h[1] === 0xcf;
    default:
      return false;
  }
}
