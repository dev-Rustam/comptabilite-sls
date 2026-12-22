import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Configuration } from '../config/configuration';

/**
 * Tout ce qui dérive du secret de l'application (AUTH_SECRET) : une clé par
 * usage, pour qu'une clé ne serve jamais à deux choses.
 */
@Injectable()
export class Secrets {
  private readonly cles = new Map<string, Buffer>();

  constructor(private readonly configuration: Configuration) {}

  private cle(usage: string): Buffer {
    let c = this.cles.get(usage);
    if (!c) {
      c = Buffer.from(
        hkdfSync('sha256', this.configuration.env.AUTH_SECRET, 'ma-compta-v2', usage, 32),
      );
      this.cles.set(usage, c);
    }
    return c;
  }

  /** Chiffre un texte (AES-256-GCM). Sert aux secrets de double authentification. */
  chiffrer(clair: string, usage: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.cle(usage), iv);
    const corps = Buffer.concat([c.update(clair, 'utf8'), c.final()]);
    return [
      'v1',
      iv.toString('base64url'),
      c.getAuthTag().toString('base64url'),
      corps.toString('base64url'),
    ].join('.');
  }

  /** Déchiffre ce que `chiffrer` a produit ; `null` si le texte a été modifié ou si le secret a changé. */
  dechiffrer(chiffre: string | null | undefined, usage: string): string | null {
    const [version, iv, sceau, corps] = (chiffre ?? '').split('.');
    if (version !== 'v1' || !iv || !sceau || corps == null) return null;
    try {
      const d = createDecipheriv('aes-256-gcm', this.cle(usage), Buffer.from(iv, 'base64url'));
      d.setAuthTag(Buffer.from(sceau, 'base64url'));
      return Buffer.concat([d.update(Buffer.from(corps, 'base64url')), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  /** Signe un texte court (HMAC-SHA256). */
  signer(texte: string, usage: string): string {
    return createHmac('sha256', this.cle(usage)).update(texte).digest('base64url');
  }

  /** Vérifie une signature sans fuite de temps. */
  signatureValide(texte: string, signature: unknown, usage: string): boolean {
    if (typeof signature !== 'string') return false;
    const a = Buffer.from(this.signer(texte, usage));
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

/** Empreinte d'un jeton : seule l'empreinte est gardée en base, jamais le jeton. */
export const empreinte = (jeton: string): string =>
  createHash('sha256').update(jeton).digest('hex');

/** Un jeton au hasard (256 bits). */
export const nouveauJeton = (): string => randomBytes(32).toString('base64url');
