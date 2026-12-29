'use client';

import { type GenreVente, eur, voitCashflow } from '@compta/engine';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { BLOC_CASHFLOW, BlocCashflow } from '@/components/accueil/cashflow';
import { Discretion, Oeil, useBloc } from '@/components/accueil/discretion';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from '@/components/ecrans/justificatifs/depot';
import { FormulaireVente } from '@/components/ecrans/ventes/formulaire-vente';
import { BoutonFichiers } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';
import { nombre } from '@/lib/administration';
import { type Onglet, adressePage } from '@/lib/types';
import { ListeBulletins } from './bulletins';
import { useEspace } from './donnees';

/** Les derniers bulletins montrés sur l'accueil ; les autres sont dans leur onglet. */
const DERNIERS = 3;

/** Un chiffre clé qui mène à son onglet. */
function Chiffre({
  libelle,
  valeur,
  note,
  onglet,
  oeil,
}: {
  libelle: string;
  valeur: string | number;
  note: string;
  onglet: Onglet;
  /** L'œil qui cache le montant, posé à côté du lien. */
  oeil?: ReactNode;
}) {
  const { societeId } = useDossier();
  return (
    <div className="border-border relative border-r last:border-r-0 max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:last:border-b-0">
      <Link
        href={adressePage(societeId, onglet)}
        className="hover:bg-muted focus-visible:outline-ring block h-full px-5 py-[18px] no-underline outline-none focus-visible:outline-[3px] focus-visible:outline-offset-[-3px]"
      >
        <span className="text-muted-foreground block pr-9 text-sm">{libelle}</span>
        <span className="num block text-[28px] font-bold whitespace-nowrap">{valeur}</span>
        <span className="text-muted-foreground block text-sm">{note}</span>
      </Link>
      {oeil && <div className="absolute top-4 right-4">{oeil}</div>}
    </div>
  );
}

const BLOCS = [BLOC_CASHFLOW, 'tva', 'encaisser', 'bulletins'] as const;

export function AccueilClient() {
  const { droits } = useDossier();
  return (
    <section aria-label="Accueil">
      <Discretion blocs={BLOCS}>
        {voitCashflow(droits) && <BlocCashflow />}
        <Essentiel />
      </Discretion>
    </section>
  );
}

/** L'accueil d'un client : sa TVA, ses trois gestes de tous les jours, ce qu'on lui doit, ses tickets et ses bulletins. */
function Essentiel() {
  const { societeId, peut } = useDossier();
  const vueTva = useBloc('tva');
  const vueEncaisser = useBloc('encaisser');
  const vueBulletins = useBloc('bulletins');
  const { espace: E, erreur } = useEspace();
  const { enCours, deposer } = useDepot();
  const [ouvert, setOuvert] = useState<GenreVente | null>(null);
  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  if (!E) return null;
  const { tva, encaisser, tickets, bulletins } = E;
  const factures = peut('ventes');
  const deposes = peut('justificatifs');

  return (
    <>
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        {tva && (
          <div className="bg-accent text-accent-foreground p-7">
            <div className="flex items-start gap-2">
              <div className="grow font-semibold" data-testid="tva-titre">
                {tva.titre}
              </div>
              <Oeil bloc="tva" nom="ta TVA" />
            </div>
            <div
              className="num text-[clamp(44px,6vw,76px)] font-bold whitespace-nowrap"
              data-testid="tva-montant"
            >
              {vueTva.montre(eur(tva.montant))}
            </div>
            <p className="mt-1.5 mb-0 text-[15px]">{tva.echeance}</p>
          </div>
        )}
        <div className="px-7 py-6">
          <h3>Que veux-tu faire ?</h3>
          <div className="flex max-w-[340px] flex-col items-stretch gap-2.5 max-[760px]:max-w-none">
            {factures && (
              <>
                <Button onClick={() => setOuvert('facture')}>Faire une facture</Button>
                <Button variant="outline" onClick={() => setOuvert('devis')}>
                  Faire un devis
                </Button>
              </>
            )}
            {deposes && (
              <BoutonFichiers
                accept={ACCEPTE_JUSTIFICATIFS}
                plusieurs
                choisir={(F) => void deposer(F)}
                disabled={enCours > 0}
                nom="ajouter-ticket"
              >
                {enCours ? 'Envoi en cours…' : 'Ajouter un ticket'}
              </BoutonFichiers>
            )}
            {!factures && !deposes && (
              <p className="m-0">Regarde tes chiffres : ton comptable s’occupe du reste.</p>
            )}
          </div>
        </div>
      </div>
      {(encaisser || tickets) && (
        <div
          className="border-border grid grid-cols-[repeat(auto-fit,minmax(14em,1fr))] border border-t-0"
          data-testid="chiffres-client"
        >
          {encaisser && (
            <Chiffre
              libelle="Factures à encaisser"
              valeur={vueEncaisser.montre(eur(encaisser.montant))}
              note={
                encaisser.nombre
                  ? nombre(encaisser.nombre, 'facture') +
                    (encaisser.retard ? `, dont ${encaisser.retard} en retard` : '')
                  : 'Tout est payé'
              }
              onglet="ventes"
              oeil={<Oeil bloc="encaisser" nom="les factures à encaisser" />}
            />
          )}
          {tickets && (
            <Chiffre
              libelle="Tickets manquants"
              valeur={tickets.manquants.length}
              note={
                tickets.manquants.length ? 'Paiements sans facture ni ticket' : 'Rien ne manque'
              }
              onglet="justificatifs"
            />
          )}
        </div>
      )}
      {!!bulletins?.length && (
        <div className="mt-7">
          <div className="flex items-start gap-2">
            <h3 className="grow">Derniers bulletins de paie</h3>
            <Oeil bloc="bulletins" nom="les derniers bulletins" />
          </div>
          <ListeBulletins bulletins={bulletins.slice(0, DERNIERS)} montre={vueBulletins.montre} />
          {bulletins.length > DERNIERS && (
            <p className="mt-3 mb-0">
              <Link href={adressePage(societeId, 'bulletins')}>
                Voir les {bulletins.length} bulletins
              </Link>
            </p>
          )}
        </div>
      )}
      {ouvert && <FormulaireVente document={null} genre={ouvert} fermer={() => setOuvert(null)} />}
    </>
  );
}
