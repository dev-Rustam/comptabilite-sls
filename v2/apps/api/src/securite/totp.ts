import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Double authentification par code à 6 chiffres (TOTP, RFC 6238), reprise de
 * la v1 : SHA-1, un code toutes les 30 secondes, tolérance d'un pas avant et
 * après, et un code déjà accepté ne ressert pas.
 */

/** Usage de la clé qui chiffre les secrets de double authentification gardés en base (voir `Secrets`). */
export const USAGE_TOTP = 'secret-totp';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function b32enc(octets: Uint8Array): string {
  let bits = 0;
  let val = 0;
  let out = '';
  for (const x of octets) {
    val = (val << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}

export function b32dec(texte: string): Buffer {
  let bits = 0;
  let val = 0;
  const out: number[] = [];
  for (const ch of texte.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    val = (val << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Le code à 6 chiffres d'un pas donné. */
export function hotp(secret: string, pas: number): string {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(pas));
  const h = createHmac('sha1', b32dec(secret)).update(b).digest();
  const o = (h[h.length - 1] as number) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

/** Le pas en cours : un toutes les 30 secondes. */
export const pasActuel = (maintenant: number): number => Math.floor(maintenant / 30000);

/**
 * Vérifie un code.
 *
 * @param dernierPas dernier pas déjà accepté pour ce compte (0 si aucun)
 * @returns le pas accepté, à garder comme nouveau « dernier pas », ou `null` si le code est faux
 */
export function verifierCode(
  secret: string,
  code: unknown,
  dernierPas: number,
  maintenant: number,
): number | null {
  const c = (typeof code === 'string' || typeof code === 'number' ? String(code) : '').replace(
    /\s/g,
    '',
  );
  if (!secret || !/^\d{6}$/.test(c)) return null;
  const pas = pasActuel(maintenant);
  for (const d of [-1, 0, 1]) {
    const p = pas + d;
    if (p <= dernierPas) continue;
    if (timingSafeEqual(Buffer.from(hotp(secret, p)), Buffer.from(c))) return p;
  }
  return null;
}

/** Un nouveau secret (20 octets au hasard, en base 32). */
export const nouveauSecret = (): string => b32enc(randomBytes(20));

/** L'adresse à mettre dans le QR code de l'application d'authentification. */
export function adresseOtp(identifiant: string, secret: string): string {
  const etiquette = encodeURIComponent('Ma compta:' + identifiant);
  return `otpauth://totp/${etiquette}?secret=${secret}&issuer=${encodeURIComponent('Ma compta')}&algorithm=SHA1&digits=6&period=30`;
}

/** Dix codes de secours, au format `XXXXX-XXXXX`. */
export const nouveauxCodesSecours = (): string[] =>
  Array.from({ length: 10 }, () =>
    randomBytes(5)
      .toString('hex')
      .toUpperCase()
      .replace(/(.{5})(.{5})/, '$1-$2'),
  );

/** Empreinte d'un code de secours : SHA-256 du code sans espace ni tiret, en majuscules (comme en v1). */
export const empreinteCodeSecours = (code: unknown): string =>
  createHash('sha256')
    .update(
      (typeof code === 'string' || typeof code === 'number' ? String(code) : '')
        .replace(/[\s-]/g, '')
        .toUpperCase(),
    )
    .digest('hex');
