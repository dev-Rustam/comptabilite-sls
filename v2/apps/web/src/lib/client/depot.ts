import type { SaisieDepot } from '@compta/engine';
import { ErreurApi, MESSAGES_APPEL } from './api';
import { ouvrirImage } from './images';

/** Appels de la page de dépôt : un lien temporaire, sans session. */
export interface AccueilDepot {
  societe: string;
  /** À qui le lien est destiné ; vide : chacun écrit son nom. */
  nom: string;
  expireLe: string;
}

/** Le jeton est après le « # » : le navigateur ne l'envoie jamais dans l'adresse. */
export const jetonDuLien = (): string => window.location.hash.slice(1);
export const adresseDuLien = (jeton: string): string => `${window.location.origin}/depot#${jeton}`;

async function demander<T>(init: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/depot', { credentials: 'omit', cache: 'no-store', ...init });
  } catch {
    throw new ErreurApi(0, 'unavailable', MESSAGES_APPEL.injoignable);
  }
  const corps = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!r.ok)
    throw new ErreurApi(r.status, corps.error ?? 'server', corps.message ?? 'Envoi impossible');
  return corps as T;
}

export const ouvrirLien = (jeton: string): Promise<AccueilDepot> =>
  demander({ headers: { 'X-Depot': jeton } });

/** Côté le plus long d'une photo envoyée, en points : le ticket reste lisible, l'envoi est rapide. */
const COTE_PHOTO = 2400;

/** Allège une photo de téléphone. Une image que le navigateur n'ouvre pas part telle quelle. */
async function alleger(f: File): Promise<File> {
  if (!f.type.startsWith('image/') || f.size < 600_000) return f;
  try {
    const { image, largeur, hauteur } = await ouvrirImage(f);
    const k = Math.min(1, COTE_PHOTO / Math.max(largeur, hauteur));
    const c = document.createElement('canvas');
    c.width = Math.round(largeur * k);
    c.height = Math.round(hauteur * k);
    c.getContext('2d')?.drawImage(image, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob || blob.size >= f.size) return f;
    return new File([blob], f.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return f;
  }
}

export async function envoyerDepot(jeton: string, f: File, saisie: SaisieDepot): Promise<void> {
  const fichier = await alleger(f);
  await demander({
    method: 'POST',
    headers: {
      'X-Compta': '1',
      'X-Depot': jeton,
      'X-Depot-Saisie': encodeURIComponent(JSON.stringify(saisie)),
      'X-Filename': encodeURIComponent(fichier.name || 'ticket.jpg'),
      'Content-Type': fichier.type || 'application/octet-stream',
    },
    body: fichier,
  });
}
