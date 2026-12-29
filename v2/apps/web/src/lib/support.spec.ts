import { describe, expect, it } from 'vitest';
import { duree, estImage, heure, jourDuMessage, nomPage, quand } from './support';

// mardi 29 décembre 2026, 0 h 30 à Paris : encore le 28 à l'heure universelle
const MAINTENANT = new Date('2026-12-28T23:30:00Z');

describe('le support, à l’écran', () => {
  it('nomme la page d’où la personne écrit', () => {
    expect(nomPage('/s/main')).toBe('Accueil');
    expect(nomPage('/s/main/ventes/facture/f1')).toBe('Ventes');
    expect(nomPage('/s/main/bulletins')).toBe('Bulletins');
    expect(nomPage('/cabinet/equipe')).toBe('Mes clients');
    for (const inconnue of ['', '/', '/s/main/ailleurs']) expect(nomPage(inconnue)).toBe('');
  });

  it('dit depuis combien de temps on attend', () => {
    const il = (minutes: number): string =>
      duree(new Date(MAINTENANT.getTime() - minutes * 60_000).toISOString(), MAINTENANT);
    expect([0, 1, 59, 60, 1439, 1440, 4320].map(il)).toEqual([
      'moins d’une minute',
      '1 min',
      '59 min',
      '1 h',
      '23 h',
      '1 jour',
      '3 jours',
    ]);
    // l'horloge de l'ordinateur peut retarder un peu sur celle du serveur
    expect(il(-2)).toBe('moins d’une minute');
  });

  it('compte les jours à l’heure de Paris', () => {
    expect(heure('2026-12-28T23:10:00Z')).toBe('00:10');
    expect(jourDuMessage('2026-12-28T23:10:00Z', MAINTENANT)).toBe('Aujourd’hui');
    expect(jourDuMessage('2026-12-28T22:50:00Z', MAINTENANT)).toBe('Hier');
    expect(jourDuMessage('2026-12-25T12:00:00Z', MAINTENANT)).toBe('vendredi 25 décembre');
    expect(jourDuMessage('2025-12-25T12:00:00Z', MAINTENANT)).toBe('jeudi 25 décembre 2025');
    expect(quand('2026-12-28T23:10:00Z', MAINTENANT)).toBe('00:10');
    expect(quand('2026-12-28T12:00:00Z', MAINTENANT)).toBe('28 déc.');
  });

  it('n’affiche que les images que tous les navigateurs savent lire', () => {
    expect(['a.png', 'a.jpeg', 'a.webp', 'a.gif'].every(estImage)).toBe(true);
    expect(['a.pdf', 'a.heic', 'a.svg'].some(estImage)).toBe(false);
  });
});
