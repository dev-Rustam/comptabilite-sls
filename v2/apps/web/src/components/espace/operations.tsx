'use client';

import { ecranBanque, eur, fichierBanque, frDate, num } from '@compta/engine';
import { useMemo } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Actions } from '@/components/ui/table';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';

/** Les opérations de la banque, pour un client qui les regarde : son comptable les classe. */
export function OperationsARegarder() {
  const { d, y, q } = useDossier();
  const L = useMemo(() => ecranBanque(d, y, q).lignes, [d, y, q]);
  return (
    <>
      <BarreTitre titre="Opérations" />
      {L.length ? (
        <Liste
          nom="operations"
          colonnes={[
            { titre: 'Date' },
            { titre: 'Libellé' },
            { titre: 'Débit', droite: true },
            { titre: 'Crédit', droite: true },
            { titre: 'Rangé dans' },
            { titre: '' },
          ]}
          lignes={L.map(({ b, classement }) => {
            const montant = num(b.montant);
            const facture = fichierBanque(d, b);
            return {
              cle: b.id,
              tri: [b.date],
              cases: [
                frDate(b.date),
                b.libelle ?? '',
                montant < 0 ? eur(-montant) : '',
                montant < 0 ? '' : eur(montant),
                classement || 'Pas encore rangé',
                '',
              ],
              rendu: [
                undefined,
                undefined,
                undefined,
                undefined,
                classement ? undefined : <Badge key="c">Pas encore rangé</Badge>,
                facture?.id && (
                  <Actions key="a">
                    <Button variant="outline" size="sm" asChild>
                      <a
                        href={adresseFichier(facture.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Voir la facture
                      </a>
                    </Button>
                  </Actions>
                ),
              ],
            };
          })}
        />
      ) : (
        <Vide titre="Aucune opération sur cette période">
          Choisis un autre trimestre ou une autre année en haut de la page.
        </Vide>
      )}
    </>
  );
}
