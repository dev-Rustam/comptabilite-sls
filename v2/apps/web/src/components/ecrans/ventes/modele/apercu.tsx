'use client';

import type { FabriquePdf, FactureDessinee, ZoneFacture } from '@compta/engine';
import { ApercuPdf } from '@/components/apercu-pdf';
import { cn } from '@/lib/utils';

/** Une page A4, en millimètres. */
const PAGE = { l: 210, h: 297 };

const NOMS_ZONES: Readonly<Record<ZoneFacture, string>> = {
  logo: 'le logo',
  societe: 'ta société',
  titre: 'le titre',
  client: 'le client',
  tableau: 'le tableau',
  totaux: 'les totaux',
  reglement: 'le règlement',
  message: 'le message de fin',
  mentions: 'les mentions',
};

/**
 * L'aperçu de la facture : le vrai PDF, redessiné à chaque réglage. Un clic sur
 * une partie de la page ouvre le réglage qui la commande.
 */
export function ApercuFacture({
  dessiner,
  choisir,
}: {
  dessiner: (nouveau: FabriquePdf) => FactureDessinee;
  choisir: (zone: ZoneFacture) => void;
}) {
  return (
    <ApercuPdf
      testid="apercu-modele"
      dessiner={dessiner}
      dessus={({ zones }, page) =>
        zones
          .filter((z) => z.page === page)
          .map((z, k) => (
            <button
              key={k}
              type="button"
              aria-label={`Régler ${NOMS_ZONES[z.zone]}`}
              title={`Régler ${NOMS_ZONES[z.zone]}`}
              data-testid={`zone-${z.zone}`}
              onClick={() => choisir(z.zone)}
              className={cn(
                'absolute rounded-sm border-2 border-transparent bg-transparent outline-none',
                // la page est toujours blanche, même dans le thème sombre
                'hover:border-neutral-900 hover:bg-neutral-900/5 focus-visible:border-neutral-900',
              )}
              style={{
                left: `${(z.x / PAGE.l) * 100}%`,
                top: `${(z.y / PAGE.h) * 100}%`,
                width: `${(z.l / PAGE.l) * 100}%`,
                height: `${(z.h / PAGE.h) * 100}%`,
              }}
            />
          ))
      }
    />
  );
}
