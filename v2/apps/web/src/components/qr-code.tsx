'use client';

import { create } from 'qrcode';
import { useMemo } from 'react';

/** Marge blanche autour du code, en cases (le lecteur du téléphone en a besoin). */
const MARGE = 4;

/**
 * Un QR code dessiné dans la page (la v1 chargeait une bibliothèque depuis un
 * autre site : ici rien ne sort du navigateur, pas même la clé à scanner).
 */
export function QrCode({
  texte,
  taille = 180,
  libelle = "Code à scanner avec ton application d'authentification",
}: {
  texte: string;
  taille?: number;
  libelle?: string;
}) {
  const dessin = useMemo(() => {
    const { modules } = create(texte, { errorCorrectionLevel: 'M' });
    const n = modules.size;
    let chemin = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (modules.data[y * n + x]) chemin += `M${x + MARGE} ${y + MARGE}h1v1h-1z`;
      }
    }
    return { cote: n + 2 * MARGE, chemin };
  }, [texte]);
  return (
    <svg
      role="img"
      aria-label={libelle}
      width={taille}
      height={taille}
      viewBox={`0 0 ${dessin.cote} ${dessin.cote}`}
      shapeRendering="crispEdges"
    >
      <rect width={dessin.cote} height={dessin.cote} fill="#fff" />
      <path d={dessin.chemin} fill="#000" />
    </svg>
  );
}
