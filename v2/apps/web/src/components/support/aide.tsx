'use client';

import type { StatutSupport } from '@compta/engine';
import { ArrowLeft, X } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';
import { aideDemandee } from '@/lib/client/ouvrir';
import { useSuivi } from '@/lib/client/suivi';
import {
  type AccueilSupport,
  type ConversationVue,
  DIRECT_AIDE,
  type NouveauSupport,
  quand,
} from '@/lib/support';
import type { Moi } from '@/lib/types';
import { cn } from '@/lib/utils';
import { CarteMessage, useArrivee } from './annonce';
import { type Envoi, Fil, Redaction } from './messages';

const SECONDE = 1000;
const ETATS: Readonly<Record<StatutSupport, string>> = {
  a_traiter: 'Envoyée',
  en_cours: 'Répondue',
  reglee: 'Réglée',
};
const NOUVELLE = 'nouvelle';
const LISTE = 'liste';

const direErreur = (e: unknown): string =>
  e instanceof ErreurApi && e.message ? e.message : 'Envoi impossible';

/** À qui poser une question de comptabilité : le comptable de la société ouverte, s'il y en a un. */
function sonComptable(moi: Moi, chemin: string): string {
  if (moi.role !== 'client' && moi.role !== 'admintest') return '';
  const id = /^\/s\/([a-z0-9]+)/.exec(chemin)?.[1];
  const societe = moi.societes.find((s) => s.id === id) ?? moi.societes[0];
  return societe?.comptable ?? '';
}

function Presence({ accueil }: { accueil: AccueilSupport }) {
  return (
    <p className="m-0 text-sm">
      {accueil.ouvert ? 'Nous sommes là.' : 'Nous ne sommes pas là pour l’instant.'}{' '}
      <span className="text-muted-foreground">Nous répondons {accueil.horaires}.</span>
    </p>
  );
}

/** Une conversation ouverte. Ce qui s'affiche est noté comme lu, sauf pendant « Voir comme ». */
function Conversation({
  id,
  regarde,
  brouillon,
  changer,
  lue,
}: {
  id: string;
  regarde: boolean;
  brouillon: string;
  changer: (t: string) => void;
  lue: () => void;
}) {
  const dire = useMessage();
  const chemin = `/support/conversations/${id}`;
  const { donnees: c, erreur, poser } = useSuivi<ConversationVue>(chemin, 4 * SECONDE, DIRECT_AIDE);
  const reponse = c?.messages.filter((m) => m.duSupport && !m.automatique).at(-1)?.id;
  useEffect(() => {
    if (!reponse || regarde) return;
    appel(chemin + '/lu', { corps: { message: reponse } })
      .then(lue)
      // pas grave : le chiffre partira à la prochaine ouverture
      .catch(() => undefined);
  }, [chemin, reponse, regarde, lue]);

  if (!c) return <p className={cn('m-4 text-sm', erreur && 'alerte')}>{erreur || 'Chargement…'}</p>;
  const envoyer = async (e: Envoi): Promise<boolean> => {
    try {
      poser(await appel<ConversationVue>(chemin + '/messages', { corps: e }));
      return true;
    } catch (erreurEnvoi) {
      dire(direErreur(erreurEnvoi));
      return false;
    }
  };
  return (
    <>
      <Fil messages={c.messages} cote="auteur" />
      {c.statut === 'reglee' && (
        <p className="text-muted-foreground border-border m-0 border-t px-4 py-2 text-sm">
          Cette question est réglée. Écris de nouveau si ce n’est pas le cas.
        </p>
      )}
      {!regarde && (
        <Redaction libelle="Ton message" texte={brouillon} changer={changer} envoyer={envoyer} />
      )}
    </>
  );
}

