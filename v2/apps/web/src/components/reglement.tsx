'use client';

import {
  type Achat,
  type Piece,
  type Reglement,
  etiquetteReglement,
  eur,
  frDate,
  groupePropose,
  paiementsPossiblesAchat,
  paiementsPossiblesPiece,
  paye,
  proposerPaiementsAchat,
  proposerPaiementsPiece,
  recu,
  reglementAchat,
  reglementPiece,
  relierPaiementsAchat,
  relierPaiementsPiece,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChoixPaiements } from '@/components/choix-paiements';
import { Etiquette } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';

/** Choisir le ou les paiements d'un achat ; s'il vient d'une facture déposée, elle suit. */
export function FenetrePaiementsAchat({ achat, fermer }: { achat: Achat; fermer: () => void }) {
  const { d } = useDossier();
  const piece = d.pieces.find((p) => p.achatId === achat.id);
  return piece ? (
    <FenetrePaiementsPiece piece={piece} fermer={fermer} />
  ) : (
    <PaiementsAchatSeul achat={achat} fermer={fermer} />
  );
}

function PaiementsAchatSeul({ achat, fermer }: { achat: Achat; fermer: () => void }) {
  const { d, valider } = useDossier();
  const { du, lignes } = useMemo(() => reglementAchat(d, achat), [d, achat]);
  const propositions = useMemo(() => proposerPaiementsAchat(d, achat), [d, achat]);
  const possibles = useMemo(() => paiementsPossiblesAchat(d, achat), [d, achat]);
  const depart = useMemo(() => lignes.map((b) => b.id), [lignes]);
  const groupe = useMemo(() => groupePropose(propositions, du), [propositions, du]);
  return (
    <ChoixPaiements
      titre={`${achat.avoir ? "Remboursement de l'avoir" : "Paiement de l'achat"} · ${achat.fournisseur ?? ''}`}
      du={du}
      quoi={achat.avoir ? "Total de l'avoir" : "Total de l'achat"}
      montant={achat.avoir ? recu : paye}
      propositions={propositions}
      possibles={possibles}
      depart={depart}
      groupe={groupe}
      valider={(ids) => valider(relierPaiementsAchat(d, achat, ids))}
      fermer={fermer}
    />
  );
}

/** Choisir le ou les paiements d'une facture reçue. */
export function FenetrePaiementsPiece({ piece, fermer }: { piece: Piece; fermer: () => void }) {
  const { d, valider } = useDossier();
  const { du, lignes } = useMemo(() => reglementPiece(d, piece), [d, piece]);
  const propositions = useMemo(() => proposerPaiementsPiece(d, piece), [d, piece]);
  const possibles = useMemo(() => paiementsPossiblesPiece(d, piece), [d, piece]);
  const depart = useMemo(() => lignes.map((b) => b.id), [lignes]);
  const groupe = useMemo(() => groupePropose(propositions, du), [propositions, du]);
  return (
    <ChoixPaiements
      titre={`Paiement de la facture · ${piece.fournisseur || piece.name || ''}`}
      du={du}
      quoi="Total de la facture"
      propositions={propositions}
      possibles={possibles}
      depart={depart}
      groupe={groupe}
      valider={(ids) => valider(relierPaiementsPiece(d, piece, ids))}
      fermer={fermer}
    >
      <p className="aide mt-0">
        Coche tous les paiements de cette facture. Si elle a été payée en plusieurs fois, elle
        s&apos;ajoute à tes achats : la charge et la TVA ne comptent qu&apos;une fois.
      </p>
    </ChoixPaiements>
  );
}

/** Les paiements d'une facture ou d'un achat, l'écart, et le bouton pour en ajouter ou en changer. */
export function BlocReglement({
  R,
  avoir = false,
  fenetre,
}: {
  R: Reglement;
  /** Un avoir : c'est de l'argent reçu. */
  avoir?: boolean;
  /** La fenêtre qui choisit les paiements. */
  fenetre: (fermer: () => void) => ReactNode;
}) {
  const { moi, peut } = useDossier();
  const relie = !moi.lecture && peut('banque');
  const [ouverte, setOuverte] = useState(false);
  const etat = etiquetteReglement(R);
  if (!relie && !etat) return null;
  return (
    <div className="mb-4 text-sm" data-testid="paiement-relie">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Etiquette e={etat ?? { niveau: 'neutre', texte: 'À rapprocher' }} />
        {relie && (
          <Button size="sm" variant="outline" onClick={() => setOuverte(true)}>
            {!etat ? 'Chercher le paiement' : R.ecart > 0 ? 'Compléter' : 'Changer'}
          </Button>
        )}
      </div>
      {R.lignes.length > 0 && (
        <ul className="m-0 mt-2 list-none p-0">
          {R.lignes.map((b) => (
            <li key={b.id}>
              {frDate(b.date)} · {b.libelle} ·{' '}
              <b className="num">{eur(avoir ? recu(b) : paye(b))}</b>
            </li>
          ))}
        </ul>
      )}
      {ouverte && fenetre(() => setOuverte(false))}
    </div>
  );
}
