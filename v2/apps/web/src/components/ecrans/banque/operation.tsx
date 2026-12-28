'use client';

import {
  bankJustified,
  bankSale,
  bankTva,
  classementBanque,
  ecranBanque,
  eur,
  fichierBanque,
  frDate,
  needsJustif,
  num,
  suiviBanque,
} from '@compta/engine';
import { useMemo } from 'react';
import { DocumentIntrouvable, Fiche, PageDetail, voisins } from '@/components/boite/page-detail';
import { Visionneuse } from '@/components/boite/visionneuse';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from '@/components/ecrans/justificatifs/depot';
import { BoutonFichiers } from '@/components/outils';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { VentilationOperation } from './ventilation-banque';

/** La page d'une opération de la banque : sa facture, ce qui lui est relié et son compte. */
export function DetailOperation({ id }: { id: string }) {
  const { societeId, d, y, q, moi } = useDossier();
  const { enCours, deposer } = useDepot();
  const retour = adressePage(societeId, 'banque');
  const b = d.banque.find((x) => x.id === id);
  const position = useMemo(
    () =>
      voisins(
        ecranBanque(d, y, q).lignes.map((l) => l.b.id),
        id,
        (x) => adressePage(societeId, 'banque', 'operation', x),
      ),
    [d, y, q, id, societeId],
  );
  if (!b) return <DocumentIntrouvable retour={retour} />;
  const depense = num(b.montant) < 0;
  const facture = fichierBanque(d, b);
  const manque = needsJustif(b) && !bankJustified(d, b);
  const tva = depense ? bankTva(d, b) : (bankSale(b)?.tva ?? 0);
  return (
    <PageDetail
      titre={b.libelle || 'Opération'}
      retour={retour}
      collection="banque"
      id={b.id}
      suivi={suiviBanque(d, b)}
      archiveSeule
      remarque={b.remarque}
      position={position}
      apercu={
        <Visionneuse
          key={facture?.id ?? ''}
          adresse={facture?.id ? adresseFichier(facture.id) : ''}
          nom={facture?.name ?? 'facture'}
          vide={
            manque ? (
              <>
                <p className="mt-0">Cette dépense n&apos;a pas encore sa facture.</p>
                {!moi.lecture && (
                  <BoutonFichiers
                    accept={ACCEPTE_JUSTIFICATIFS}
                    choisir={(F) => void deposer(F, b.id)}
                    disabled={enCours > 0}
                    nom="joindre-facture"
                  >
                    {enCours ? 'Lecture en cours…' : 'Joindre la facture'}
                  </BoutonFichiers>
                )}
              </>
            ) : (
              'Pas de facture à montrer pour cette opération.'
            )
          }
        />
      }
    >
      <Fiche
        champs={[
          ['Date', frDate(b.date)],
          [depense ? 'Débit' : 'Crédit', eur(Math.abs(num(b.montant)))],
          ['Compte', b.lien ? classementBanque(d, b) : 'À classer'],
          ...(tva ? [['TVA', eur(tva)] as const] : []),
        ]}
      />
      <div className="mt-5">
        <VentilationOperation b={b} />
      </div>
    </PageDetail>
  );
}
