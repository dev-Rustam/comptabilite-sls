import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { chargerV1 } from '../../test/v1-serveur';
import {
  adresseOtp,
  b32dec,
  b32enc,
  empreinteCodeSecours,
  hotp,
  nouveauSecret,
  nouveauxCodesSecours,
  pasActuel,
  verifierCode,
} from './totp';

interface CompteV1 {
  totp?: { secret?: string; last?: number; recovery?: string[] };
}
interface TotpV1 {
  b32enc: (b: Buffer) => string;
  b32dec: (s: string) => Buffer;
  hotp: (secret: string, pas: number) => string;
  checkTotp: (a: CompteV1, code: unknown, secret?: string) => boolean;
  useRecovery: (a: CompteV1, code: unknown) => boolean;
}

describe('double authentification (TOTP)', () => {
  const v1 = chargerV1<TotpV1 & Record<string, unknown>>(
    ['B32', 'b32enc', 'b32dec', 'hotp', 'checkTotp', 'useRecovery'],
    { crypto, BigInt },
  );

  it('donne les codes de la norme (RFC 6238, SHA-1)', () => {
    const secret = b32enc(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    // les 6 derniers chiffres des codes à 8 chiffres donnés en annexe de la RFC
    expect(hotp(secret, pasActuel(59_000))).toBe('287082');
    expect(hotp(secret, pasActuel(1111111109_000))).toBe('081804');
    expect(hotp(secret, pasActuel(1234567890_000))).toBe('005924');
    expect(hotp(secret, pasActuel(2000000000_000))).toBe('279037');
  });

  it('base 32 et codes identiques à la v1', () => {
    for (let i = 0; i < 200; i++) {
      const octets = crypto.randomBytes(1 + (i % 33));
      expect(b32enc(octets)).toBe(v1.b32enc(octets));
      expect(b32dec(b32enc(octets))).toEqual(octets);
      expect([...b32dec(b32enc(octets).toLowerCase() + '==')]).toEqual([
        ...v1.b32dec(b32enc(octets).toLowerCase() + '=='),
      ]);
      const secret = nouveauSecret();
      const pas = Math.floor(Math.random() * 1e8);
      expect(hotp(secret, pas)).toBe(v1.hotp(secret, pas));
    }
    expect(nouveauSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('accepte le code du moment, du pas précédent et du suivant, jamais deux fois', () => {
    const secret = nouveauSecret();
    const maintenant = Date.now();
    const pas = pasActuel(maintenant);
    for (const decalage of [-2, -1, 0, 1, 2]) {
      const code = hotp(secret, pas + decalage);
      const attendu = Math.abs(decalage) <= 1 ? pas + decalage : null;
      expect(verifierCode(secret, code, 0, maintenant), String(decalage)).toBe(attendu);
      // la v1 lit l'heure elle-même : même réponse au même instant
      const compte: CompteV1 = { totp: { secret, last: 0 } };
      if (pasActuel(Date.now()) === pas) {
        expect(v1.checkTotp(compte, code), String(decalage)).toBe(attendu !== null);
      }
    }
    const code = hotp(secret, pas);
    expect(verifierCode(secret, code, pas, maintenant)).toBeNull();
    expect(verifierCode(secret, code, pas - 1, maintenant)).toBe(pas);
    // espaces tolérés, tout le reste refusé
    expect(verifierCode(secret, ` ${code.slice(0, 3)} ${code.slice(3)} `, 0, maintenant)).toBe(pas);
    for (const faux of ['', '12345', '1234567', 'abcdef', null, undefined, {}, 123]) {
      expect(verifierCode(secret, faux, 0, maintenant)).toBeNull();
    }
    expect(verifierCode('', code, 0, maintenant)).toBeNull();
  });

  it('codes de secours : même empreinte que la v1', () => {
    const codes = nouveauxCodesSecours();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/);
      // la v1 garde le SHA-256 du code sans tiret
      const garde = crypto.createHash('sha256').update(code.replace('-', '')).digest('hex');
      expect(empreinteCodeSecours(code)).toBe(garde);
      expect(empreinteCodeSecours(' ' + code.toLowerCase().replace('-', ' ') + ' ')).toBe(garde);
      const compte: CompteV1 = { totp: { recovery: [garde] } };
      expect(v1.useRecovery(compte, code)).toBe(true);
      expect(compte.totp?.recovery).toEqual([]);
    }
    expect(empreinteCodeSecours(null)).toBe(empreinteCodeSecours(''));
  });

  it('adresse du QR code identique à la v1', () => {
    expect(adresseOtp('camille@exemple.fr', 'ABCDEFGH')).toBe(
      'otpauth://totp/Ma%20compta%3Acamille%40exemple.fr?secret=ABCDEFGH&issuer=Ma%20compta&algorithm=SHA1&digits=6&period=30',
    );
  });
});
