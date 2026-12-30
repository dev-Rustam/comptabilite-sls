'use client';

import { STATUTS_SUPPORT, type StatutSupport } from '@compta/engine';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { BoutonVoirComme } from '@/components/administration/voir-comme';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import { ROLES, adresseCompte, adresseProfilSociete } from '@/lib/administration';
import { ErreurApi, appel } from '@/lib/client/api';
import { lienSuivi } from '@/lib/client/ouvrir';
import { useSuivi } from '@/lib/client/suivi';
import {
  type ConversationDuSupport,
  DIRECT_SUPPORT,
  type LigneSupport,
  type ListeSupport,
  duree,
  nomPage,
  quand,
} from '@/lib/support';
import { type Moi, peutAider } from '@/lib/types';
import { cn } from '@/lib/utils';
import { supportChange } from './compteur';
import { type Envoi, Fil, Redaction } from './messages';
import { AlerteMail, ReglagesDuSupport } from './reglages';

const SUPPORT = '/administration/support';
const TITRES: Readonly<Record<StatutSupport, string>> = {
  a_traiter: 'À traiter',
  en_cours: 'En cours',
  reglee: 'Réglées',
};
const VIDES: Readonly<Record<StatutSupport, readonly [string, string]>> = {
  a_traiter: ['Personne n’attend', 'Les questions posées depuis « Aide » arrivent ici.'],
  en_cours: ['Rien en cours', 'Une question à laquelle tu as répondu se range ici.'],
  reglee: ['Rien de réglé', 'Une question terminée se range ici, et revient si on t’écrit.'],
};

const direErreur = (e: unknown): string =>
  e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible';

/** Relit la liste après un geste sur la conversation ouverte. */
const RelireListe = createContext<() => void>(() => undefined);

function Ligne({ c, ouverte }: { c: LigneSupport; ouverte: boolean }) {
  const maintenant = new Date();
  return (
    <li className="border-border border-b">
      <Link
        href={`/admin/support/${c.id}`}
        aria-current={ouverte ? 'true' : undefined}
        className={cn(
          'focus-visible:outline-ring hover:bg-muted block px-3 py-3 no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]',
          ouverte && 'bg-muted',
        )}
      >
        <span className="flex items-baseline justify-between gap-3">
          <b className="truncate">{c.auteur.nom}</b>
          <span className="text-muted-foreground flex-none text-[13px]">
            {c.attendLe
              ? `attend depuis ${duree(c.attendLe, maintenant)}`
              : quand(c.dernierLe, maintenant)}
          </span>
        </span>
        {c.societe && (
          <span className="text-muted-foreground block truncate text-[13px]">{c.societe.nom}</span>
        )}
        <span className="mt-1 line-clamp-2 text-[15px] break-words">{c.extrait}</span>
        {c.prisPar && (
          <span className="text-muted-foreground mt-1 block text-[13px]">
            {c.prisPar.moi ? 'Tu t’en occupes' : `${c.prisPar.nom} s’en occupe`}
          </span>
        )}
      </Link>
    </li>
  );
}

/** L'onglet « Support » : la liste à gauche, la conversation à droite ; l'une ou l'autre au téléphone. */
export function BoiteSupport({ moi, children }: { moi: Moi; children: ReactNode }) {
  const { id } = useParams<{ id?: string }>();
  const [statut, setStatut] = useState<StatutSupport>('a_traiter');
  const [reglages, setReglages] = useState(false);
  const {
    donnees: liste,
    erreur,
    relire,
  } = useSuivi<ListeSupport>(`${SUPPORT}?statut=${statut}`, 10_000, DIRECT_SUPPORT);
  // les chiffres restent affichés pendant qu'on passe d'une liste à l'autre
  const [nombres, setNombres] = useState<ListeSupport['nombres'] | null>(null);
  if (liste && liste.nombres !== nombres) setNombres(liste.nombres);
  useEffect(() => lienSuivi(), []);
  const superAdmin = moi.role === 'superadmin';

  return (
    <RelireListe.Provider value={relire}>
      <div className={cn(id && 'max-lg:hidden')}>
        <BarreTitre titre="Support" sousTitre="Les questions posées depuis le bouton « Aide ».">
          {superAdmin && (
            <Button variant="outline" onClick={() => setReglages(true)}>
              Réglages
            </Button>
          )}
        </BarreTitre>
        {superAdmin && !reglages && <AlerteMail regler={() => setReglages(true)} />}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <section aria-label="Conversations" className={cn(id && 'max-lg:hidden')}>
          <Segments
            libelle="Conversations à montrer"
            valeur={statut}
            choisir={setStatut}
            choix={STATUTS_SUPPORT.map((s) => [
              s,
              nombres?.[s] ? `${TITRES[s]} (${nombres[s]})` : TITRES[s],
            ])}
          />
          {erreur ? (
            <p className="alerte" role="alert">
              {erreur}
            </p>
          ) : !liste ? (
            <p className="text-muted-foreground text-sm">Chargement…</p>
          ) : liste.conversations.length ? (
            <>
              <ul className="border-border m-0 list-none border-t p-0" data-testid="conversations">
                {liste.conversations.map((c) => (
                  <Ligne key={c.id} c={c} ouverte={c.id === id} />
                ))}
              </ul>
              {liste.nombres[statut] > liste.conversations.length && (
                <p className="note">
                  Les {liste.conversations.length} premières sur {liste.nombres[statut]}.
                </p>
              )}
            </>
          ) : (
            <Vide titre={VIDES[statut][0]}>{VIDES[statut][1]}</Vide>
          )}
        </section>
        <section aria-label="Conversation ouverte" className={cn(!id && 'max-lg:hidden')}>
          {children}
        </section>
      </div>
      {reglages && <ReglagesDuSupport fermer={() => setReglages(false)} />}
    </RelireListe.Provider>
  );
}

