'use client';

import {
  type DocumentDepose,
  TEXTES_DEPOT,
  type TicketManquant,
  eur,
  frDate,
  supprimer,
} from '@compta/engine';
import { useState } from 'react';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from '@/components/ecrans/justificatifs/depot';
import { FenetreLienDepot } from '@/components/ecrans/justificatifs/lien-depot';
import { ZoneDepot } from '@/components/ecrans/justificatifs/zone-depot';
import { Liste } from '@/components/liste';
import { BoutonFichiers, BoutonSupprimer, Etiquette } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { useEspace } from './donnees';

function Manquants({
  L,
  deposer,
}: {
  L: readonly TicketManquant[];
  deposer?: (F: File[], bankId: string) => void;
}) {
  if (!L.length)
    return <Vide titre="Rien ne manque">Tous tes paiements ont leur facture ou leur ticket.</Vide>;
  return (
    <Liste
      nom="tickets-manquants"
      colonnes={[
        { titre: 'Date' },
        { titre: 'Paiement' },
        { titre: 'Montant', droite: true },
        ...(deposer ? [{ titre: '' }] : []),
      ]}
      lignes={L.map((b) => ({
        cle: b.id,
        tri: [b.date],
        cases: [frDate(b.date), b.libelle, eur(b.montant), ...(deposer ? [''] : [])],
        rendu: [
          undefined,
          undefined,
          <b key="m">{eur(b.montant)}</b>,
          deposer && (
            <Actions key="a">
              <BoutonFichiers
                petit
                accept={ACCEPTE_JUSTIFICATIFS}
                choisir={(F) => deposer(F, b.id)}
                nom={`joindre-${b.id}`}
              >
                Ajouter le ticket
              </BoutonFichiers>
            </Actions>
          ),
        ],
      }))}
    />
  );
}

/** Ce que le client a envoyé, et où ça en est. Un document déjà rangé ne s'enlève plus. */
function Envoyes({ L, ecrit }: { L: readonly DocumentDepose[]; ecrit: boolean }) {
  const { enregistrer } = useDossier();
  const dire = useMessage();
  if (!L.length) return <Vide titre="Rien pour l’instant">Tes tickets envoyés seront ici.</Vide>;
  return (
    <Liste
      nom="documents-envoyes"
      colonnes={[
        { titre: 'Envoyé le' },
        { titre: 'Document' },
        { titre: 'Montant', droite: true },
        { titre: 'Où ça en est' },
        { titre: '' },
      ]}
      lignes={L.map((p) => {
        const nom = p.fournisseur || p.nom || 'Document';
        return {
          cle: p.id,
          tri: [p.le],
          cases: [
            frDate(p.le),
            [nom, p.nom, p.depot].join(' '),
            p.montant === null ? '' : eur(p.montant),
            TEXTES_DEPOT[p.etat],
            '',
          ],
          rendu: [
            undefined,
            <span key="n" className="break-words">
              <b>{nom}</b>
              {[p.nom !== nom && p.nom, p.depot].filter(Boolean).map((t) => (
                <span key={String(t)} className="text-muted-foreground block text-[13px]">
                  {t}
                </span>
              ))}
            </span>,
            undefined,
            <Etiquette
              key="e"
              e={{ niveau: p.etat === 'range' ? 'ok' : 'neutre', texte: TEXTES_DEPOT[p.etat] }}
            />,
            <Actions key="a">
              {p.fichier && (
                <Button variant="outline" size="sm" asChild>
                  <a href={adresseFichier(p.fichier)} target="_blank" rel="noopener noreferrer">
                    Voir
                  </a>
                </Button>
              )}
              {ecrit && p.etat !== 'range' && (
                <BoutonSupprimer
                  petit
                  texte="Retirer"
                  confirmer="Confirmer"
                  supprimer={async () => {
                    if (await enregistrer([supprimer('pieces', p.id)])) dire('Document retiré');
                  }}
                />
              )}
            </Actions>,
          ],
        };
      })}
    />
  );
}

/** L'onglet Justificatifs d'un client : ce qui manque, l'ajouter, et ce qu'il a déjà envoyé. */
export function TicketsClient() {
  const { y, peut } = useDossier();
  const { espace, erreur } = useEspace();
  const { enCours, deposer } = useDepot();
  const [lien, setLien] = useState(false);
  const ecrit = peut('justificatifs');
  if (erreur)
    return (
      <p className="alerte" role="alert">
        {erreur}
      </p>
    );
  if (!espace?.tickets) return null;
  const { manquants, deposes } = espace.tickets;
  return (
    <section aria-label="Justificatifs">
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        <div className="bg-accent text-accent-foreground p-7">
          <div className="font-semibold">Tickets manquants en {y}</div>
          <div className="num text-[clamp(44px,6vw,76px)] font-bold" data-testid="nombre-manquants">
            {manquants.length}
          </div>
          <p className="mt-1.5 mb-0 text-[15px]">
            {manquants.length
              ? 'Ces paiements n’ont ni facture ni ticket : ton comptable en a besoin pour récupérer la TVA.'
              : 'Tous tes paiements ont leur facture ou leur ticket.'}
          </p>
        </div>
        {ecrit && (
          <ZoneDepot
            titre="Ajoute tes tickets et tes factures"
            aide="Photo ou PDF, plusieurs à la fois. Clique pour les choisir."
            deposer={(F) => void deposer(F)}
          >
            {enCours > 0 && (
              <span className="aide mt-2 mb-0">
                Envoi en cours : {enCours} document{enCours > 1 ? 's' : ''}…
              </span>
            )}
          </ZoneDepot>
        )}
      </div>
      {ecrit && (
        <p className="mt-3.5 mb-0 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          Un salarié en déplacement ?
          <Button size="sm" variant="outline" onClick={() => setLien(true)}>
            Créer un lien de 24 h
          </Button>
        </p>
      )}
      {lien && <FenetreLienDepot fermer={() => setLien(false)} />}
      <h2 className="mt-7">Tickets manquants</h2>
      <Manquants L={manquants} deposer={ecrit ? (F, id) => void deposer(F, id) : undefined} />
      <h2 className="mt-7">Ce que tu as envoyé</h2>
      <Envoyes L={deposes} ecrit={ecrit} />
    </section>
  );
}
