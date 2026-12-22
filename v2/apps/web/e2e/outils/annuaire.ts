import Redis from 'ioredis';
import { adresseRedis } from './environnement';

/** Une entreprise inventée, telle que l'API la garde après une recherche dans l'annuaire. */
export interface FicheAnnuaire {
  nom: string;
  siren: string;
  siret: string;
  adresse: string;
  ville: string;
  tva: string;
  forme: string;
  rcs: string;
  naf: string;
  idcc: string[];
  creation: string;
  ferme: boolean;
  dirigeant: string;
}

/**
 * Range une entreprise inventée là où l'API garde ses recherches récentes :
 * la recherche par SIRET la trouve sans jamais interroger l'annuaire public.
 * Aucune vraie société n'apparaît dans les tests, et ils marchent sans internet.
 */
export async function connaitre(fiche: FicheAnnuaire): Promise<void> {
  const redis = new Redis(adresseRedis(), { maxRetriesPerRequest: 2 });
  try {
    for (const numero of [fiche.siren, fiche.siret]) {
      await redis.set(`compta:annuaire:${numero}`, JSON.stringify(fiche), 'EX', 3600);
    }
  } finally {
    redis.disconnect();
  }
}

/** L'entreprise inventée des parcours : ce SIREN n'existe pas (sa clé de contrôle est fausse). */
export const ENTREPRISE_INVENTEE: FicheAnnuaire = {
  nom: 'NÉGOCE DES PARCOURS',
  siren: '123456789',
  siret: '12345678900012',
  adresse: '12 RUE DES ESSAIS',
  ville: '75011 PARIS',
  tva: 'FR32123456789',
  forme: 'SAS, société par actions simplifiée',
  rcs: 'Paris',
  naf: '46.69B',
  idcc: ['573'],
  creation: '2019-04-01',
  ferme: false,
  dirigeant: 'Alex ESSAI',
};
