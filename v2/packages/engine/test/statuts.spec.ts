import { describe, expect, it } from 'vitest';
import {
  completerStatuts,
  dateFr,
  lireAdresse,
  lireNom,
  lireStatuts,
  statutsDepuisIa,
  statutsIncomplets,
} from '../src';

// statuts inventés : noms, adresses et numéros n'existent pas

const SAS = `
NÉGOCE DES ESSAIS
Société par actions simplifiée au capital de 5 000 euros
Siège social : 12 rue des Essais, 75011 Paris

STATUTS

LES SOUSSIGNÉS :
Monsieur Jean-Marc DUPONT, né le 12 mars 1985 à Lyon (69), de nationalité française,
demeurant 4 bis avenue des Tests, 69003 Lyon,
Madame Marie MARTIN épouse DURAND, née le 1er avril 1990 à Tunis (Tunisie), de nationalité française,
demeurant au 25 boulevard Inventé, 93100 Montreuil,
La société HOLDING EXEMPLE, SARL au capital de 1 000 euros, dont le siège social est 8 place du Modèle, 33000 Bordeaux,
immatriculée au RCS de Bordeaux sous le numéro 111 222 333, représentée par son gérant,

ont établi ainsi qu'il suit les statuts d'une société par actions simplifiée.

ARTICLE 6 - APPORTS
Il est apporté à la société :
- par Monsieur Jean-Marc DUPONT, la somme de 3 000 euros,
- par Madame Marie MARTIN, la somme de 1 500 euros,
- par la société HOLDING EXEMPLE, la somme de 500 euros.
Soit au total la somme de cinq mille (5 000) euros, déposée sur un compte ouvert au nom de la société en formation.

ARTICLE 7 - CAPITAL SOCIAL
Le capital social est fixé à la somme de cinq mille (5 000) euros. Il est divisé en cinq cents (500) actions
de dix (10) euros chacune, entièrement souscrites et libérées, attribuées comme suit :
Monsieur Jean-Marc DUPONT : 300 actions
Madame Marie MARTIN : 150 actions
HOLDING EXEMPLE : 50 actions
Total : 500 actions.

ARTICLE 20 - EXERCICE SOCIAL
L'exercice social commence le 1er janvier et se termine le 31 décembre de chaque année.
Par exception, le premier exercice social commencera le jour de l'immatriculation et sera clos le 31 décembre 2026.
`;

const EURL = `
ATELIER DES MODÈLES
Entreprise unipersonnelle à responsabilité limitée
au capital de 1.000 €

La soussignée Mme Lucie Bernard, née le 05/09/1978 à Nantes (44), domiciliée 3, impasse du Jeu, 44000 Nantes,
a établi les statuts de la société.

Article 8 : le capital social s'élève à 1 000 € et est composé de 100 parts sociales de 10 € chacune,
numérotées de 1 à 100, attribuées en totalité à l'associée unique.

Article 14 : l'année sociale débute le premier juillet et finit le trente juin.
`;

