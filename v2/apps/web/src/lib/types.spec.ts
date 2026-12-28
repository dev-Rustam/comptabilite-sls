import { type Droits, PROFILS_CLIENT, lireDroits } from '@compta/engine';
import { describe, expect, it } from 'vitest';
import { ONGLETS, ongletsDuCompte } from './types';

const noms = (droits: Droits | null): string[] => ongletsDuCompte(droits).map(([, nom]) => nom);

describe('les onglets d’un compte', () => {
  it('sans limite : les douze onglets de la v1, dans leur ordre', () => {
    expect(ongletsDuCompte(null)).toEqual(ONGLETS);
  });

  it('un client voit d’abord ses quatre onglets, puis ceux que son comptable a ouverts', () => {
    expect(noms(PROFILS_CLIENT.essentiel.droits)).toEqual([
      'Accueil',
      'Factures et devis',
      'Justificatifs',
      'Bulletins',
    ]);
    expect(noms(PROFILS_CLIENT.suivi.droits)).toEqual([
      'Accueil',
      'Factures et devis',
      'Justificatifs',
      'Bulletins',
      'Banque',
      'TVA',
      'Résultat',
      'Comptabilité',
    ]);
  });

  it('un client autonome a les onglets complets, avec les bulletins à la place de la paie', () => {
    expect(noms(PROFILS_CLIENT.autonome.droits)).toEqual(
      ONGLETS.map(([, nom]) => (nom === 'Social' ? 'Bulletins' : nom)),
    );
  });

  it('jamais l’onglet Social, et rien quand tout est fermé', () => {
    expect(noms(lireDroits({}))).toEqual([]);
    expect(noms(lireDroits({ bulletins: 'faire' }))).toEqual(['Bulletins']);
    expect(noms(lireDroits({ stock: 'voir' }))).toEqual(['Stock']);
  });
});
