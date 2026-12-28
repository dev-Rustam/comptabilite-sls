'use client';

import {
  dansOnglet,
  eur,
  frDate,
  invT,
  listeFactures,
  proposerCompteVente,
  suiviFacture,
  ventilationVente,
  ventilerVente,
} from '@compta/engine';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { BlocArticles } from '@/components/articles/bloc-articles';
import { ongletChoisi } from '@/components/boite/boite-documents';
import { DocumentIntrouvable, Fiche, PageDetail, voisins } from '@/components/boite/page-detail';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Visionneuse } from '@/components/boite/visionneuse';
import { BlocEncaissement } from '@/components/reglement-vente';
import { adresseFichier, adresseSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { FormulaireVente } from './formulaire-vente';

/** La page d'une facture de vente. */
export function DetailFacture({ id }: { id: string }) {
  const { societeId, simple, d, y, q, aujourdhui } = useDossier();
  const router = useRouter();
  const [modifiee, setModifiee] = useState(false);
  const retour = adressePage(societeId, 'ventes');
  const f = d.factures.find((x) => x.id === id);
  const position = useMemo(() => {
    const onglet = ongletChoisi('factures');
    const ids = listeFactures(d, y, q, aujourdhui)
      .filter((l) => simple || l.f.id === id || dansOnglet(suiviFacture(l.f).etat, onglet))
      .map((l) => l.f.id);
    return voisins(ids, id, (x) => adressePage(societeId, 'ventes', 'facture', x));
  }, [d, y, q, aujourdhui, id, societeId, simple]);

  if (!f) return <DocumentIntrouvable retour={retour} />;
  const t = invT(f);
  const depart = ventilationVente(f);
  const nom = `Facture ${f.numero || 'sans numéro'}`;

  return (
    <>
      <PageDetail
        titre={nom}
        retour={retour}
        collection="factures"
        id={f.id}
        suivi={suiviFacture(f)}
        remarque={f.remarque}
        position={position}
        actions={[{ nom: 'Modifier la facture', faire: () => setModifiee(true) }]}
        apercu={
          <Visionneuse
            // une facture faite ici est redessinée quand elle change
            key={
              f.fichier?.id ??
              JSON.stringify([f.lignes, f.date, f.client, f.clientAdr, f.clientGenre, f.modele])
            }
            adresse={
              f.fichier
                ? adresseFichier(f.fichier.id)
                : adresseSociete(societeId, `/factures/${encodeURIComponent(f.id)}/pdf`)
            }
            nom={f.fichier?.name ?? `${f.numero ?? 'facture'}.pdf`}
            vide=""
          />
        }
      >
        <Fiche
          champs={[
            ['Client', f.client],
            ['N°', f.numero],
            ['Date', frDate(f.date)],
            ['Échéance', frDate(f.echeance)],
            ['Total HT', eur(t.ht)],
            ['TVA', eur(t.tva)],
            ['Total TTC', eur(t.ttc)],
          ]}
        />
        <BlocEncaissement facture={f} />
        {!simple && (
          <>
            <BlocArticles document={{ genre: 'vente', facture: f }} />
            <EditeurVentilation
              key={JSON.stringify([depart, t.ht])}
              genre="vente"
              document={{ collection: 'factures', id: f.id }}
              depart={depart}
              total={t.ht}
              essayer={(L) => ventilerVente(f, L)}
              proposer={() => proposerCompteVente(d, f)}
              compteTva={t.tva ? '44571 · TVA collectée' : ''}
            />
          </>
        )}
      </PageDetail>
      {modifiee && (
        <FormulaireVente
          document={f}
          genre="facture"
          fermer={() => setModifiee(false)}
          apresSuppression={() => router.push(retour)}
        />
      )}
    </>
  );
}