describe('lecture des statuts', () => {
  it('une SAS avec deux personnes et une société', () => {
    const S = lireStatuts(SAS);
    expect(S).toMatchObject({
      forme: 'SAS',
      capital: 5000,
      nature: 'actions',
      parts: 500,
      cloture: '12-31',
      premierExercice: '2026-12-31',
    });
    expect(S.associes).toEqual([
      {
        genre: 'societe',
        nom: 'HOLDING EXEMPLE',
        forme: 'SARL',
        siren: '111222333',
        numero: '8',
        voie: 'place du Modèle',
        cp: '33000',
        commune: 'Bordeaux',
        parts: 50,
      },
      {
        genre: 'personne',
        titre: 'M',
        nom: 'DUPONT',
        prenom: 'Jean-Marc',
        naissance: '1985-03-12',
        naissanceCommune: 'Lyon',
        naissanceDep: '69',
        naissancePays: 'France',
        numero: '4 bis',
        voie: 'avenue des Tests',
        cp: '69003',
        commune: 'Lyon',
        parts: 300,
      },
      {
        genre: 'personne',
        titre: 'MME',
        nom: 'MARTIN',
        prenom: 'Marie',
        nomUsage: 'DURAND',
        naissance: '1990-04-01',
        naissanceCommune: 'Tunis',
        naissancePays: 'Tunisie',
        numero: '25',
        voie: 'boulevard Inventé',
        cp: '93100',
        commune: 'Montreuil',
        parts: 150,
      },
    ]);
    expect(statutsIncomplets(S)).toBe(false);
  });

  it('une EURL : l’associée unique a toutes les parts, la clôture n’est pas en décembre', () => {
    const S = lireStatuts(EURL);
    expect(S).toMatchObject({
      forme: 'EURL',
      capital: 1000,
      nature: 'parts',
      parts: 100,
      cloture: '06-30',
      premierExercice: '',
    });
    expect(S.associes).toMatchObject([
      {
        titre: 'MME',
        prenom: 'Lucie',
        nom: 'Bernard',
        naissance: '1978-09-05',
        naissanceDep: '44',
        numero: '3',
        voie: 'impasse du Jeu',
        commune: 'Nantes',
        parts: 100,
      },
    ]);
  });

  it('la société elle-même n’est pas prise pour son associée', () => {
    const t = `Société TEST ENTIER, SAS au capital de 100 euros, immatriculée au RCS sous le numéro 444 555 666, statuts à jour.`;
    expect(lireStatuts(t, '444555666').associes).toEqual([]);
  });

  it('un texte sans rapport ne donne rien', () => {
    expect(lireStatuts('Facture 12, total 30 euros')).toEqual({
      forme: '',
      capital: null,
      nature: '',
      parts: null,
      cloture: '',
      premierExercice: '',
      associes: [],
    });
  });

  it('dates, noms et adresses', () => {
    expect(dateFr('le 1er mai 2001')).toBe('2001-05-01');
    expect(dateFr('31/02/2001')).toBe('');
    expect(dateFr('trente et un décembre 2026')).toBe('2026-12-31');
    expect(lireNom('DE LA TOUR Anne')).toEqual({ nom: 'DE LA TOUR', prenom: 'Anne' });
    expect(lireNom('Anne DURAND née MARTIN')).toEqual({
      nom: 'MARTIN',
      prenom: 'Anne',
      nomUsage: 'DURAND',
    });
    expect(lireAdresse('lieu-dit Le Pré, 01000 Bourg-en-Bresse, de nationalité')).toEqual({
      voie: 'lieu-dit Le Pré',
      cp: '01000',
      commune: 'Bourg-en-Bresse',
    });
  });

  it('la réponse de l’IA est vérifiée : une valeur impossible est écartée', () => {
    const S = statutsDepuisIa({
      forme: 'SAS',
      capital: 5000,
      nature: 'autre',
      parts: '500',
      cloture: '02-31',
      premier_exercice: '2026-13-01',
      associes: [
        { genre: 'personne', titre: 'M', nom: 'DUPONT', naissance: 'hier', parts: 500 },
        { genre: 'societe', nom: 'HOLDING', siren: '12', parts: null },
        { genre: 'personne', nom: '' },
        'texte',
      ],
    });
    expect(S).toEqual({
      forme: 'SAS',
      capital: 5000,
      nature: '',
      parts: 500,
      cloture: '',
      premierExercice: '',
      associes: [
        { genre: 'personne', titre: 'M', nom: 'DUPONT', parts: 500 },
        { genre: 'societe', nom: 'HOLDING' },
      ],
    });
  });

  it('l’IA ne fait que compléter ce que la lecture n’a pas trouvé', () => {
    const vide = lireStatuts('');
    const a = { ...vide, capital: 5000, parts: 500, associes: [{ nom: 'A', parts: 100 }] };
    const b = { ...vide, forme: 'SAS', capital: 9, associes: [{ nom: 'B', parts: 500 }] };
    // les associés de l'IA tombent juste avec le nombre total, pas ceux de la première lecture
    expect(completerStatuts(a, b)).toMatchObject({
      forme: 'SAS',
      capital: 5000,
      parts: 500,
      associes: [{ nom: 'B' }],
    });
    expect(completerStatuts(a, vide).associes).toEqual([{ nom: 'A', parts: 100 }]);
  });
});
