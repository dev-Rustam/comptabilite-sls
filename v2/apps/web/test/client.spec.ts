import { ajouter, modifier, regler, remplacer, supprimer } from '@compta/engine';
import { describe, expect, it } from 'vitest';
import {
  ErreurApi,
  adresseFichier,
  adresseOrigine,
  cheminSociete,
  nomAnnonce,
} from '@/lib/client/api';
import { aujourdhuiEnFrance, nouvelId, periodeDuJour } from '@/lib/client/dates';
import { avecIdentifiants, messageEnregistrement } from '@/lib/client/dossier';
import { enTexte } from '@/lib/client/saisie';
import { ID_SOCIETE, ONGLETS, adresseOnglet } from '@/lib/types';

describe('identifiants des nouvelles fiches', () => {
  it('ont la forme de ceux de la v1 : 32 caractères hexadécimaux', () => {
    const ids = Array.from({ length: 50 }, () => nouvelId());
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(new Set(ids).size).toBe(50);
  });

  it('sont donnés avant l’envoi : renvoyer le même lot ne crée pas de doublon', () => {
    const { lot, ids } = avecIdentifiants([
      ajouter('clients', { nom: 'Menuiserie Exemple' }),
      modifier('factures', 'f1', { payee: '2026-03-01' }),
      ajouter('factures', { numero: 'F-2026-0001' }),
      supprimer('devis', 'd1'),
      regler('societe', { nom: 'Atelier Essai' }),
    ]);
    expect(ids.map((i) => (i ? 'id' : null))).toEqual(['id', null, 'id', null, null]);
    expect(ids[0]).not.toBe(ids[2]);
    expect(lot[0]).toEqual(remplacer('clients', ids[0] as string, { nom: 'Menuiserie Exemple' }));
    expect(lot[2]).toEqual(remplacer('factures', ids[2] as string, { numero: 'F-2026-0001' }));
    // les autres modifications partent telles quelles
    expect(lot[1]).toEqual(modifier('factures', 'f1', { payee: '2026-03-01' }));
    expect(lot[3]).toEqual(supprimer('devis', 'd1'));
    expect(lot[4]).toEqual(regler('societe', { nom: 'Atelier Essai' }));
  });
});

describe('message d’un enregistrement refusé', () => {
  it('reprend le message de l’API pour un refus de droit', () => {
    expect(messageEnregistrement(new ErreurApi(403, 'read_only', 'Accès en lecture seule'))).toBe(
      'Accès en lecture seule',
    );
    expect(messageEnregistrement(new ErreurApi(403, 'forbidden', ''))).toBe(
      "Tu n'as pas le droit de modifier ces données",
    );
  });

  it('dit quoi faire pour les autres erreurs', () => {
    expect(messageEnregistrement(new ErreurApi(500, 'server', 'le serveur a répondu 500'))).toBe(
      'Enregistrement impossible (le serveur a répondu 500). Réessaie ou recharge la page.',
    );
    expect(messageEnregistrement(new ErreurApi(0, 'unavailable', ''))).toBe(
      'Enregistrement impossible (unavailable). Réessaie ou recharge la page.',
    );
    expect(messageEnregistrement(new Error('autre'))).toBe(
      'Enregistrement impossible (erreur inconnue). Réessaie ou recharge la page.',
    );
  });
});

