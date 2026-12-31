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
  ecartDepot,
  estAvoir,
  etatHorsBanque,
  fraisAValider,
  payable,
  phraseDepot,
  proposerCompteAchat,
  reglementPiece,
  retirerPiece,
  suiviPiece,
  textesPieces,
} from '@compta/engine';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BlocAnnulee, BlocAvoir } from '@/components/avoirs';
import { ongletChoisi } from '@/components/boite/boite-documents';
import { DocumentIntrouvable, PageDetail, voisins } from '@/components/boite/page-detail';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Visionneuse } from '@/components/boite/visionneuse';
import { VentilationAchat } from '@/components/ecrans/achats/detail-achat';
import { VentilationBanque } from '@/components/ecrans/banque/ventilation-banque';
import { BlocFraisAValider, BlocNoteFrais, FenetreNoteFrais } from '@/components/note-frais';
import { BoutonSupprimer } from '@/components/outils';
import { adresseFichier } from '@/lib/client/api';
import { BlocReglement, FenetrePaiementsPiece } from '@/components/reglement';
import { TvaAchat } from '@/components/tva-recuperee';
import { Button } from '@/components/ui/button';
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
        essayer={(L) => creerAchatVentile(d, piece, aujourdhui, L)}
        proposer={() => proposerCompteAchat(d, achat)}
        avis={raison}
        compteTva={t.tva ? '44566 · TVA déductible' : ''}
      />
      <TvaAchat achat={achat} nouveau />
    </>
  );
}

/** Ce qui règle ce document : un paiement, un remboursement, une note de frais, ou rien à payer. */
function ReglementPiece({ piece: p }: { piece: Piece }) {
  const { d, moi } = useDossier();
  const [note, setNote] = useState(false);
  const achat = d.achats.find((a) => a.id === p.achatId);
  if (p.status === 'lue' && estAvoir(p) && (!p.bankId || achat?.avoir))
    return <BlocAvoir piece={p} />;
  if (achat?.avance) return <BlocNoteFrais achat={achat} />;
  if (fraisAValider(d, p)) return <BlocFraisAValider piece={p} />;
  const R = reglementPiece(d, p);
  if (!R.lignes.length && etatHorsBanque(d, p)) return <BlocAnnulee piece={p} />;
  if (!R.lignes.length && !payable(p)) return null;
  return (
    <>
      <BlocReglement
        R={R}
        fenetre={(fermer) => <FenetrePaiementsPiece piece={p} fermer={fermer} />}
      />
      {!R.lignes.length && !moi.lecture && (
        <p className="mt-0 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          Payée par un salarié, le gérant ou un associé ?
          <Button size="sm" variant="outline" onClick={() => setNote(true)}>
            Créer une note de frais
          </Button>
        </p>
      )}
      {note && <FenetreNoteFrais piece={p} fermer={() => setNote(false)} />}
    </>
  );
}

function VentilationPiece({ piece, cible }: { piece: Piece; cible: CibleVentilation | null }) {
  const { societeId, d } = useDossier();
  if (fraisAValider(d, piece)) {
    return (
      <p className="aide mt-5" data-testid="sans-ventilation">
        La dépense sera comptée quand tu valideras la note de frais.
      </p>
    );
  }
  if (!cible) {
    return (
      <p className="aide mt-5" data-testid="sans-ventilation">
        {piece.sens === 'vente' || piece.sens === 'autre'
          ? 'Ce document ne se ventile pas ici : seules les dépenses le sont.'
          : estAvoir(piece)
            ? 'Un avoir reprend le compte de la facture qu’il annule, ou de ce fournisseur, une fois relié.'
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
      {p.depot && (
        <p className="aide mt-0" data-testid="depot-par-lien">
          {[phraseDepot(p), ecartDepot(p)].filter(Boolean).join(' · ')}
        </p>
      )}
      <ReglementPiece piece={p} />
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
