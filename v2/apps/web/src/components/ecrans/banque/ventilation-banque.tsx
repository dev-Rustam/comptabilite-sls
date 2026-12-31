'use client';

import {
  type LigneBanque,
  eur,
  factureBanque,
  frDate,
  lignesBanqueAVentiler,
  messagesVentilationBanque,
  num,
  proposerCompteBanque,
  r2,
  tvaPossible,
  ventilerBanque,
} from '@compta/engine';
import Link from 'next/link';
import { EditeurVentilation } from '@/components/boite/ventilation';
import { Fenetre } from '@/components/ui/dialog';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { TvaRecuperee } from './tva-recuperee';

/** Répartir une opération bancaire sur un ou plusieurs comptes, avec la TVA de chaque part. */
export function VentilationBanque({ b }: { b: LigneBanque }) {
  const { d } = useDossier();
  const depart = lignesBanqueAVentiler(d, b);
  const depense = num(b.montant) < 0;
  return (
    <>
      <EditeurVentilation
        key={JSON.stringify([b.id, depart, b.montant])}
        genre="banque"
        document={{ collection: 'banque', id: b.id }}
        depart={depart}
        total={r2(Math.abs(num(b.montant)))}
        essayer={(L) => ventilerBanque(d, b, L)}
        proposer={() => proposerCompteBanque(d, b)}
        avis={b.lien ? '' : proposerCompteBanque(d, b).raison}
        compteTva={
          depense ? '44566 · TVA déductible (44562 pour un compte 2)' : '44571 · TVA collectée'
        }
        tvaAcceptee={(compte) => tvaPossible(b, compte)}
      />
      {depense && !factureBanque(d, b) && (
        <p className="aide alerte mt-2">{messagesVentilationBanque.sansFacture}</p>
      )}
      <TvaRecuperee b={b} />
    </>
  );
}

/** La ventilation d'une opération ; si elle paie une facture, elle se fait sur la page de celle-ci. */
export function VentilationOperation({ b }: { b: LigneBanque }) {
  const { societeId } = useDossier();
  const { lien } = b;
  if (lien?.type !== 'inv' && lien?.type !== 'buy') return <VentilationBanque b={b} />;
  return (
    <p className="mt-4">
      Cette opération paie {lien.type === 'inv' ? 'une facture de vente' : 'un achat'} : la
      ventilation se fait sur sa page.{' '}
      <Link
        href={
          lien.type === 'inv'
            ? adressePage(societeId, 'ventes', 'facture', lien.id)
            : adressePage(societeId, 'achats', 'achat', lien.id)
        }
      >
        L&apos;ouvrir
      </Link>
    </p>
  );
}

/** « Ventiler » depuis la liste des transactions. */
export function FenetreVentilation({ b, fermer }: { b: LigneBanque; fermer: () => void }) {
  return (
    <Fenetre titre="Ventiler l'opération" ouverte fermer={fermer}>
      <p className="m-0 text-sm">
        <b>{b.libelle}</b>
        <span className="text-muted-foreground">
          {' '}
          · {frDate(b.date)} · {eur(num(b.montant))}
        </span>
      </p>
      <VentilationOperation b={b} />
    </Fenetre>
  );
}
