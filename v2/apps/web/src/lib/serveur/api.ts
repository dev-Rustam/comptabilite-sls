import 'server-only';
import { createHmac, hkdfSync } from 'node:crypto';

/**
 * Le lien entre le site et l'API.
 *
 * Le navigateur ne parle jamais à l'API : il parle au site, qui relaie. Le
 * site ajoute le jeton de la session (gardé dans le cookie chiffré) et
 * l'adresse réelle de la personne, datée et signée, pour que l'API applique
 * ses limites par adresse.
 */

/** Adresse de l'API, vue depuis le serveur du site (`API_URL`, ou l'API locale). */
export const adresseApi = (): string =>
  (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

/** En-têtes par lesquels le site transmet l'adresse de la personne à l'API. */
export const ENTETE_IP = 'x-compta-ip';
export const ENTETE_IP_SIGNATURE = 'x-compta-ip-signature';
/** En-tête exigé sur toute écriture (anti-CSRF, comme en v1). */
export const ENTETE_ECRITURE = 'x-compta';

let cle: Buffer | undefined;
/** Même clé que l'API : dérivée du secret de l'application, pour ce seul usage. */
function cleAdresse(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET manque : le site ne peut pas parler à l’API.');
  cle ??= Buffer.from(hkdfSync('sha256', secret, 'ma-compta-v2', 'adresse-client', 32));
  return cle;
}

/** Une adresse sert de clé de comptage : on ne garde que ce qu'une adresse IP peut contenir. */
const propre = (ip: string): string => ip.replace(/[^0-9a-fA-F:.]/g, '').slice(0, 64) || 'inconnue';

/**
 * L'adresse réelle de la personne : la dernière de `X-Forwarded-For`, celle
 * ajoutée par le proxy de Coolify (règle de la v1 : les précédentes peuvent
 * être inventées par un attaquant). Sans proxy, Next y met l'adresse de la
 * connexion.
 */
export function adresseClient(entetes: Headers): string {
  const liste = (entetes.get('x-forwarded-for') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return propre(liste[liste.length - 1] ?? '');
}

/** Les deux en-têtes, datés et signés, qui transmettent une adresse à l'API. */
export function entetesAdresse(ip: string, maintenant = Date.now()): Record<string, string> {
  const valeur = `${propre(ip)}|${maintenant}`;
  return {
    [ENTETE_IP]: valeur,
    [ENTETE_IP_SIGNATURE]: createHmac('sha256', cleAdresse()).update(valeur).digest('base64url'),
  };
}

export interface Appel {
  methode?: string;
  /** Jeton de la session, pour les routes qui en demandent une. */
  jeton?: string;
  /** En-têtes de la requête reçue par le site : on y lit l'adresse et le navigateur. */
  entetes: Headers;
  /** Corps déjà prêt (octets ou texte) et son type. */
  corps?: BodyInit | null;
  type?: string;
  /** Autres en-têtes à transmettre tels quels. */
  autres?: Record<string, string>;
  /** Coupe l'appel, même une fois la réponse commencée. */
  signal?: AbortSignal;
}

/** Appelle l'API depuis le serveur du site. */
export function appelApi(chemin: string, a: Appel): Promise<Response> {
  const entetes: Record<string, string> = {
    accept: 'application/json',
    ...entetesAdresse(adresseClient(a.entetes)),
    ...a.autres,
  };
  const navigateur = a.entetes.get('user-agent');
  if (navigateur) entetes['user-agent'] = navigateur;
  if (a.jeton) entetes.authorization = `Bearer ${a.jeton}`;
  if (a.type) entetes['content-type'] = a.type;
  return fetch(adresseApi() + chemin, {
    method: a.methode ?? 'GET',
    headers: entetes,
    body: a.corps ?? undefined,
    cache: 'no-store',
    redirect: 'manual',
    signal: a.signal,
  });
}

/** Envoie du JSON à l'API (écriture : l'en-tête anti-CSRF est celui que le site a exigé du navigateur). */
export function envoiApi(chemin: string, corps: unknown, a: Omit<Appel, 'corps' | 'type'>) {
  return appelApi(chemin, {
    ...a,
    methode: a.methode ?? 'POST',
    corps: JSON.stringify(corps ?? {}),
    type: 'application/json',
    autres: { [ENTETE_ECRITURE]: '1', ...a.autres },
  });
}
