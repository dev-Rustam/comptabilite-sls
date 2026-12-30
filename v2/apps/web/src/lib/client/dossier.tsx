'use client';

import {
  type Dossier,
  type Droits,
  type Modification,
  type Niveau,
  type ResultatSaisie,
  type Rubrique,
  dossierSituation,
  dossierVide,
  permet,
} from '@compta/engine';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useMessage } from '@/components/ui/toast';
import { type Moi, adressePage, simplePour } from '../types';
import { ErreurApi, appel, cheminSociete } from './api';
import { aujourdhuiEnFrance, nouvelId, periodeDuJour } from './dates';

/**
 * Les données de la société ouverte, côté navigateur.
 *
 * Comme en v1, tout le dossier est chargé d'un coup et les écrans sont
 * calculés sur place par le moteur comptable (le même que celui de l'API).
 * Chaque enregistrement passe par l'API, qui vérifie les droits ; le dossier
 * est ensuite relu, pour que l'écran montre toujours ce qui est enregistré.
 */
export interface EtatDossier {
  societeId: string;
  moi: Moi;
  /** Ce qui est ouvert à ce compte ; `null` : tout. L'API le vérifie à chaque demande. */
  droits: Droits | null;
  /** L'écran simple d'un client, sans les mots ni les réglages du comptable. */
  simple: boolean;
  /** Ce compte peut-il voir, ou faire, dans cette rubrique ? */
  peut: (rubrique: Rubrique, niveau?: Niveau) => boolean;
  /** Le dossier (vide tant qu'il n'est pas chargé). */
  d: Dossier;
  /** Vrai dans Comptabilité bis : `d` est alors la comptabilité faite avec Banque bis. */
  bis: boolean;
  pret: boolean;
  /** Message si le dossier n'a pas pu être chargé. */
  erreur: string;
  /** Année choisie, et trimestre (1 à 4, ou 0 pour l'année complète). */
  y: number;
  q: number;
  choisirPeriode: (y: number, q: number) => void;
  /** Date du jour en France, AAAA-MM-JJ. */
  aujourdhui: string;
  /**
   * Enregistre des modifications. Rend l'identifiant de chaque fiche créée
   * (rang pour rang), ou `null` si rien n'a pu être enregistré.
   *
   * @param sansRelire pour un envoi en plusieurs lots : le dossier n'est pas relu après ce lot
   *   (appeler `recharger` à la fin)
   */
  enregistrer: (
    modifications: Modification[],
    sansRelire?: boolean,
  ) => Promise<(string | null)[] | null>;
  /** Suite d'un formulaire du moteur : refus expliqué, ou enregistrement puis message. */
  valider: (resultat: ResultatSaisie) => Promise<boolean>;
  /** Relit le dossier (après une tâche faite par l'API : lecture d'une facture, synchronisation…). */
  recharger: () => Promise<void>;
}

const Contexte = createContext<EtatDossier | null>(null);

export function useDossier(): EtatDossier {
  const etat = useContext(Contexte);
  if (!etat) throw new Error('useDossier : aucune société ouverte');
  return etat;
}

/** Une partie d'écran que ce compte peut lire sans rien y changer : elle se comporte comme pour un compte en lecture seule. */
export function EnLecture({ seule, children }: { seule: boolean; children: ReactNode }) {
  const etat = useDossier();
  const vu = useMemo(
    () => (seule ? { ...etat, moi: { ...etat.moi, lecture: true } } : etat),
    [etat, seule],
  );
  return <Contexte.Provider value={vu}>{children}</Contexte.Provider>;
}

/**
 * Les écrans de Comptabilité, faits avec Banque bis : ils lisent le dossier de situation, et leurs
 * documents se téléchargent de ce côté-là. Ce qu'ils enregistrent (immobilisations, fin d'année,
 * bilan de départ) reste dans le dossier.
 */
export function AvecBanqueBis({ children }: { children: ReactNode }) {
  const etat = useDossier();
  const vu = useMemo(
    () => (etat.bis ? etat : { ...etat, d: dossierSituation(etat.d), bis: true }),
    [etat],
  );
  return <Contexte.Provider value={vu}>{children}</Contexte.Provider>;
}

/**
 * L'adresse de la page « Bilan et liasse » : celle de Société, ou celle de Comptabilité bis, qui la
 * remplit avec Banque bis. En « Situation seule », il n'y en a qu'une, dans Société.
 */
export function useAdresseLiasse(): (...suite: string[]) => string {
  const { societeId, bis, moi } = useDossier();
  return (...suite) =>
    bis && moi.situation !== 'seule'
      ? adressePage(societeId, 'situation', 'comptabilite', 'bilan-liasse', ...suite)
      : adressePage(societeId, 'societe', 'bilan-liasse', ...suite);
}

/** Le dossier est revérifié toutes les 20 secondes, et au retour sur l'onglet (comme en v1). */
const RYTHME = 20_000;

export const MESSAGES_DOSSIER = {
  chargement: 'Chargement de tes données…',
  lent: 'Les données mettent du temps à arriver…',
  perdu: 'Connexion aux données perdue. Les chiffres affichés peuvent être anciens.',
  droit: "Tu n'as pas le droit de modifier ces données",
} as const;