function Panneau({ moi }: { moi: Moi }) {
  const page = usePathname();
  const dire = useMessage();
  const regarde = !!moi.regarde;
  const [ouvert, setOuvert] = useState(false);
  const [vue, setVue] = useState<string>(LISTE);
  // ce qu'on a commencé à écrire survit à la fermeture du panneau
  const [brouillons, setBrouillons] = useState<Readonly<Record<string, string>>>({});
  const compteur = useSuivi<NouveauSupport>('/support/nouveau', 30 * SECONDE, DIRECT_AIDE);
  const {
    donnees: accueil,
    erreur,
    relire: relireAccueil,
  } = useSuivi<AccueilSupport>(ouvert ? '/support' : '', 15 * SECONDE, DIRECT_AIDE);
  const nombre = compteur.donnees?.nombre ?? 0;
  const { arrive, fermer: refermerAnnonce } = useArrivee(compteur.donnees?.dernier, ouvert);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // arrivée par le lien d'un mail
    const minuteur = setTimeout(() => {
      if (aideDemandee()) setOuvert(true);
    });
    return () => clearTimeout(minuteur);
  }, []);
  useEffect(() => {
    // à chaque changement de vue aussi : ce qui avait le curseur n'est plus là
    if (ouvert) panneau.current?.focus();
  }, [ouvert, vue]);

  const { relire: relireCompteur } = compteur;
  const lue = useCallback((): void => {
    relireCompteur();
    relireAccueil();
  }, [relireCompteur, relireAccueil]);

  const fermer = (): void => {
    setOuvert(false);
    // le bouton n'est là qu'une fois le panneau parti
    setTimeout(() => bouton.current?.focus());
  };

  if (!ouvert)
    return (
      <>
        <CarteMessage
          message={arrive}
          nom={arrive?.nom || 'Support'}
          ouvrir={() => {
            setVue(arrive?.conversation ?? LISTE);
            setOuvert(true);
          }}
          fermer={refermerAnnonce}
          className="bottom-[calc(max(16px,env(safe-area-inset-bottom,0px))+56px)]"
        />
        <button
          ref={bouton}
          type="button"
          aria-label={nombre ? `Aide, ${nombre} réponse${nombre > 1 ? 's' : ''} à lire` : 'Aide'}
          data-testid="bouton-aide"
          className="border-background bg-foreground text-background focus-visible:outline-ring fixed right-[max(16px,env(safe-area-inset-right,0px))] bottom-[max(16px,env(safe-area-inset-bottom,0px))] z-20 flex min-h-11 items-center gap-2 rounded-full border-[1.5px] px-5 text-[15px] font-semibold outline-none focus-visible:outline-[3px] focus-visible:outline-offset-2 print:hidden"
          onClick={() => {
            // on retrouve la conversation quittée, sauf si une réponse attend ailleurs
            if (nombre) setVue(LISTE);
            setOuvert(true);
          }}
        >
          Aide
          {nombre > 0 && (
            <span className="bg-accent text-accent-foreground min-w-6 rounded-full px-1.5 text-center text-sm">
              {nombre}
            </span>
          )}
        </button>
      </>
    );

  const conversations = accueil?.conversations ?? [];
  const nouvelle = vue === NOUVELLE || (vue === LISTE && !!accueil && !conversations.length);
  const comptable = sonComptable(moi, page);
  const ecrire = (cle: string) => (t: string) => setBrouillons((b) => ({ ...b, [cle]: t }));

  const demander = async (e: Envoi): Promise<boolean> => {
    try {
      const c = await appel<ConversationVue>('/support/conversations', { corps: { ...e, page } });
      setVue(c.id);
      relireAccueil();
      return true;
    } catch (erreurEnvoi) {
      dire(direErreur(erreurEnvoi));
      return false;
    }
  };

  let contenu: ReactNode;
  if (!accueil) {
    contenu = (
      <p className={cn('m-4 text-sm', erreur && 'alerte')} role={erreur ? 'alert' : undefined}>
        {erreur || 'Chargement…'}
      </p>
    );
  } else if (nouvelle) {
    contenu = (
      <>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <Presence accueil={accueil} />
          <p className="mt-3 mb-0 text-[15px]">
            Écris ce que tu cherches à faire, et ce qui bloque. Une capture d’écran aide beaucoup.
          </p>
          {(moi.role === 'client' || moi.role === 'admintest') && (
            <p className="mt-3 mb-0 text-[15px]" data-testid="rappel-comptable">
              {comptable
                ? `Pour une question de comptabilité (une charge, un taux, une déclaration), écris plutôt à ton comptable, ${comptable}.`
                : 'Ici, nous t’aidons à te servir du logiciel. Pour une question de comptabilité, vois avec un comptable.'}
            </p>
          )}
        </div>
        {regarde ? (
          <p className="text-muted-foreground border-border m-0 border-t px-4 py-3 text-sm">
            Aucune question posée.
          </p>
        ) : (
          <Redaction
            libelle="Ta question"
            texte={brouillons[NOUVELLE] ?? ''}
            changer={ecrire(NOUVELLE)}
            envoyer={demander}
          />
        )}
      </>
    );
  } else if (vue === LISTE) {
    contenu = (
      <>
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <Presence accueil={accueil} />
          <ul className="m-0 mt-3 list-none p-0" data-testid="mes-questions">
            {conversations.map((c) => (
              <li key={c.id} className="border-border border-b">
                <button
                  type="button"
                  className="focus-visible:outline-ring hover:bg-muted -mx-2 block w-[calc(100%+16px)] rounded-md px-2 py-3 text-left outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
                  onClick={() => setVue(c.id)}
                >
                  <span className={cn('block break-words', c.nonLus > 0 && 'font-semibold')}>
                    {c.extrait}
                  </span>
                  <span className="text-muted-foreground mt-1 flex items-center gap-2 text-[13px]">
                    {c.nonLus > 0 ? (
                      <Badge variant="ok">
                        {c.nonLus > 1 ? `${c.nonLus} réponses` : 'Nouvelle réponse'}
                      </Badge>
                    ) : (
                      <span>{ETATS[c.statut]}</span>
                    )}
                    <span>{quand(c.dernierLe, new Date())}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {!regarde && (
          <div className="border-border border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom,0px))]">
            <Button className="w-full" onClick={() => setVue(NOUVELLE)}>
              Poser une nouvelle question
            </Button>
          </div>
        )}
      </>
    );
  } else {
    contenu = (
      <Conversation
        key={vue}
        id={vue}
        regarde={regarde}
        brouillon={brouillons[vue] ?? ''}
        changer={ecrire(vue)}
        lue={lue}
      />
    );
  }

  return (
    <div
      ref={panneau}
      role="dialog"
      aria-label="Aide"
      tabIndex={-1}
      className="border-border bg-background tel:inset-auto tel:right-4 tel:bottom-4 tel:h-[min(620px,calc(100dvh-32px))] tel:w-[400px] tel:rounded-[10px] tel:border tel:shadow-[0_8px_32px_rgb(0_0_0/0.18)] fixed inset-0 z-[35] flex flex-col overflow-hidden outline-none print:hidden"
      onKeyDown={(e) => {
        if (e.key === 'Escape') fermer();
      }}
    >
      <div className="border-border flex items-center gap-1 border-b py-2 pr-2 pl-4">
        {conversations.length > 0 && vue !== LISTE && (
          <button
            type="button"
            aria-label="Mes questions"
            className="focus-visible:outline-ring -ml-2.5 flex size-11 items-center justify-center rounded-md outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
            onClick={() => setVue(LISTE)}
          >
            <ArrowLeft className="size-5" aria-hidden />
          </button>
        )}
        <h2 className="m-0 flex-1 text-xl">Aide</h2>
        <button
          type="button"
          aria-label="Fermer"
          className="focus-visible:outline-ring flex size-11 items-center justify-center rounded-md outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
          onClick={fermer}
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      {contenu}
    </div>
  );
}

/**
 * Le bouton « Aide », sur toutes les pages d'un client, d'un comptable et de leurs équipes. Le super
 * administrateur et son équipe n'en ont pas : ils répondent depuis l'onglet « Support ».
 */
export function Aide({ moi }: { moi: Moi }) {
  if (moi.role === 'superadmin' || moi.role === 'aide') return null;
  return <Panneau moi={moi} />;
}
