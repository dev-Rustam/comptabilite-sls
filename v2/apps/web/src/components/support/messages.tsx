'use client';

import { JOINTS_SUPPORT, MESSAGE_SUPPORT_MAX } from '@compta/engine';
import { Paperclip, X } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/input';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseJoint, envoyerJoint } from '@/lib/client/api';
import { type JointVu, type MessageVu, estImage, heure, jourDuMessage } from '@/lib/support';
import { cn } from '@/lib/utils';

export type Cote = 'auteur' | 'support';

function Joint({ joint }: { joint: JointVu }) {
  const adresse = adresseJoint(joint.id);
  return (
    <a href={adresse} target="_blank" rel="noreferrer" className="block break-words">
      {estImage(joint.id) ? (
        // une image de l'API, réservée à ce compte : rien à préparer par Next
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={adresse}
          alt={joint.nom}
          className="max-h-60 max-w-full rounded-md bg-white object-contain"
        />
      ) : (
        joint.nom
      )}
    </a>
  );
}

/** Les messages d'une conversation, du plus ancien au plus récent : les siens à droite. */
export function Fil({ messages, cote }: { messages: readonly MessageVu[]; cote: Cote }) {
  const fin = useRef<HTMLDivElement>(null);
  const dernier = messages.at(-1)?.id;
  useEffect(() => {
    // on défile le fil lui-même, jamais la page
    const fil = fin.current?.parentElement;
    if (fil) fil.scrollTop = fil.scrollHeight;
  }, [dernier]);
  const maintenant = new Date();
  const jours = messages.map((m) => jourDuMessage(m.creeLe, maintenant));
  return (
    <div
      role="log"
      aria-label="Messages"
      data-testid="fil"
      tabIndex={0}
      className="focus-visible:outline-ring flex-1 overflow-y-auto overscroll-contain px-4 py-3 outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
    >
      {messages.map((m, i) => {
        const deMoi = (cote === 'support') === m.duSupport;
        const nom = m.automatique
          ? 'Réponse automatique'
          : m.nom || (m.duSupport ? 'Support' : cote === 'auteur' ? 'Toi' : 'Compte supprimé');
        return (
          <Fragment key={m.id}>
            {jours[i] !== jours[i - 1] && (
              <p className="text-muted-foreground my-3 text-center text-[13px]">{jours[i]}</p>
            )}
            <div
              data-testid="message-support"
              className={cn('mb-3 flex flex-col', deMoi ? 'items-end' : 'items-start')}
            >
              <div
                className={cn(
                  'max-w-[88%] rounded-[10px] px-3 py-2 text-[15px] break-words whitespace-pre-wrap',
                  m.automatique
                    ? 'border-border border'
                    : deMoi
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-muted text-foreground',
                )}
              >
                {m.texte}
                {m.joint && (
                  <div className={m.texte ? 'mt-2' : undefined}>
                    <Joint joint={m.joint} />
                  </div>
                )}
              </div>
              <span className="text-muted-foreground mt-1 text-xs">
                {deMoi && cote === 'auteur' ? 'Toi' : nom}, {heure(m.creeLe)}
              </span>
            </div>
          </Fragment>
        );
      })}
      <div ref={fin} />
    </div>
  );
}

export interface Envoi {
  texte: string;
  joint?: string;
}

/**
 * La zone où l'on écrit. Entrée envoie sur un ordinateur ; au doigt, elle va à la ligne. Une capture
 * se choisit, ou se colle directement.
 */
export function Redaction({
  libelle,
  texte,
  changer,
  envoyer,
}: {
  libelle: string;
  texte: string;
  changer: (t: string) => void;
  /** Rend faux si l'envoi a échoué : ce qui était écrit reste là. */
  envoyer: (e: Envoi) => Promise<boolean>;
}) {
  const dire = useMessage();
  const [joint, setJoint] = useState<JointVu | null>(null);
  const [occupe, setOccupe] = useState<'' | 'joint' | 'envoi'>('');
  const choix = useRef<HTMLInputElement>(null);
  const pret = !occupe && (!!texte.trim() || !!joint);

  const joindre = (fichier: File): void => {
    setOccupe('joint');
    envoyerJoint(fichier)
      .then(setJoint)
      .catch((e: unknown) =>
        dire(e instanceof ErreurApi && e.message ? e.message : 'Envoi de la capture impossible'),
      )
      .finally(() => setOccupe(''));
  };
  const partir = async (): Promise<void> => {
    if (!pret) return;
    setOccupe('envoi');
    if (await envoyer({ texte, ...(joint ? { joint: joint.id } : {}) })) {
      changer('');
      setJoint(null);
    }
    setOccupe('');
  };

  return (
    <form
      className="border-border border-t px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom,0px))]"
      onSubmit={(e) => {
        e.preventDefault();
        void partir();
      }}
    >
      <Textarea
        aria-label={libelle}
        placeholder={libelle}
        rows={3}
        maxLength={MESSAGE_SUPPORT_MAX}
        className="max-h-40 resize-none"
        value={texte}
        // (pas `disabled` : le curseur quitterait la case, et il faudrait recliquer pour continuer)
        readOnly={occupe === 'envoi'}
        onChange={(e) => changer(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          if (!window.matchMedia('(pointer: fine)').matches) return;
          e.preventDefault();
          void partir();
        }}
        onPaste={(e) => {
          const image = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
          if (!image || occupe) return;
          e.preventDefault();
          joindre(image);
        }}
      />
      {joint && (
        <p className="mt-2 mb-0 flex items-center gap-1.5 text-sm" data-testid="capture-jointe">
          <span className="truncate">{joint.nom}</span>
          <button
            type="button"
            aria-label="Retirer la capture"
            className="focus-visible:outline-ring flex size-8 flex-none items-center justify-center rounded-md outline-none focus-visible:outline-[3px]"
            onClick={() => setJoint(null)}
          >
            <X className="size-4" aria-hidden />
          </button>
        </p>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <input
          ref={choix}
          type="file"
          accept={JOINTS_SUPPORT.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-label="Capture à joindre"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) joindre(f);
          }}
        />
        <Button
          size="sm"
          variant="ghost"
          className="-ml-2.5 font-medium"
          disabled={!!occupe || !!joint}
          onClick={() => choix.current?.click()}
        >
          <Paperclip className="size-4" aria-hidden />
          {occupe === 'joint' ? 'Envoi de la capture…' : 'Joindre une capture'}
        </Button>
        <Button type="submit" size="sm" className="min-h-10 px-4" disabled={!pret}>
          Envoyer
        </Button>
      </div>
    </form>
  );
}
