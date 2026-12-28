import { describe, expect, it } from 'vitest';
import {
  type FicheSociete,
  adresseCompte,
  detailRoles,
  jourFr,
  nombre,
  societesSansClient,
} from './administration';
import { type NomRole, estAdministrateur } from './types';

const societe = (id: string, ...roles: NomRole[]): FicheSociete => ({
  id,
  nom: id,
  siret: '',
  ville: '',
  cree: '',
  activite: '',
  active: true,
  comptes: roles.map((role, i) => ({
    id: `${id}-${i}`,
    login: `${role}@exemple.test`,
    nom: '',
    role,
    lecture: false,
    droits: null,
    bloque: false,
  })),
  comptable: null,
});

describe('tableau de bord du super administrateur', () => {
  it('ne propose à l’administrateur test que les sociétés sans client ni comptable', () => {
    expect(
      societesSansClient([
        societe('seule'),
        societe('cliente', 'client'),
        societe('suivie', 'comptable', 'admintest'),
        societe('essai', 'admintest'),
      ]),
    ).toEqual(['seule', 'essai']);
  });

  it('détaille les comptes par rôle, sans les rôles absents', () => {
    expect(
      detailRoles({
        superadmin: 1,
        admintest: 0,
        client: 3,
        comptable: 1,
        collaborateur: 0,
        aide: 1,
      }),
    ).toBe('3 clients, 1 comptable, 1 personne de ton équipe, 1 super admin');
    expect(
      detailRoles({
        superadmin: 2,
        admintest: 2,
        client: 0,
        comptable: 0,
        collaborateur: 0,
        aide: 0,
      }),
    ).toBe('2 admins test, 2 super admins');
    expect(nombre(0, 'société', 'aucune')).toBe('aucune société');
    expect(nombre(1, 'compte')).toBe('1 compte');
    expect(nombre(2, 'compte')).toBe('2 comptes');
  });

  it('écrit les dates en jour français, et protège les adresses', () => {
    // 23 h 30 en temps universel : déjà le lendemain en France
    expect(jourFr('2026-03-01T23:30:00.000Z')).toBe('02/03/2026');
    expect(jourFr('')).toBe('');
    expect(adresseCompte('a/../b')).toBe('/admin/comptes/a%2F..%2Fb');
  });

  it('super admin et administrateur test ont les fonctions d’administrateur, pas les autres', () => {
    const roles: NomRole[] = ['superadmin', 'admintest', 'client', 'comptable'];
    expect(roles.filter((role) => estAdministrateur({ role }))).toEqual([
      'superadmin',
      'admintest',
    ]);
  });
});
