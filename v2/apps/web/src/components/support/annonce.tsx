'use client';

import { X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useSuivi } from '@/lib/client/suivi';
import { DIRECT_SUPPORT, type MessageArrive, type NouveauSupport } from '@/lib/support';
import type { Moi } from '@/lib/types';
import { peutAider } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Le message à annoncer : celui qui arrive pendant que la page est ouverte. Ce qui attendait déjà à
 * l'ouverture n'est qu'un chiffre.
 *
 * @param dernier le dernier message pas encore lu ; `undefined` : on ne sait pas encore
 * @param sousLesYeux la personne a déjà les messages devant elle : rien à annoncer
 */
export function useArrivee(
  dernier: MessageArrive | null | undefined,
  sousLesYeux: boolean,
): { arrive: MessageArrive | null; fermer: () => void } {
  // la date du dernier message annoncé et refermé, ou déjà sous les yeux
  const [vu, setVu] = useState<string | null>(null);
  const date = dernier?.creeLe ?? '';
  const neuf = vu !== null && date > vu;
  if (dernier !== undefined && (vu === null || (sousLesYeux && neuf))) setVu(date);
  return { arrive: neuf && !sousLesYeux ? (dernier ?? null) : null, fermer: () => setVu(date) };
}

/** La petite carte qui annonce un message, en bas à droite : un clic l'ouvre. */
export function CarteMessage({
  message,
  nom,
  ouvrir,
  fermer,
  className,
}: {
  message: MessageArrive | null;
  nom: string;
  ouvrir: () => void;
  fermer: () => void;
  className: string;
}) {
  return (
    // toujours présent : les lecteurs d'écran annoncent chaque nouveau message
    <div
      role="status"
      className={cn(
        'fixed right-[max(16px,env(safe-area-inset-right,0px))] z-20 print:hidden',
        className,
      )}
    >
      {message && (
        <div
          data-testid="message-arrive"
          className="border-border bg-background flex w-[min(340px,calc(100vw-32px))] items-start rounded-[10px] border shadow-[0_8px_32px_rgb(0_0_0/0.18)]"
        >
          <button
            type="button"
            className="focus-visible:outline-ring min-w-0 flex-1 rounded-[10px] py-3 pl-4 text-left outline-none focus-visible:outline-[3px]"
            onClick={ouvrir}
          >
            <span className="block truncate font-semibold">{nom}</span>
            <span className="mt-0.5 line-clamp-2 text-[15px] break-words">{message.extrait}</span>
          </button>
          <button
            type="button"
            aria-label="Fermer l’annonce"
            className="focus-visible:outline-ring flex size-11 flex-none items-center justify-center rounded-[10px] outline-none focus-visible:outline-[3px]"
            onClick={fermer}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

function Annonce() {
  const page = usePathname();
  const aller = useRouter();
  const { donnees } = useSuivi<NouveauSupport>(
    '/administration/support/nouveau',
    30_000,
    DIRECT_SUPPORT,
  );
  // dans l'onglet « Support », la liste et la conversation se mettent à jour toutes seules
  const { arrive, fermer } = useArrivee(donnees?.dernier, page.startsWith('/admin/support'));
  return (
    <CarteMessage
      message={arrive}
      nom={arrive?.nom ?? ''}
      ouvrir={() => {
        fermer();
        aller.push(`/admin/support/${arrive?.conversation ?? ''}`);
      }}
      fermer={fermer}
      className="bottom-[max(16px,env(safe-area-inset-bottom,0px))]"
    />
  );
}

/** Prévient ceux qui répondent au support, où qu'ils soient dans le logiciel. */
export function AnnonceSupport({ moi }: { moi: Moi }) {
  return peutAider(moi, 'support') ? <Annonce /> : null;
}
