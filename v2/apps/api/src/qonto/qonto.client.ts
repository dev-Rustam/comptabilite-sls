import { Injectable } from '@nestjs/common';
import { Configuration } from '../config/configuration';
import { Reseau } from '../commun/reseau';
import { MESSAGES_QONTO, type PieceJointeQonto } from './qonto';

/** L'adresse de l'API officielle de Qonto (celle de la v1). */
export const QONTO_BASE = 'https://thirdparty.qonto.com';

/**
 * Taille maximale d'une pièce jointe téléchargée. Ce n'est pas une règle de
 * Qonto : un garde-fou, pour qu'un fichier énorme ne remplisse pas la mémoire
 * du serveur (la v1 n'en avait pas).
 */
export const TAILLE_PIECE_JOINTE_MAX = 50 * 1024 * 1024;

/**
 * Attente maximale quand Qonto demande de ralentir. La v1 attendait ce que
 * Qonto disait, sans limite ; ici la tâche ne reste jamais bloquée plus de
 * deux minutes par appel.
 */
const ATTENTE_MAX_MS = 120_000;

/** Qonto a répondu par une erreur. */
export class ErreurQonto extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Le contenu d'une réponse, sans jamais dépasser la taille permise. */
async function corps(reponse: Response, max: number): Promise<Buffer> {
  if (Number(reponse.headers.get('content-length')) > max)
    throw new Error(MESSAGES_QONTO.tropLourd);
  if (!reponse.body) return Buffer.from(await reponse.arrayBuffer());
  const morceaux: Buffer[] = [];
  let taille = 0;
  for await (const morceau of reponse.body as unknown as AsyncIterable<Uint8Array>) {
    taille += morceau.byteLength;
    // sortir de la boucle coupe le téléchargement
    if (taille > max) throw new Error(MESSAGES_QONTO.tropLourd);
    morceaux.push(Buffer.from(morceau));
  }
  return Buffer.concat(morceaux);
}

/**
 * Les appels à Qonto, repris de la v1 (`qget`, `qpages`, `qdownload`) : clé
 * dans l'en-tête `Authorization`, 30 secondes par appel, trois essais quand
 * Qonto demande de ralentir.
 */
@Injectable()
export class QontoClient {
  /** L'attente entre deux essais (remplacée dans les tests). */
  pause: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms));

  constructor(
    private readonly configuration: Configuration,
    private readonly reseau: Reseau,
  ) {}

  private async appeler(adresse: string, options: RequestInit): Promise<Response> {
    try {
      return await this.reseau.recuperer(adresse, options);
    } catch {
      // coupure, délai dépassé… (la v1 montrait le message technique, en anglais)
      throw new ErreurQonto(MESSAGES_QONTO.injoignable);
    }
  }

  /** Lit une adresse de l'API. */
  async lire<T>(chemin: string, essais = 3): Promise<T> {
    const r = await this.appeler(QONTO_BASE + chemin, {
      headers: { Authorization: this.configuration.qontoAuth, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 429 && essais > 1) {
      await this.pause(
        Math.min(1000 * (Number(r.headers.get('retry-after')) || 5), ATTENTE_MAX_MS),
      );
      return this.lire(chemin, essais - 1);
    }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      throw new ErreurQonto(
        `Qonto ${r.status} sur ${chemin.split('?')[0]}${t ? ' : ' + t.slice(0, 200) : ''}`,
        r.status,
      );
    }
    return (await r.json()) as T;
  }

  /** Lit toutes les pages d'une liste (100 pages de 100 au plus). */
  async pages<T>(chemin: string, cle: string): Promise<T[]> {
    const liste: T[] = [];
    let page: unknown = 1;
    for (let i = 0; i < 100; i++) {
      const j = await this.lire<Record<string, unknown>>(
        chemin + (chemin.includes('?') ? '&' : '?') + 'per_page=100&page=' + String(page),
      );
      liste.push(...((j[cle] as T[] | undefined) || []));
      const suivante = (j.meta as { next_page?: unknown } | null | undefined)?.next_page;
      if (!suivante) break;
      page = suivante;
    }
    return liste;
  }

  /** Télécharge une pièce jointe : ce que Qonto en dit, et son contenu. */
  async pieceJointe(id: string): Promise<{ piece: PieceJointeQonto; contenu: Buffer }> {
    const a = (
      await this.lire<{ attachment?: PieceJointeQonto }>(
        '/v2/attachments/' + encodeURIComponent(id),
      )
    ).attachment;
    if (!a?.url) throw new Error(MESSAGES_QONTO.sansLien);
    // le lien vient de Qonto : on n'y va qu'en HTTPS, et sans lui envoyer la clé
    let lien: URL | null;
    try {
      lien = new URL(a.url);
    } catch {
      lien = null;
    }
    if (lien?.protocol !== 'https:') throw new Error(MESSAGES_QONTO.sansLien);
    const r = await this.appeler(a.url, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(MESSAGES_QONTO.telechargement(r.status));
    let contenu: Buffer;
    try {
      contenu = await corps(r, TAILLE_PIECE_JOINTE_MAX);
    } catch (erreur) {
      if (erreur instanceof Error && erreur.message === MESSAGES_QONTO.tropLourd) throw erreur;
      throw new ErreurQonto(MESSAGES_QONTO.injoignable);
    }
    return { piece: a, contenu };
  }
}
