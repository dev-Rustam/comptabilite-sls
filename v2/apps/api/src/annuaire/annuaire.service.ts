import {
  type Entreprise,
  messagesEntreprise,
  numeroEntreprise,
  numeroValide,
  parseEnt,
  urlAnnuaire,
} from '@compta/engine';
import { Injectable } from '@nestjs/common';
import { ErreurApi, introuvable, invalide } from '../commun/erreurs';
import { Reseau } from '../commun/reseau';
import { RedisService } from '../redis/redis.service';

export const MESSAGES_ANNUAIRE = {
  occupe: "Trop de recherches d'un coup, réessaie dans quelques secondes.",
  injoignable: "L'annuaire des entreprises ne répond pas, réessaie plus tard.",
} as const;

/** Une fiche trouvée est gardée un jour : l'annuaire public limite le nombre d'appels. */
const GARDE_TROUVE = 24 * 3600;
/** Un numéro inconnu est gardé dix minutes (une société toute neuve peut apparaître). */
const GARDE_INCONNU = 600;

interface Dirigeant {
  nom?: string;
  prenoms?: string;
}

/** Le premier dirigeant dont le nom est public (« Prénoms NOM »), comme en v1. */
function dirigeantDe(j: unknown, siren: string): string {
  const e = (
    (j as { results?: { siren?: string; dirigeants?: Dirigeant[] }[] } | null)?.results ?? []
  ).find((x) => x.siren === siren);
  const d = (e?.dirigeants ?? []).find((x) => x.nom && !/NON-DIFFUSIBLE/.test(x.nom));
  return d?.nom ? [d.prenoms, d.nom].filter(Boolean).join(' ') : '';
}

/**
 * Recherche d'une entreprise par SIREN ou SIRET dans l'annuaire officiel
 * (recherche-entreprises.api.gouv.fr : gratuit, sans clé). Mêmes réponses et
 * mêmes messages que la v1.
 */
@Injectable()
export class AnnuaireService {
  constructor(
    private readonly reseau: Reseau,
    private readonly redis: RedisService,
  ) {}

  async chercher(saisie: unknown): Promise<Entreprise & { dirigeant: string }> {
    const q = numeroEntreprise(saisie);
    if (!numeroValide(q)) throw invalide(messagesEntreprise.numeroInvalide);
    const cle = `compta:annuaire:${q}`;
    try {
      const garde = await this.redis.client.get(cle);
      if (garde === '') throw introuvable(messagesEntreprise.introuvable);
      if (garde) return JSON.parse(garde) as Entreprise & { dirigeant: string };
    } catch (erreur) {
      if (erreur instanceof ErreurApi) throw erreur;
      // Redis indisponible : on interroge l'annuaire
    }
    let j: unknown;
    try {
      const r = await this.reseau.recuperer(urlAnnuaire(q), {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json' },
      });
      if (r.status === 429) throw new ErreurApi(429, 'busy', MESSAGES_ANNUAIRE.occupe);
      if (!r.ok) throw new ErreurApi(502, 'upstream', MESSAGES_ANNUAIRE.injoignable);
      j = await r.json();
    } catch (erreur) {
      if (erreur instanceof ErreurApi) throw erreur;
      throw new ErreurApi(502, 'upstream', MESSAGES_ANNUAIRE.injoignable);
    }
    const e = parseEnt(j, q);
    if (!e) {
      await this.redis.client.set(cle, '', 'EX', GARDE_INCONNU).catch(() => undefined);
      throw introuvable(messagesEntreprise.introuvable);
    }
    const fiche = { ...e, dirigeant: dirigeantDe(j, e.siren) };
    await this.redis.client
      .set(cle, JSON.stringify(fiche), 'EX', GARDE_TROUVE)
      .catch(() => undefined);
    return fiche;
  }
}
