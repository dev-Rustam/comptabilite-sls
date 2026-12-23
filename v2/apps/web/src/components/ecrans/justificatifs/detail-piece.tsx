'use client';

import {
  type Achat,
  type CibleVentilation,
  type LignePiece,
  type Piece,
  buyT,
  cibleVentilation,
  creerAchatVentile,
  dansOnglet,
  eur,
  frDate,
  num,
  proposerCompteAchat,
  retirerPiece,
  suiviPiece,
  textesPieces,
} from '@compta/engine';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ongletChoisi } from '@/components/boite/boite-documents';
import { DocumentIntrouvable, PageDetail, voisins } from '@/components/boite/page-detail';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Visionneuse } from '@/components/boite/visionneuse';
import { VentilationAchat } from '@/components/ecrans/achats/detail-achat';
import { VentilationBanque } from '@/components/ecrans/banque/ventilation-banque';
import { BoutonSupprimer } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { FormulairePiece } from './fenetre-piece';

/** La ventilation d'un justificatif qui n'a pas encore d'achat : l'enregistrer crée l'achat. */
function VentilationNouvelAchat({ piece, achat }: { piece: Piece; achat: Achat }) {
  const { d, aujourdhui } = useDossier();
  const t = buyT(achat);
  const { compte, raison } = proposerCompteAchat(d, achat);
  const depart = [{ compte, libelle: '', ht: t.ht, tva: 0 }];
  return (
    <>
      <p className="aide mt-5 mb-0">
        Ce document n&apos;est pas encore dans tes achats : enregistrer la ventilation crée
        l&apos;achat.
      </p>
      <EditeurVentilation
        key={JSON.stringify([depart, t.ht])}
        genre="achat"
        document={{ collection: 'achats', id: achat.id }}
        depart={depart}
        total={t.ht}
        essayer={(L) => creerAchatVentile(piece, aujourdhui, L)}
        proposer={() => proposerCompteAchat(d, achat)}
        avis={raison}
        compteTva={t.tva ? '44566 · TVA déductible' : ''}
      />
    </>
  );
}

function VentilationPiece({ piece, cible }: { piece: Piece; cible: CibleVentilation | null }) {
  const { societeId } = useDossier();
  if (!cible) {
    return (
      <p className="aide mt-5" data-testid="sans-ventilation">
        {piece.sens === 'vente' || piece.sens === 'autre'
          ? 'Ce document ne se ventile pas ici : seules les dépenses le sont.'
          : 'Complète le montant ci-dessus et enregistre : la ventilation apparaîtra.'}
      </p>
    );
  }
  if (cible.genre === 'vente') {
    return (
      <p className="aide mt-5">
        Son paiement est relié à une facture de vente.{' '}
        <Link href={adressePage(societeId, 'ventes', 'facture', cible.facture.id)}>
          Voir sa ventilation
        </Link>
      </p>
    );
  }
  if (cible.genre === 'banque') return <VentilationBanque b={cible.banque} />;
  if (cible.nouveau) return <VentilationNouvelAchat piece={piece} achat={cible.achat} />;
  return <VentilationAchat achat={cible.achat} />;
}

/** La page d'un justificatif : le document, ce qui a été lu, et sa ventilation. */
export function DetailPiece({
  id,
  ia,
  pieces,
}: {
  id: string;
  ia: boolean;
  /** Les documents de la liste, dans son ordre. */
  pieces: readonly LignePiece[];
}) {
  const { societeId, d, aujourdhui, valider } = useDossier();
  const router = useRouter();
  const retour = adressePage(societeId, 'justificatifs');
  const p = d.pieces.find((x) => x.id === id);
  if (!p) return <DocumentIntrouvable retour={retour} />;
  const paiement = d.banque.find((b) => b.id === p.bankId);
  const onglet = ongletChoisi('pieces');
  const ids = pieces
    .filter((l) => l.p.id === id || dansOnglet(suiviPiece(l.p).etat, onglet))
    .map((l) => l.p.id);

  return (
    <PageDetail
      titre={p.fournisseur || p.name || 'Document'}
      retour={retour}
      collection="pieces"
      id={p.id}
      suivi={suiviPiece(p)}
      remarque={p.remarque}
      position={voisins(ids, id, (x) => adressePage(societeId, 'justificatifs', 'piece', x))}
      apercu={
        <Visionneuse
          key={p.fileId ?? ''}
          adresse={p.fileId ? adresseFichier(p.fileId) : ''}
          nom={p.name ?? 'document'}
          vide="Aucun fichier."
        />
      }
    >
      {paiement && (
        <p className="mt-0 mb-4 text-sm" data-testid="paiement-relie">
          <Badge variant="ok">Payé</Badge> {frDate(paiement.date)} · {paiement.libelle} ·{' '}
          {eur(num(paiement.montant))}
        </p>
      )}
      <FormulairePiece
        key={JSON.stringify([
          p.fournisseur,
          p.numero,
          p.date,
          p.ht,
          p.tva,
          p.ttc,
          p.sens,
          p.bankId,
        ])}
        piece={p}
        ia={ia}
        fini={() => undefined}
      />
      <VentilationPiece piece={p} cible={cibleVentilation(d, p, aujourdhui)} />
      <div className="mt-5">
        <BoutonSupprimer
          petit
          texte="Retirer ce document"
          confirmer={textesPieces.confirmer}
          supprimer={async () => {
            if (await valider(retirerPiece(d, p))) router.push(retour);
          }}
        />
      </div>
    </PageDetail>
  );
}
