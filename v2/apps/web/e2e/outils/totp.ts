import { createHmac } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(cle: string): Buffer {
  let bits = '';
  for (const c of cle.replace(/[\s=]/g, '').toUpperCase()) {
    bits += B32.indexOf(c).toString(2).padStart(5, '0');
  }
  const octets: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) octets.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(octets);
}

/**
 * Le code à 6 chiffres que donnerait une application d'authentification
 * (TOTP, RFC 6238 : SHA-1, un code toutes les 30 secondes).
 *
 * @param decalage nombre de pas de 30 secondes à ajouter (1 : le code suivant)
 */
export function codeTotp(cle: string, decalage = 0, maintenant = Date.now()): string {
  const pas = Buffer.alloc(8);
  pas.writeBigUInt64BE(BigInt(Math.floor(maintenant / 30_000) + decalage));
  const h = createHmac('sha1', base32(cle)).update(pas).digest();
  const o = (h[h.length - 1] ?? 0) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
