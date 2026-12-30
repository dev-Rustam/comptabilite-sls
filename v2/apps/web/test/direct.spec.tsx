// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useArrivee } from '@/components/support/annonce';
import { liaison } from '@/lib/client/direct';
import { useSuivi } from '@/lib/client/suivi';
import type { MessageArrive } from '@/lib/support';

/** Un serveur inventé : il tient les flux ouverts, et compte les lectures. */
class Serveur {
  flux: ReadableStreamDefaultController<Uint8Array>[] = [];
  coupes = 0;
  lectures = 0;
  bloque = false;

  readonly fetch = (adresse: string, init?: RequestInit): Promise<Response> => {
    if (!adresse.endsWith('/direct')) {
      this.lectures++;
      return Promise.resolve(Response.json({ n: this.lectures }));
    }
    if (this.bloque) return Promise.reject(new TypeError('réseau coupé'));
    const corps = new ReadableStream<Uint8Array>({
      start: (c) => {
        this.flux.push(c);
        init?.signal?.addEventListener('abort', () => {
          this.coupes++;
          c.error(new DOMException('coupé', 'AbortError'));
        });
      },
    });
    return Promise.resolve(new Response(corps));
  };

  dire(texte: string): void {
    this.flux.at(-1)?.enqueue(new TextEncoder().encode(texte));
  }
}

const laisser = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
let cache = false;
const onglet = (affiche: boolean): Promise<void> => {
  cache = !affiche;
  document.dispatchEvent(new Event('visibilitychange'));
  return laisser();
};

describe('la liaison en direct', () => {
  let serveur: Serveur;
  let n = 0;
  let chemin = '';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => cache);
    serveur = new Serveur();
    vi.stubGlobal('fetch', serveur.fetch);
    // une liaison neuve à chaque test
    chemin = `/essai-${++n}/direct`;
  });
  afterEach(() => {
    cache = false;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('prévient à l’ouverture et à chaque changement, même coupé en deux par le réseau', async () => {
    const prevenu = vi.fn();
    const arreter = liaison(chemin).ecouter(prevenu);
    await laisser();
    serveur.dire('\nid: 1\ndata: ouvert\n\n');
    await laisser();
    expect(prevenu).toHaveBeenCalledTimes(1);
    expect(liaison(chemin).ouverte).toBe(true);
    serveur.dire('id: 2\ndata: cha');
    await laisser();
    expect(prevenu).toHaveBeenCalledTimes(1);
    serveur.dire('nge\n\n');
    await laisser();
    expect(prevenu).toHaveBeenCalledTimes(2);
    // un signe de vie n'annonce rien
    serveur.dire('id: 3\ndata: vivant\n\n');
    await laisser();
    expect(prevenu).toHaveBeenCalledTimes(2);
    arreter();
    await laisser();
    expect(serveur.coupes).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('une seule par page, fermée quand l’onglet est caché, rouverte quand il revient', async () => {
    const arrets = [liaison(chemin).ecouter(vi.fn()), liaison(chemin).ecouter(vi.fn())];
    await laisser();
    expect(serveur.flux).toHaveLength(1);
    await onglet(false);
    expect(serveur.coupes).toBe(1);
    await laisser(120_000);
    expect(serveur.flux).toHaveLength(1);
    await onglet(true);
    expect(serveur.flux).toHaveLength(2);
    for (const a of arrets) a();
  });

  it('se rouvre toute seule : fin normale, silence, réseau coupé de plus en plus rarement', async () => {
    const arreter = liaison(chemin).ecouter(vi.fn());
    await laisser();
    serveur.dire('data: ouvert\n\n');
    await laisser(20_000);
    serveur.flux.at(-1)?.close();
    await laisser();
    expect(liaison(chemin).ouverte).toBe(false);
    await laisser(1000);
    expect(serveur.flux).toHaveLength(2);
    // plus aucun signe de vie : elle est tenue pour morte
    serveur.dire('data: ouvert\n\n');
    await laisser(61_500);
    expect(serveur.flux).toHaveLength(3);
    // réseau coupé : au plus un essai par demi-minute, une fois l'attente au maximum
    serveur.bloque = true;
    serveur.flux.at(-1)?.close();
    const essais = vi.spyOn(serveur, 'fetch');
    vi.stubGlobal('fetch', serveur.fetch);
    await laisser(10 * 60_000);
    expect(essais.mock.calls.length).toBeGreaterThan(10);
    expect(essais.mock.calls.length).toBeLessThan(30);
    serveur.bloque = false;
    await laisser(60_000);
    expect(serveur.flux).toHaveLength(4);
    arreter();
  });

  function Ecran() {
    const { donnees } = useSuivi<{ n: number }>('/chiffre', 4000, chemin);
    return <output>{donnees?.n}</output>;
  }
  const lu = (): string => screen.getByRole('status').textContent;

  it('un écran relit à chaque changement, et ne se relit presque plus tout seul', async () => {
    render(<Ecran />);
    await laisser();
    serveur.dire('data: ouvert\n\n');
    await laisser();
    expect(lu()).toBe('2');
    await laisser(20_000);
    expect(lu()).toBe('2');
    serveur.dire('data: change\n\n');
    await laisser();
    expect(lu()).toBe('3');
    // le filet : une relecture par demi-minute environ
    await laisser(33_000);
    expect(lu()).toBe('4');
  });

  it('sans la liaison, il continue de se relire au rythme d’avant', async () => {
    serveur.bloque = true;
    render(<Ecran />);
    await laisser();
    await laisser(12_000);
    expect(lu()).toBe('4');
  });
});

describe('ce qui s’annonce', () => {
  const message = (creeLe: string): MessageArrive => ({
    conversation: 'c1',
    nom: 'Inès',
    extrait: `message de ${creeLe}`,
    creeLe,
  });
  function Annonce({ dernier, la }: { dernier?: MessageArrive | null; la?: boolean }) {
    const { arrive, fermer } = useArrivee(dernier, la ?? false);
    return <button onClick={fermer}>{arrive?.extrait ?? 'rien'}</button>;
  }
  const dit = (): string => screen.getByRole('button').textContent;

  it('ce qui attendait déjà ne s’annonce pas ; ce qui arrive, une seule fois', () => {
    const { rerender } = render(<Annonce />);
    rerender(<Annonce dernier={message('10:00')} />);
    expect(dit()).toBe('rien');
    rerender(<Annonce dernier={message('10:05')} />);
    expect(dit()).toBe('message de 10:05');
    act(() => screen.getByRole('button').click());
    expect(dit()).toBe('rien');
    // lu ailleurs : l'ancien message redevient « le dernier », sans se réannoncer
    rerender(<Annonce dernier={message('10:00')} />);
    expect(dit()).toBe('rien');
    rerender(<Annonce dernier={null} />);
    rerender(<Annonce dernier={message('10:09')} />);
    expect(dit()).toBe('message de 10:09');
  });

  it('un message arrivé sous les yeux ne s’annonce pas après coup', () => {
    const { rerender } = render(<Annonce dernier={null} />);
    rerender(<Annonce dernier={message('10:05')} la />);
    expect(dit()).toBe('rien');
    rerender(<Annonce dernier={message('10:05')} />);
    expect(dit()).toBe('rien');
  });
});
