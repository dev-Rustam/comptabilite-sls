'use client';

import { ouvrirFlux } from './api';

/** Sans rien recevoir pendant ce temps (l'API donne signe de vie toutes les 25 s), elle est morte. */
const SILENCE = 60_000;
/** Une liaison qui a tenu ce temps-là marchait : la suivante se rouvre sans attendre. */
const TENUE = 10_000;
const ATTENTE_MAX = 60_000;

/**
 * Une liaison ouverte avec l'API, partagée par tout ce qui l'écoute dans la page. Elle prévient qu'il
 * y a du nouveau ; à chacun de relire ce qu'il montre.
 *
 * Elle n'est ouverte que si l'onglet du navigateur est affiché, et se rouvre toute seule. (Pas
 * d'`EventSource` : il ne peut pas envoyer l'en-tête qui dit quel écran est montré, voir `api.ts`.)
 */
class Liaison {
  private readonly ecouteurs = new Set<() => void>();
  private arret: AbortController | null = null;
  private prochaine: ReturnType<typeof setTimeout> | undefined;
  private rates = 0;
  ouverte = false;

  constructor(private readonly chemin: string) {}

  ecouter(ecouteur: () => void): () => void {
    this.ecouteurs.add(ecouteur);
    if (this.ecouteurs.size === 1) {
      document.addEventListener('visibilitychange', this.suivreOnglet);
      this.suivreOnglet();
    }
    return () => {
      this.ecouteurs.delete(ecouteur);
      if (this.ecouteurs.size) return;
      document.removeEventListener('visibilitychange', this.suivreOnglet);
      this.fermer();
    };
  }

  private readonly suivreOnglet = (): void => {
    if (document.hidden) this.fermer();
    else void this.ouvrir();
  };

  private fermer(): void {
    clearTimeout(this.prochaine);
    this.arret?.abort();
    this.arret = null;
    this.ouverte = false;
    this.rates = 0;
  }

  private async ouvrir(): Promise<void> {
    if (this.arret) return;
    clearTimeout(this.prochaine);
    const arret = new AbortController();
    this.arret = arret;
    const debut = Date.now();
    let silence: ReturnType<typeof setTimeout> | undefined;
    const vivante = (): void => {
      clearTimeout(silence);
      silence = setTimeout(() => arret.abort(), SILENCE);
    };
    vivante();
    try {
      for await (const message of messagesDuFlux(await ouvrirFlux(this.chemin, arret.signal))) {
        vivante();
        if (message === 'vivant' || arret.signal.aborted) continue;
        // « ouvert » compte aussi : quelque chose a pu changer pendant qu'on n'écoutait pas
        this.ouverte = true;
        for (const prevenir of [...this.ecouteurs]) prevenir();
      }
    } catch {
      // coupure, serveur qui redémarre… : les pages se relisent régulièrement en attendant
    }
    clearTimeout(silence);
    // fermée exprès entre-temps
    if (this.arret !== arret) return;
    this.arret = null;
    this.ouverte = false;
    this.rates = Date.now() - debut > TENUE ? 0 : this.rates + 1;
    // chacun son moment : après un redémarrage, les pages ne reviennent pas toutes ensemble
    const attente = Math.min(ATTENTE_MAX, 1000 * 2 ** this.rates) * (0.5 + Math.random() / 2);
    this.prochaine = setTimeout(this.suivreOnglet, attente);
  }
}

/** Les messages d'un flux `text/event-stream`, un par ligne « data: … ». */
async function* messagesDuFlux(flux: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const lecteur = flux.getReader();
  const decodeur = new TextDecoder();
  let reste = '';
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) return;
    const lignes = (reste + decodeur.decode(value, { stream: true })).split('\n');
    reste = lignes.pop() ?? '';
    for (const ligne of lignes) if (ligne.startsWith('data: ')) yield ligne.slice(6);
  }
}

const liaisons = new Map<string, Liaison>();

/** La liaison d'une adresse : une seule par page, quel que soit le nombre d'écouteurs. */
export function liaison(chemin: string): Pick<Liaison, 'ecouter' | 'ouverte'> {
  let l = liaisons.get(chemin);
  if (!l) liaisons.set(chemin, (l = new Liaison(chemin)));
  return l;
}
