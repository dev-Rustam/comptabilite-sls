import { describe, expect, it } from 'vitest';
import {
  HORAIRES_DEPART,
  type HorairesSupport,
  estAdresseMail,
  extraitSupport,
  lireHoraires,
  lirePage,
  messageAbsence,
  phraseHoraires,
  supportOuvert,
} from '../src';

describe('le support', () => {
  it('ne garde que des horaires complets, jours dans l’ordre', () => {
    expect(lireHoraires({ jours: [5, 1, 1, 9], de: '08:30', a: '12:00' })).toEqual({
      jours: [1, 5],
      de: '08:30',
      a: '12:00',
    });
    for (const faux of [
      { jours: [], de: '09:00', a: '18:00' },
      { jours: [1], de: '9h', a: '18:00' },
      { jours: [1], de: '09:00', a: '24:00' },
      { jours: [1], de: '18:00', a: '09:00' },
      { jours: [1], de: '09:00', a: '09:00' },
    ])
      expect(lireHoraires(faux)).toBeNull();
  });

  it('est ouvert à l’heure de Paris, été comme hiver', () => {
    const ouvert = (iso: string): boolean => supportOuvert(HORAIRES_DEPART, new Date(iso));
    // mardi 29 décembre 2026, heure d'hiver (UTC + 1)
    expect(ouvert('2026-12-29T07:59:59Z')).toBe(false);
    expect(ouvert('2026-12-29T08:00:00Z')).toBe(true);
    expect(ouvert('2026-12-29T16:59:59Z')).toBe(true);
    expect(ouvert('2026-12-29T17:00:00Z')).toBe(false);
    // mercredi 1er juillet 2026, heure d'été (UTC + 2)
    expect(ouvert('2026-07-01T07:00:00Z')).toBe(true);
    expect(ouvert('2026-07-01T16:00:00Z')).toBe(false);
    // un samedi, et minuit passé à Paris un vendredi soir encore à Londres
    expect(ouvert('2026-07-04T10:00:00Z')).toBe(false);
    expect(
      supportOuvert({ jours: [6], de: '00:00', a: '01:00' }, new Date('2026-07-03T22:30:00Z')),
    ).toBe(true);
  });

  it('dit les horaires en français', () => {
    // les heures ne se coupent pas en fin de ligne ; ici, on compare le texte
    const phrase = (h: HorairesSupport): string => phraseHoraires(h).replaceAll('\u00a0', ' ');
    expect(phraseHoraires(HORAIRES_DEPART)).toContain('9\u00a0h');
    expect(phrase(HORAIRES_DEPART)).toBe('du lundi au vendredi, de 9 h à 18 h');
    expect(phrase({ jours: [1, 2, 4], de: '08:30', a: '12:00' })).toBe(
      'le lundi, le mardi et le jeudi, de 8 h 30 à 12 h',
    );
    expect(phrase({ jours: [6, 7], de: '10:00', a: '12:05' })).toBe(
      'le samedi et le dimanche, de 10 h à 12 h 05',
    );
    expect(phrase({ jours: [3], de: '10:00', a: '12:00' })).toBe('le mercredi, de 10 h à 12 h');
    expect(phrase({ jours: [1, 2, 3, 4, 5, 6, 7], de: '09:00', a: '20:00' })).toBe(
      'tous les jours, de 9 h à 20 h',
    );
    expect(messageAbsence(HORAIRES_DEPART)).toContain(
      `nous répondons ${phraseHoraires(HORAIRES_DEPART)}.`,
    );
  });

  it('résume un message sur une ligne', () => {
    expect(extraitSupport('  Bonjour,\n\nje ne vois pas\tma facture ')).toBe(
      'Bonjour, je ne vois pas ma facture',
    );
    expect(extraitSupport('a'.repeat(200))).toHaveLength(90);
  });

  it('reconnaît la page et la société, sans garder une adresse inventée', () => {
    expect(lirePage('/s/main/ventes/facture/f1')).toEqual({
      page: '/s/main/ventes/facture/f1',
      societeId: 'main',
    });
    expect(lirePage('/cabinet')).toEqual({ page: '/cabinet', societeId: '' });
    for (const faux of ['https://ailleurs.example/s/main', '/s/main?x=<b>', 'javascript:1', ''])
      expect(lirePage(faux)).toEqual({ page: '', societeId: '' });
  });

  it('n’écrit qu’à une vraie adresse', () => {
    for (const bonne of ['paul@exemple.test', 'p.martin+compta@mail.exemple.test'])
      expect(estAdresseMail(bonne), bonne).toBe(true);
    for (const fausse of [
      'admin',
      '',
      'paul@exemple',
      'paul@exemple.test, marie@exemple.test',
      'Paul <paul@exemple.test>',
      'paul@exemple.test\nBcc: autre@exemple.test',
      '"paul"@exemple.test',
      `${'a'.repeat(65)}@exemple.test`,
    ])
      expect(estAdresseMail(fausse), fausse).toBe(false);
  });
});
