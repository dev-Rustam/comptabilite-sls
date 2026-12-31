'use client';

import {
  type Achat,
  achatSansPaiement,
  buyT,
  dansOnglet,
  eur,
  factureAchat,
  frDate,
  listeAchats,
  proposerCompteAchat,
  reglementAchat,
  suiviAchat,
  TYPES,
  ventilationAchat,
  ventilerAchat,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { BlocArticles } from '@/components/articles/bloc-articles';
import { BlocAnnulee, BlocAvoir } from '@/components/avoirs';
import { ongletChoisi } from '@/components/boite/boite-documents';
import { DocumentIntrouvable, Fiche, PageDetail, voisins } from '@/components/boite/page-detail';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Visionneuse } from '@/components/boite/visionneuse';
import { BlocNoteFrais } from '@/components/note-frais';
import { adresseFichier } from '@/lib/client/api';
import { BlocReglement, FenetrePaiementsAchat } from '@/components/reglement';
import { TvaAchat } from '@/components/tva-recuperee';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { FormulaireAchat } from './formulaire-achat';

/** La ventilation d'un achat (aussi montrée sur la page de son justificatif). */
export function VentilationAchat({ achat }: { achat: Achat }) {
  const { d } = useDossier();
  const t = buyT(achat);
  const depart = ventilationAchat(achat);
  return (
    <>
      <EditeurVentilation
        key={JSON.stringify([achat.id, depart, t.ht])}
        genre="achat"
        document={{ collection: 'achats', id: achat.id }}
        depart={depart}
        total={t.ht}
        essayer={(L) => ventilerAchat(d, achat, L)}
        proposer={() => proposerCompteAchat(d, achat)}
        compteTva={
          t.auto
            ? '44566 et 4452 · TVA due et déduite (import)'
            : t.tva
              ? '44566 · TVA déductible'
              : ''
        }
      />
      <TvaAchat achat={achat} />
    </>
  );
}

/** Ce qui règle un achat : ses paiements, un remboursement, un avoir ou une note de frais. */
function ReglementDeLAchat({ achat: a }: { achat: Achat }) {
  const { d } = useDossier();
  const piece = d.pieces.find((p) => p.achatId === a.id);
  if (a.avoir && piece) return <BlocAvoir piece={piece} />;
  if (a.avance) return <BlocNoteFrais achat={a} />;
  if (piece && !a.avoir && achatSansPaiement(d, a)) return <BlocAnnulee piece={piece} />;
  return (
    <BlocReglement
      R={reglementAchat(d, a)}
      avoir={a.avoir}
      fenetre={(fermer) => <FenetrePaiementsAchat achat={a} fermer={fermer} />}
    />
  );
}

/** La page d'un achat. */
export function DetailAchat({ id }: { id: string }) {
  const { societeId, d, y, q } = useDossier();
  const [modifie, setModifie] = useState(false);
  const retour = adressePage(societeId, 'achats');
  const a = d.achats.find((x) => x.id === id);
  const position = useMemo(() => {
    const onglet = ongletChoisi('achats');
    const ids = listeAchats(d, y, q)
      .filter((l) => l.a.id === id || dansOnglet(suiviAchat(l.a).etat, onglet))
      .map((l) => l.a.id);
    return voisins(ids, id, (x) => adressePage(societeId, 'achats', 'achat', x));
  }, [d, y, q, id, societeId]);

  if (!a) return <DocumentIntrouvable retour={retour} />;
  const t = buyT(a);
  const facture = factureAchat(a);

  return (
    <>
      <PageDetail
        titre={a.fournisseur || 'Achat sans fournisseur'}
        retour={retour}
        collection="achats"
        id={a.id}
        suivi={suiviAchat(a)}
        remarque={a.remarque}
        position={position}
        actions={[{ nom: "Modifier l'achat", faire: () => setModifie(true) }]}
        apercu={
          <Visionneuse
            key={a.justif?.id ?? ''}
            adresse={a.justif ? adresseFichier(a.justif.id) : ''}
            nom={a.justif?.name ?? 'justificatif'}
            vide="Pas encore de justificatif. Ajoute-le avec Actions › Modifier l'achat."
          />
        }
      >
        <Fiche
          champs={[
            ['Type', Object.entries(TYPES).find(([k]) => k === a.type)?.[1]],
            ['Date', frDate(a.date)],
            ['Description', a.libelle],
            ['Total HT', eur(facture.ht)],
            ...(t.droits ? [['Droits de douane', eur(t.droits)] as const] : []),
            t.auto ? ['TVA autoliquidée', eur(t.auto)] : ['TVA', eur(facture.tva)],
            ...(facture.tva === t.tva ? [] : [['Dont TVA déduite', eur(t.tva)] as const]),
            [a.avoir ? 'Total de l’avoir' : 'Total payé', eur(t.paye)],
          ]}
        />
        <ReglementDeLAchat achat={a} />
        {!a.avoir && <BlocArticles document={{ genre: 'achat', achat: a }} />}
        <VentilationAchat achat={a} />
      </PageDetail>
      {modifie && <FormulaireAchat achat={a} fermer={() => setModifie(false)} />}
    </>
  );
}
