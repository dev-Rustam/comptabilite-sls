'use client';

import { type BulletinClient, eur } from '@compta/engine';
import { useState } from 'react';
import { Visionneuse } from '@/components/boite/visionneuse';
import { Liste } from '@/components/liste';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Actions } from '@/components/ui/table';
import { adresseSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { useEspace } from './donnees';

const cheminPdf = (b: BulletinClient): string => `/bulletins/${encodeURIComponent(b.id)}/pdf`;
const nomPdf = (b: BulletinClient): string =>
  `bulletin ${b.mois} ${b.salarie}`.toLowerCase().trim().replace(/\s+/g, '-') + '.pdf';

/** Les bulletins de paie, à voir et à télécharger. */
export function ListeBulletins({
  bulletins,
  montre = (t) => t,
}: {
  bulletins: readonly BulletinClient[];
  /** Sur l'accueil, les montants peuvent être cachés. */
  montre?: (texte: string) => string;
}) {
  const { societeId } = useDossier();
  const telecharger = useTelechargement();
  const [ouvert, setOuvert] = useState<BulletinClient | null>(null);
  return (
    <>
      <Liste
        nom="bulletins"
        colonnes={[
          { titre: 'Mois' },
          { titre: 'Salarié' },
          { titre: 'Net payé', droite: true },
          { titre: '' },
        ]}
        lignes={bulletins.map((b) => ({
          cle: b.id,
          cases: [b.mois, b.salarie, montre(eur(b.net)), ''],
          rendu: [
            <b key="m">{b.mois}</b>,
            undefined,
            undefined,
            <Actions key="a">
              <Button variant="outline" size="sm" onClick={() => setOuvert(b)}>
                Voir
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void telecharger(cheminPdf(b), nomPdf(b))}
              >
                Télécharger
              </Button>
            </Actions>,
          ],
        }))}
      />
      {ouvert && (
        <Fenetre
          titre={`${ouvert.mois} · ${ouvert.salarie}`}
          ouverte
          fermer={() => setOuvert(null)}
          large
        >
          <Visionneuse
            adresse={adresseSociete(societeId, cheminPdf(ouvert))}
            nom={nomPdf(ouvert)}
            vide=""
          />
          <BoutonsFenetre>
            <Button variant="outline" onClick={() => setOuvert(null)}>
              Fermer
            </Button>
          </BoutonsFenetre>
        </Fenetre>
      )}
    </>
  );
}

/** L'onglet Bulletins d'un client : son comptable les prépare, lui les lit. */
export function EcranBulletins() {
  const { espace, erreur } = useEspace();
  return (
    <section aria-label="Bulletins">
      <BarreTitre
        titre="Bulletins de paie"
        sousTitre="C’est ton comptable qui les prépare. Tu peux les voir et les télécharger."
      />
      {erreur ? (
        <p className="alerte" role="alert">
          {erreur}
        </p>
      ) : !espace ? null : espace.bulletins?.length ? (
        <ListeBulletins bulletins={espace.bulletins} />
      ) : (
        <Vide titre="Pas encore de bulletin">
          Ils apparaissent ici dès que ton comptable les a préparés.
        </Vide>
      )}
    </section>
  );
}