describe('adresses', () => {
  it('mène chaque onglet à sa page, y compris sous son nom de la v1', () => {
    expect(adresseOnglet('main', '')).toBe('/s/main');
    expect(adresseOnglet('main', 'accueil')).toBe('/s/main');
    expect(adresseOnglet('abc123def456', 'pieces')).toBe('/s/abc123def456/justificatifs');
    expect(adresseOnglet('main', 'paie')).toBe('/s/main/social');
    expect(adresseOnglet('main', 'docs')).toBe('/s/main/documents');
    expect(adresseOnglet('main', 'export')).toBe('/s/main/comptabilite');
    expect(adresseOnglet('main', 'tva')).toBe('/s/main/tva');
    // un onglet inconnu ramène à l'accueil de la société
    expect(adresseOnglet('main', '../../connexion')).toBe('/s/main');
  });

  it('garde les douze onglets de la v1, dans le même ordre', () => {
    expect(ONGLETS.map(([, nom]) => nom)).toEqual([
      'Accueil',
      'Ventes',
      'Achats et imports',
      'Stock',
      'Banque',
      'Justificatifs',
      'Social',
      'Documents',
      'TVA',
      'Résultat',
      'Comptabilité',
      'Société',
    ]);
  });

  it('ne reconnaît que les identifiants de société de l’API', () => {
    for (const id of ['main', '4cbab4b87f71', 'abcdef']) expect(ID_SOCIETE.test(id)).toBe(true);
    for (const id of ['', 'Main', 'a/b', '../x', 'abc', 'a'.repeat(25), 'société']) {
      expect(ID_SOCIETE.test(id)).toBe(false);
    }
  });

  it('encode ce qui entre dans une adresse', () => {
    expect(cheminSociete('main', '/dossier')).toBe('/societes/main/dossier');
    expect(cheminSociete('a/b', '/dossier')).toBe('/societes/a%2Fb/dossier');
    expect(adresseFichier('abc.pdf')).toBe('/api/compta/fichiers/abc.pdf');
    expect(adresseFichier('../moi')).toBe('/api/compta/fichiers/..%2Fmoi');
  });

  it('ouvre une facture électronique en version lisible, et garde le chemin de l’original', () => {
    const lisible = adresseFichier('abc.xml');
    expect(lisible).toBe('/api/compta/fichiers/abc.xml/lisible');
    expect(adresseOrigine(lisible)).toBe('/api/compta/fichiers/abc.xml');
    expect(adresseOrigine(adresseFichier('abc.pdf'))).toBe('');
  });
});

describe('nom du fichier téléchargé', () => {
  it('prend le nom annoncé par le serveur, accents compris', () => {
    expect(nomAnnonce('attachment; filename="journal-2026-T4.csv"')).toBe('journal-2026-T4.csv');
    expect(
      nomAnnonce(
        'attachment; filename="Bulletin Helene 2026-11.pdf"; filename*=UTF-8\'\'Bulletin%20H%C3%A9l%C3%A8ne%202026-11.pdf',
      ),
    ).toBe('Bulletin Hélène 2026-11.pdf');
    expect(nomAnnonce('attachment; filename=simple.txt')).toBe('simple.txt');
  });

  it('rend un nom vide quand le serveur n’en annonce pas', () => {
    expect(nomAnnonce(null)).toBe('');
    expect(nomAnnonce('inline')).toBe('');
    // un nom mal encodé est gardé tel quel plutôt que de faire échouer le téléchargement
    expect(nomAnnonce("attachment; filename*=UTF-8''%E0%A4%A.pdf")).toBe('%E0%A4%A.pdf');
  });
});

describe('dates', () => {
  it('donne le jour qu’il est en France, pas celui du fuseau de la machine', () => {
    expect(aujourdhuiEnFrance(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
    expect(aujourdhuiEnFrance(new Date('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
    // heure d'été : minuit en France tombe à 22 h UTC
    expect(aujourdhuiEnFrance(new Date('2026-06-30T21:59:00Z'))).toBe('2026-06-30');
    expect(aujourdhuiEnFrance(new Date('2026-06-30T22:00:00Z'))).toBe('2026-07-01');
  });

  it('ouvre sur l’année et le trimestre en cours', () => {
    expect(periodeDuJour('2026-01-01')).toEqual({ y: 2026, q: 1 });
    expect(periodeDuJour('2026-03-31')).toEqual({ y: 2026, q: 1 });
    expect(periodeDuJour('2026-04-01')).toEqual({ y: 2026, q: 2 });
    expect(periodeDuJour('2026-09-30')).toEqual({ y: 2026, q: 3 });
    expect(periodeDuJour('2026-12-22')).toEqual({ y: 2026, q: 4 });
  });
});

describe('valeurs affichées dans un champ', () => {
  it('rend un texte, vide pour ce qui manque', () => {
    expect(enTexte(undefined)).toBe('');
    expect(enTexte(null)).toBe('');
    expect(enTexte('')).toBe('');
    expect(enTexte(0)).toBe('0');
    expect(enTexte(236.5)).toBe('236.5');
    expect(enTexte('12,5')).toBe('12,5');
  });
});