/** Une conversation, avec de quoi comprendre la question : qui écrit, sa société, sa page. */
export function EcranConversation({ id, moi }: { id: string; moi: Moi }) {
  const dire = useMessage();
  const relireListe = useContext(RelireListe);
  const chemin = `${SUPPORT}/${encodeURIComponent(id)}`;
  const {
    donnees: c,
    erreur,
    relire,
    poser,
  } = useSuivi<ConversationDuSupport>(chemin, 4_000, DIRECT_SUPPORT);
  const [texte, setTexte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const question = c?.messages.filter((m) => !m.duSupport).at(-1)?.id;
  useEffect(() => {
    if (!question) return;
    // (raté : la personne en charge recevra un mail de trop, rien de plus)
    appel(chemin + '/lu', { corps: { message: question } }).catch(() => undefined);
  }, [chemin, question]);

  const change = useCallback(
    (lue: ConversationDuSupport): void => {
      poser(lue);
      relireListe();
      supportChange();
    },
    [poser, relireListe],
  );
  const rate = (e: unknown): void => {
    dire(direErreur(e));
    // quelqu'un d'autre a agi entre-temps : montrer où on en est
    relire();
  };

  const retour = (
    <Link
      href="/admin/support"
      className="mb-3 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium lg:hidden"
    >
      <ArrowLeft className="size-4" aria-hidden /> Toutes les questions
    </Link>
  );
  if (!c)
    return (
      <>
        {retour}
        <p
          className={cn('text-sm', erreur ? 'alerte' : 'text-muted-foreground')}
          role={erreur ? 'alert' : undefined}
        >
          {erreur || 'Chargement…'}
        </p>
      </>
    );

  const agir = (geste: object): void => {
    setEnvoi(true);
    appel<ConversationDuSupport>(chemin, { methode: 'PUT', corps: geste })
      .then(change)
      .catch(rate)
      .finally(() => setEnvoi(false));
  };
  const envoyer = async (e: Envoi): Promise<boolean> => {
    try {
      change(await appel<ConversationDuSupport>(chemin + '/messages', { corps: e }));
      return true;
    } catch (erreurEnvoi) {
      rate(erreurEnvoi);
      return false;
    }
  };

  const { auteur, societe, prisPar } = c;
  const page = nomPage(c.page);
  // l'équipe ne voit pas les comptes d'essai du super administrateur
  const profil = auteur.role !== 'admintest' || moi.role === 'superadmin';
  const autre = prisPar && !prisPar.moi ? prisPar : null;
  return (
    <>
      {retour}
      <div className="border-border flex h-[min(720px,calc(100dvh-120px))] min-h-[420px] flex-col border">
        <div className="border-border border-b px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <h3 className="mb-1 break-words" data-testid="qui-ecrit">
                {profil ? <Link href={adresseCompte(auteur.id)}>{auteur.nom}</Link> : auteur.nom}
              </h3>
              <p className="text-muted-foreground m-0 text-sm" data-testid="contexte">
                {ROLES[auteur.role]}
                {societe && (
                  <>
                    {' · '}
                    <Link href={adresseProfilSociete(societe.id)}>{societe.nom}</Link>
                  </>
                )}
                {page && ` · écrit depuis «\u00a0${page}\u00a0»`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {peutAider(moi, 'voirComme') && auteur.role !== 'admintest' && (
                <BoutonVoirComme id={auteur.id} petit />
              )}
              {c.statut === 'reglee' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={envoi}
                  onClick={() => agir({ geste: 'rouvrir' })}
                >
                  Rouvrir
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={envoi}
                  onClick={() => agir({ geste: 'regler', message: c.messages.at(-1)?.id ?? '' })}
                >
                  C’est réglé
                </Button>
              )}
            </div>
          </div>
          {!prisPar && c.statut !== 'reglee' && (
            <p className="mt-2 mb-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              Personne ne s’en occupe encore.
              <Button
                size="sm"
                variant="outline"
                disabled={envoi}
                onClick={() => agir({ geste: 'prendre', depuis: null })}
              >
                Je m’en occupe
              </Button>
            </p>
          )}
        </div>
        <Fil messages={c.messages} cote="support" />
        {autre ? (
          <div className="border-border flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p className="m-0" data-testid="pris-par">
              {autre.nom} s’en occupe.
            </p>
            <Button
              size="sm"
              disabled={envoi}
              onClick={() => agir({ geste: 'prendre', depuis: autre.id })}
            >
              Prendre la main
            </Button>
          </div>
        ) : (
          <Redaction libelle="Ta réponse" texte={texte} changer={setTexte} envoyer={envoyer} />
        )}
      </div>
    </>
  );
}
