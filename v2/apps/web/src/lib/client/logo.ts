import { type LogoPdf, lireLogo } from '@compta/engine';
import { useEffect, useState } from 'react';
import { adresseFichier } from './api';

/** Le logo du modèle de facture, relu pour être dessiné ; `null` tant qu'il n'est pas là. */
export function useLogo(id: string): LogoPdf | null {
  const [logo, setLogo] = useState<{ id: string; image: LogoPdf | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    let voulu = true;
    void fetch(adresseFichier(id), { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? lireLogo(new Uint8Array(await r.arrayBuffer())) : null))
      .catch(() => null)
      .then((image) => voulu && setLogo({ id, image }));
    return () => {
      voulu = false;
    };
  }, [id]);
  return logo?.id === id ? logo.image : null;
}
