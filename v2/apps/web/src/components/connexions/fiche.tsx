'use client';

import type { FicheReliee, GenreFiche } from '@compta/engine';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useDossier } from '@/lib/client/dossier';
import { useMemoire } from '@/lib/client/memoire';
import { type Onglet, adressePage } from '@/lib/types';

/** La page qui montre un élément : son onglet, puis la suite de l'adresse. */
const PAGES: Readonly<Record<GenreFiche, readonly [Onglet, string?]>> = {
  piece: ['justificatifs', 'piece'],
  achat: ['achats', 'achat'],
  vente: ['ventes', 'facture'],
  banque: ['banque', 'operation'],
  produit: ['stock', 'produit'],
  client: ['ventes', 'compte'],
  salaire: ['social'],
  frais: ['social'],
};

/** Le nom d'un élément relié, qui ouvre sa page (du texte s'il n'a pas de page). */
export function LienFiche({ fiche, children }: { fiche: FicheReliee; children?: ReactNode }) {
  const { societeId } = useDossier();
  // dans Social, le sous-onglet ouvert est gardé par le navigateur
  const [, choisir] = useMemoire('sub', ['paie', 'frais'], 'paie');
  const [onglet, page] = PAGES[fiche.genre];
  const texte = children ?? fiche.titre;
  if (!fiche.id) return <>{texte}</>;
  return (
    <Link
      href={page ? adressePage(societeId, onglet, page, fiche.id) : adressePage(societeId, onglet)}
      onClick={
        onglet === 'social'
          ? () => choisir(fiche.genre === 'salaire' ? 'paie' : 'frais')
          : undefined
      }
    >
      {texte}
    </Link>
  );
}
