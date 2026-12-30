'use client';

import { permet } from '@compta/engine';
import Link from 'next/link';
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { PageBoite } from '@/components/boite/page-boite';
import { ImporterReleve } from '@/components/ecrans/banque/transactions';
import { MonEquipeClient } from '@/components/espace/sous-comptes';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AvecBanqueBis, useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { DossierFiscal } from './bilan-liasse';
import { Connexions } from './connexions';
import { FicheBancaire, FicheConvention, FicheFacturation, InfosSociete } from './fiche';
import { Matricules } from './matricules';
import { MonComptable } from './mon-comptable';
import { SecuriteCompte } from './securite';

const PAGES = [
  ['', 'Infos'],
  ['bilan-liasse', 'Bilan et liasse'],
  ['comptes-bancaires', 'Comptes bancaires'],
  ['connexions', 'Connexions'],
  ['paie', 'Paie'],
  ['facturation', 'Facturation'],
  ['utilisateurs', 'Utilisateurs et sécurité'],
] as const;

/**
 * Onglet Société, page par page : la fiche, le bilan et la liasse, la banque, Qonto, la paie, la
 * facturation, et les comptes qui ouvrent le logiciel. En « Situation seule », les pages qui servent
 * aux factures et à la paie n'y sont pas, et le bilan se remplit avec Banque bis.
 */
export function EcranSociete({ chemin }: { chemin: readonly string[] }) {
  const { d, moi, droits, peut, pret, societeId } = useDossier();
  const [partie = '', suite = ''] = chemin;
  // le comptable prépare la paie, et le bilan se lit seulement avec le résultat
  const seule = moi.situation === 'seule';
  const pages = PAGES.filter(
    ([p]) =>
      !(seule && (p === 'paie' || p === 'facturation')) &&
      !(p === 'paie' && droits && !permet(droits, 'bulletins', 'faire')) &&
      !(p === 'bilan-liasse' && !peut('resultat', 'voir')),
  );
  const page = pages.some(([p]) => p === partie) ? partie : '';
  // la fiche repart de ce qui est enregistré dès que cela change (chargement, enregistrement)
  const cle = useMemo(() => (pret ? 'p' : 'c') + JSON.stringify(d.cfg), [pret, d.cfg]);
  const lien = (texte: string, onglet: 'banque' | 'social', ...suite: string[]): ReactNode => (
    <Link href={adressePage(societeId, onglet, ...suite)}>{texte}</Link>
  );
  return (
    <PageBoite
      nom="Société"
      page={page}
      menu={pages.map(([p, nom]) => ({
        page: p,
        nom,
        adresse: adressePage(societeId, 'societe', ...(p ? [p] : [])),
      }))}
    >
      {page === '' && (
        <>
          <BarreTitre
            titre="Ta société"
            sousTitre="Ces informations apparaissent sur tes factures"
          />
          <InfosSociete key={cle} />
        </>
      )}
      {page === 'bilan-liasse' && (
        <>
          <BarreTitre
            titre="Bilan et liasse"
            sousTitre="Dépose deux documents, réponds à quelques questions : le logiciel calcule le reste et te dit ce qui manque"
          />
          {seule ? (
            <AvecBanqueBis>
              <DossierFiscal liasse={suite === 'tableaux'} />
            </AvecBanqueBis>
          ) : (
            <DossierFiscal liasse={suite === 'tableaux'} />
          )}
        </>
      )}
      {page === 'comptes-bancaires' && (
        <>
          <BarreTitre titre="Comptes bancaires" sousTitre="Ton IBAN, ton solde et tes relevés" />
          <FicheBancaire key={cle} />
          <Card className="max-w-[760px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="m-0">Relevés bancaires</h3>
              {seule ? (
                <Button asChild variant="outline">
                  <Link href={adressePage(societeId, 'situation')}>Importer dans Banque bis</Link>
                </Button>
              ) : (
                !moi.lecture && peut('banque') && <ImporterReleve />
              )}
            </div>
            <p className="aide mt-2 mb-0">
              Dépose un relevé en CSV ou en PDF. Les lignes déjà importées ne sont pas ajoutées deux
              fois.{' '}
              {!seule && (
                <>
                  Tu les retrouves mois par mois dans{' '}
                  {lien('Banque › Relevés bancaires', 'banque', 'releves')}.
                </>
              )}
            </p>
          </Card>
        </>
      )}
      {page === 'connexions' && (
        <>
          <BarreTitre titre="Connexions" sousTitre="Ta banque reliée au logiciel" />
          <Connexions />
        </>
      )}
      {page === 'paie' && (
        <>
          <BarreTitre titre="Paie" sousTitre="Convention collective et matricules" />
          <FicheConvention key={cle} />
          <Matricules key={'m' + (d.cfg.matricule ?? '')} />
          <p className="aide mt-6">
            Les taux de cotisations se règlent dans {lien('Social', 'social')}, bouton « Paramètres
            de paie ».
          </p>
        </>
      )}
      {page === 'facturation' && (
        <>
          <BarreTitre titre="Facturation" sousTitre="Numérotation et délai de paiement" />
          <FicheFacturation key={cle} />
        </>
      )}
      {page === 'utilisateurs' && (
        <>
          <BarreTitre titre="Utilisateurs et sécurité" />
          <MonComptable />
          <MonEquipeClient />
          <SecuriteCompte moi={moi} />
          {moi.role === 'superadmin' && (
            <Card className="max-w-[980px]" data-testid="comptes">
              <h3 className="mb-2">Comptes et sociétés</h3>
              <p className="aide">
                Tous les comptes et toutes les sociétés se gèrent au même endroit : qui gère quoi,
                qui a accès, et la recherche par nom, e-mail ou SIREN.
              </p>
              <Button asChild>
                <Link href="/admin">Ouvrir le tableau de bord super admin</Link>
              </Button>
            </Card>
          )}
        </>
      )}
    </PageBoite>
  );
}
