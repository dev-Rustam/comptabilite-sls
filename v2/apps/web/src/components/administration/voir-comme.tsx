'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appelSession } from '@/lib/client/api';

/** « Voir comme » : ouvre l'écran exact d'un compte, en lecture seule. Le passage est noté au journal. */
export function BoutonVoirComme({ id, petit = false }: { id: string; petit?: boolean }) {
  const dire = useMessage();
  const [envoi, setEnvoi] = useState(false);
  return (
    <Button
      size={petit ? 'sm' : 'default'}
      variant={petit ? 'outline' : 'default'}
      disabled={envoi}
      onClick={() => {
        setEnvoi(true);
        appelSession('voir-comme', { compte: id })
          .then(() => window.location.assign('/'))
          .catch((e: unknown) => {
            setEnvoi(false);
            dire(e instanceof ErreurApi && e.message ? e.message : 'Ouverture impossible');
          });
      }}
    >
      Voir comme
    </Button>
  );
}