/** Message d'un enregistrement refusé, comme en v1. */
export function messageEnregistrement(e: unknown): string {
  if (e instanceof ErreurApi) {
    if (e.statut === 403) return e.message || MESSAGES_DOSSIER.droit;
    return `Enregistrement impossible (${e.message || e.code}). Réessaie ou recharge la page.`;
  }
  return 'Enregistrement impossible (erreur inconnue). Réessaie ou recharge la page.';
}

const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/** Une erreur passagère : le serveur est occupé ou n'a pas répondu. */
const passagere = (e: unknown): boolean =>
  e instanceof ErreurApi && (e.statut === 0 || e.statut === 429 || e.statut >= 502);

/**
 * Donne tout de suite son identifiant à chaque nouvelle fiche. Renvoyer deux
 * fois le même lot (après une coupure) ne crée alors jamais de doublon.
 */
export function avecIdentifiants(modifications: Modification[]): {
  lot: Modification[];
  ids: (string | null)[];
} {
  const ids: (string | null)[] = [];
  const lot = modifications.map((m): Modification => {
    if (m.op !== 'ajouter') {
      ids.push(null);
      return m;
    }
    const id = nouvelId();
    ids.push(id);
    return { op: 'remplacer', collection: m.collection, id, donnees: m.donnees };
  });
  return { lot, ids };
}

interface Charge {
  d: Dossier;
  version: number;
  pret: boolean;
  erreur: string;
}

export function FournisseurDossier({
  societeId,
  moi,
  children,
}: {
  societeId: string;
  moi: Moi;
  children: ReactNode;
}) {
  const dire = useMessage();
  const [charge, setCharge] = useState<Charge>(() => ({
    d: dossierVide(),
    version: -1,
    pret: false,
    erreur: '',
  }));
  const [aujourdhui] = useState(() => aujourdhuiEnFrance());
  const [periode, setPeriode] = useState(() => periodeDuJour(aujourdhui));
  const version = useRef(-1);

  const lire = useCallback(
    (): Promise<void> =>
      appel<{ version: number } & Dossier>(cheminSociete(societeId, '/dossier')).then(
        (recu) => {
          const { version: v, ...d } = recu;
          version.current = v;
          setCharge({ d, version: v, pret: true, erreur: '' });
        },
        (e: unknown) => {
          const texte =
            e instanceof ErreurApi && e.statut === 403 ? e.message : MESSAGES_DOSSIER.perdu;
          setCharge((c) => ({ ...c, erreur: texte }));
        },
      ),
    [societeId],
  );

  // premier chargement, puis surveillance des changements faits ailleurs
  // (autre appareil, banque synchronisée, facture lue par le serveur)
  useEffect(() => {
    let actif = true;
    const verifier = (): void => {
      if (document.hidden) return;
      appel<{ version: number }>(cheminSociete(societeId, '/version'))
        .then(async (r) => {
          if (actif && r.version !== version.current) await lire();
        })
        .catch(() => undefined);
    };
    void lire();
    const minuteur = setInterval(verifier, RYTHME);
    document.addEventListener('visibilitychange', verifier);
    return () => {
      actif = false;
      clearInterval(minuteur);
      document.removeEventListener('visibilitychange', verifier);
    };
  }, [societeId, lire]);

  const enregistrer = useCallback(
    async (
      modifications: Modification[],
      sansRelire = false,
    ): Promise<(string | null)[] | null> => {
      if (!modifications.length) return [];
      const { lot, ids } = avecIdentifiants(modifications);
      for (let essai = 1; ; essai++) {
        try {
          await appel(cheminSociete(societeId, '/modifications'), {
            methode: 'POST',
            corps: { modifications: lot },
          });
          if (!sansRelire) await lire();
          return ids;
        } catch (e) {
          if (essai < 3 && passagere(e)) {
            await pause(800 + Math.random() * 1200);
            continue;
          }
          dire(messageEnregistrement(e));
          return null;
        }
      }
    },
    [societeId, lire, dire],
  );

  const valider = useCallback(
    async (resultat: ResultatSaisie): Promise<boolean> => {
      if (!resultat.ok) {
        dire(resultat.message);
        return false;
      }
      if (!(await enregistrer(resultat.modifications))) return false;
      dire([resultat.alerte, resultat.message].filter(Boolean).join(' · '));
      return true;
    },
    [enregistrer, dire],
  );

  const droits = moi.societes.find((s) => s.id === societeId)?.droits ?? null;
  const peut = useCallback(
    (rubrique: Rubrique, niveau: Niveau = 'faire') =>
      permet(droits, rubrique, niveau) && !(niveau === 'faire' && moi.lecture),
    [droits, moi.lecture],
  );

  const choisirPeriode = useCallback((y: number, q: number) => setPeriode({ y, q }), []);

  const etat = useMemo<EtatDossier>(
    () => ({
      societeId,
      moi,
      droits,
      simple: simplePour(droits, moi.role),
      peut,
      d: charge.d,
      bis: false,
      pret: charge.pret,
      erreur: charge.erreur,
      y: periode.y,
      q: periode.q,
      choisirPeriode,
      aujourdhui,
      enregistrer,
      valider,
      recharger: lire,
    }),
    [
      societeId,
      moi,
      droits,
      peut,
      charge,
      periode,
      choisirPeriode,
      aujourdhui,
      enregistrer,
      valider,
      lire,
    ],
  );

  return <Contexte.Provider value={etat}>{children}</Contexte.Provider>;
}
