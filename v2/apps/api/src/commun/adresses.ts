import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { Secrets } from '../securite/secrets';

/** En-têtes par lesquels le site transmet l'adresse de la personne à l'API. */
export const ENTETE_IP = 'x-compta-ip';
export const ENTETE_IP_SIGNATURE = 'x-compta-ip-signature';
const USAGE = 'adresse-client';
/** Une adresse transmise n'est crue que quelques minutes. */
const VALIDITE = 5 * 60_000;

/**
 * L'adresse réelle de la personne qui fait la requête.
 *
 * - En production, le navigateur parle au site, qui parle à l'API. Le site lit
 *   l'adresse comme en v1 (la dernière de `X-Forwarded-For`, celle ajoutée par
 *   le proxy de Coolify : la première peut être inventée par un attaquant) et
 *   la transmet à l'API dans un en-tête daté et signé avec le secret de
 *   l'application.
 * - Sans signature valide, l'API applique elle-même la règle de la v1.
 */
@Injectable()
export class Adresses {
  constructor(private readonly secrets: Secrets) {}

  de(requete: Request): string {
    const transmise = requete.headers[ENTETE_IP];
    if (
      typeof transmise === 'string' &&
      this.secrets.signatureValide(transmise, requete.headers[ENTETE_IP_SIGNATURE], USAGE)
    ) {
      const [ip = '', instant = ''] = transmise.split('|');
      if (Math.abs(Date.now() - Number(instant)) < VALIDITE) return propre(ip);
    }
    return propre(
      derniereAdresse(requete.headers['x-forwarded-for']) ?? requete.socket.remoteAddress ?? '',
    );
  }

  /** Les deux en-têtes que le site envoie pour transmettre une adresse. */
  entetes(ip: string, maintenant = Date.now()): Record<string, string> {
    const valeur = `${propre(ip)}|${maintenant}`;
    return { [ENTETE_IP]: valeur, [ENTETE_IP_SIGNATURE]: this.secrets.signer(valeur, USAGE) };
  }
}

/** La dernière adresse de `X-Forwarded-For` : celle ajoutée par le proxy (règle de la v1). */
export function derniereAdresse(entete: string | string[] | undefined): string | undefined {
  const liste = (Array.isArray(entete) ? entete.join(',') : (entete ?? ''))
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return liste[liste.length - 1];
}

/** Une adresse sert de clé dans Redis : on ne garde que ce qu'une adresse IP peut contenir. */
const propre = (ip: string): string => ip.replace(/[^0-9a-fA-F:.]/g, '').slice(0, 64) || 'inconnue';
