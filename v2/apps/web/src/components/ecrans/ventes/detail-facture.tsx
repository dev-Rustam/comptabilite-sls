'use client';

import {
  dansOnglet,
  eur,
  frDate,
  listeFactures,
  marquerPayee,
  proposerCompteVente,
  suiviFacture,
  ventilationVente,
  ventilerVente,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { ongletChoisi } from '@/components/boite/boite-documents';
import { DocumentIntrouvable, Fiche, PageDetail, voisins } from '@/components/boite/page-detail';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Visionneuse } from '@/components/boite/visionneuse';
import { Etiquette } from '@/components/outils';
import { adresseFichier, adresseSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { FormulaireVente } from './formulaire-vente';

/** La page d'une facture de vente. */
export function DetailFacture({ id }: { id: string }) {
  const { societeId, d, y, q, aujourdhui, enregistrer } = useDossier();
  const [modifiee, setModifiee] = useState(false);
  const retour = adressePage(societeId, 'ventes');
  const f = d.factures.find((x) => x.id === id);
  const position = useMemo(() => {
    const onglet = ongletChoisi('factures');
    const ids = listeFactures(d, y, q, aujourdhui)
      .filter((l) => l.f.id === id || dansOnglet(suiviFacture(l.f).etat, onglet))
      .map((l) => l.f.id);
    return voisins(ids, id, (x) => adressePage(societeId, 'ventes', 'facture', x));
  }, [d, y, q, aujourdhui, id, societeId]);

  if (!f) return <DocumentIntrouvable retour={retour} />;
  // la ligne de la liste, quelle que soit la période choisie
  const ligne = listeFactures(
    { ...d, factures: [f] },
    Number(f.date?.slice(0, 4)),
    0,
    aujourdhui,
  )[0];
  const t = ligne?.t;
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
        actions={[
          { nom: 'Modifier la facture', faire: () => setModifiee(true) },
          ...(f.payee
            ? []
            : [
                {
                  nom: "Marquer payée aujourd'hui",
                  faire: () => void enregistrer([marquerPayee(f.id, aujourdhui)]),
                },
              ]),
        ]}
        apercu={
          <Visionneuse
            // une facture faite ici est redessinée quand elle change
            key={f.fichier?.id ?? JSON.stringify([f.lignes, f.date, f.client, f.payee])}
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
            ['Total HT', eur(t?.ht ?? 0)],
            ['TVA', eur(t?.tva ?? 0)],
            ['Total TTC', eur(t?.ttc ?? 0)],
            ['Paiement', ligne && <Etiquette key="p" e={ligne.etat} />],
          ]}
        />
        <EditeurVentilation
          key={JSON.stringify([depart, t?.ht])}
          genre="vente"
          document={{ collection: 'factures', id: f.id }}
          depart={depart}
          total={t?.ht ?? 0}
          essayer={(L) => ventilerVente(f, L)}
          proposer={() => proposerCompteVente(d, f)}
          compteTva={t?.tva ? '44571 · TVA collectée' : ''}
        />
      </PageDetail>
      {modifiee && (
        <FormulaireVente document={f} genre="facture" fermer={() => setModifiee(false)} />
      )}
    </>
  );
}
