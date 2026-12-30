import {
  type Droits,
  PROFILS_CABINET,
  PROFILS_CLIENT,
  lireDroits,
  profilsSousCompte,
} from '@compta/engine';
import { describe, expect, it } from 'vitest';
import { ONGLETS, adresseOnglet, ongletsDuCompte } from './types';

const noms = (droits: Droits | null): string[] => ongletsDuCompte(droits).map(([, nom]) => nom);

describe('les onglets d’un compte', () => {
  it('sans limite : les douze onglets de la v1, dans leur ordre', () => {
    expect(ongletsDuCompte(null)).toEqual(ONGLETS);
  });

  it('avec la Situation : un onglet de plus avant Société, ou ces deux-là seulement', () => {
    const avec = (mode: 'plus' | 'seule'): string[] =>
      ongletsDuCompte(null, 'comptable', mode).map(([, nom]) => nom);
    expect(avec('plus')).toEqual([
      ...ONGLETS.map(([, nom]) => nom).slice(0, 11),
      'Situation',
      'Société',
    ]);
    expect(avec('seule')).toEqual(['Situation', 'Société']);
    // un client ou un collaborateur ne l'a jamais, même si on le demandait
    expect(
      ongletsDuCompte(PROFILS_CLIENT.autonome.droits, 'client', 'plus').map(([o]) => o),
    ).not.toContain('situation');
    expect(adresseOnglet('main', 'situation')).toBe('/s/main/situation');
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

  it('un collaborateur a les écrans du comptable, et Social s’il prépare la paie', () => {
    const siens = (droits: Droits): string[] =>
      ongletsDuCompte(droits, 'collaborateur').map(([, nom]) => nom);
    expect(siens(PROFILS_CABINET.saisie.droits)).toEqual([
      'Accueil',
      'Ventes',
      'Achats et imports',
      'Stock',
      'Banque',
      'Justificatifs',
    ]);
    expect(siens(PROFILS_CABINET.paie.droits)).toEqual(['Social']);
    expect(siens(PROFILS_CABINET.revision.droits)).toEqual(ONGLETS.map(([, nom]) => nom));
  });

  it('le vendeur d’un client n’a que ses factures', () => {
    expect(noms(profilsSousCompte(null).vendeur.droits)).toEqual(['Factures et devis']);
  });
});
