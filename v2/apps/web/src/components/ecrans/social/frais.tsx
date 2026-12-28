'use client';

import {
  type Achat,
  type CompteFrais,
  type Piece,
  comptesFrais,
  ecartDepot,
  estTrajet,
  eur,
  frDate,
  fraisAValider,
  groupePropose,
  num,
  paye,
  proposerRemboursementsFrais,
  relierRemboursementsFrais,
  remboursementsFraisPossibles,
  resumeVentilation,
  totalFrais,
  ventilationAchat,
  annulerNote,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChoixPaiements } from '@/components/choix-paiements';
import { FenetreNoteFrais } from '@/components/note-frais';
import { BarreTitre, BoutonSupprimer, Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { Actions, Table, Td, Th } from '@/components/ui/table';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { FenetreFeuille } from './feuille';

/** « 1 250,5 » : une distance ou une indemnité, écrite à la française. */
const enFrancais = (v: string | number | null | undefined): string =>
  num(v).toLocaleString('fr-FR', { maximumFractionDigits: 4 });

/** Un lien, ou le même texte quand l'onglet où il mène est fermé à ce compte. */
function Ouvrable({
  si,
  href,
  className,
  children,
}: {
  si: boolean;
  href: string;
  className: string;
  children: ReactNode;
}) {
  return si ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <span className={className}>{children}</span>
  );
}

/** Notes montrées d'un coup pour une personne. */
const LOT = 20;

/** Choisir les virements qui ont remboursé une personne. */
function FenetreRemboursement({ c, fermer }: { c: CompteFrais; fermer: () => void }) {
  const { d, valider } = useDossier();
  const propositions = useMemo(() => proposerRemboursementsFrais(d, c), [d, c]);
  const possibles = useMemo(() => remboursementsFraisPossibles(d, c.cle), [d, c]);
  const groupe = useMemo(
    () => groupePropose(propositions, c.ecart, 'nom de la personne'),
    [propositions, c.ecart],
  );
  return (
    <ChoixPaiements
      titre={`Remboursement · ${c.personne.nom}`}
      du={c.du}
      quoi="Total de ses notes"
      propositions={propositions}
      possibles={possibles}
      depart={c.remboursements.map((b) => b.id)}
      groupe={groupe}
      valider={(ids) => valider(relierRemboursementsFrais(d, c, ids))}
      fermer={fermer}
    >
      <p className="aide mt-0">
        Coche les virements qui ont remboursé {c.personne.nom}. Un seul virement peut rembourser
        plusieurs notes : il est compté sur les plus anciennes d&apos;abord.
      </p>
    </ChoixPaiements>
  );
}

/** Les notes d'une personne, ce qui lui est dû, et ses remboursements. */
function ComptePersonne({ c, modifier }: { c: CompteFrais; modifier: (a: Achat) => void }) {
  const { societeId, d, moi, valider, peut } = useDossier();
  const [relie, setRelie] = useState(false);
  const [feuille, setFeuille] = useState(false);
  const [montres, setMontres] = useState(LOT);
  const conseil = useMemo(() => {
    const [p] = proposerRemboursementsFrais(d, c);
    // seulement s'il y a le nom et le bon montant : sinon, c'est à toi de chercher
    return p && p.note >= 140 ? p : null;
  }, [d, c]);
  return (
    <Card data-testid="compte-frais">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="m-0">
          {c.personne.nom}{' '}
          <span className="text-muted-foreground text-sm font-normal">
            {c.role} · compte {c.compte}
          </span>
        </h3>
        <span className="flex flex-wrap items-center gap-2.5">
          <Etiquette e={c.etiquette} />
          <Button size="sm" variant="outline" onClick={() => setFeuille(true)}>
            Note de frais en PDF
          </Button>
          {peut('banque') && (
            <Button size="sm" variant="outline" onClick={() => setRelie(true)}>
              {c.remboursements.length ? 'Changer les remboursements' : 'Relier un remboursement'}
            </Button>
          )}
        </span>
      </div>
      {conseil && peut('banque') && (
        <p
          className="bg-muted mt-3 mb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md px-3.5 py-2.5 text-sm"
          data-testid="remboursement-conseille"
        >
          <span>
            Le virement du {frDate(conseil.b.date)}, <b className="num">{eur(paye(conseil.b))}</b>,
            « {conseil.b.libelle} », est sans doute son remboursement.
          </span>
          <Button
            size="sm"
            onClick={() =>
              void valider(
                relierRemboursementsFrais(d, c, [
                  ...c.remboursements.map((b) => b.id),
                  conseil.b.id,
                ]),
              )
            }
          >
            Relier ce virement
          </Button>
        </p>
      )}
      <div className="mt-3">
        <Table empile>
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Dépense</Th>
              <Th>Compte de charge</Th>
              <Th droite>TTC</Th>
              <Th>Justificatif</Th>
              <Th>Remboursement</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {c.notes.slice(0, montres).map((n) => (
              <tr key={n.a.id}>
                <Td titre="Date">{frDate(n.a.date)}</Td>
                <Td titre="Dépense">
                  <Ouvrable
                    si={peut('achats', 'voir')}
                    href={adressePage(societeId, 'achats', 'achat', n.a.id)}
                    className="font-bold"
                  >
                    {n.a.fournisseur || 'Sans nom'}
                  </Ouvrable>
                  {n.a.libelle && (
                    <span className="text-muted-foreground block text-[13px]">{n.a.libelle}</span>
                  )}
                </Td>
                <Td titre="Compte de charge">{resumeVentilation(ventilationAchat(n.a))}</Td>
                <Td titre="TTC" droite>
                  {eur(n.ttc)}
                </Td>
                <Td titre="Justificatif">
                  {n.a.justif?.id ? (
                    <a
                      href={adresseFichier(n.a.justif.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all"
                    >
                      {n.a.justif.name || 'Voir'}
                    </a>
                  ) : estTrajet(n.a) ? (
                    <span className="num">
                      {enFrancais(n.a.detailFrais?.km)} km × {enFrancais(n.a.detailFrais?.taux)} €
                    </span>
                  ) : (
                    <Badge variant="no">Manquant</Badge>
                  )}
                </Td>
                <Td titre="Remboursement">
                  <Etiquette e={n.etat} />
                </Td>
                <Td actions>
                  {!moi.lecture && (
                    <Actions>
                      <Button size="sm" variant="outline" onClick={() => modifier(n.a)}>
                        Modifier
                      </Button>
                      <BoutonSupprimer
                        petit
                        texte="Annuler la note"
                        confirmer="Confirmer"
                        supprimer={async () => {
                          await valider(annulerNote(d, n.a));
                        }}
                      />
                    </Actions>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {c.notes.length > montres && (
        <p className="mt-3 mb-0">
          <Button variant="outline" size="sm" onClick={() => setMontres((n) => n + LOT)}>
            Voir les suivantes ({c.notes.length - montres})
          </Button>
        </p>
      )}
      {c.remboursements.length > 0 && (
        <div className="mt-4 text-sm" data-testid="remboursements-frais">
          <b>Remboursé par</b>
          <ul className="m-0 mt-1 list-none p-0">
            {c.remboursements.map((b) => (
              <li key={b.id}>
                {frDate(b.date)} · {b.libelle} · <b className="num">{eur(paye(b))}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {feuille && <FenetreFeuille c={c} fermer={() => setFeuille(false)} />}
      {relie && <FenetreRemboursement c={c} fermer={() => setRelie(false)} />}
    </Card>
  );
}

/**
 * Social › Notes de frais : ce que l'entreprise doit aux salariés, au gérant et
 * aux associés qui ont payé pour elle, et les virements qui les remboursent.
 */
export function NotesFrais() {
  const { societeId, d, moi, peut } = useDossier();
  const [ouverte, setOuverte] = useState<{ achat: Achat | null; piece?: Piece } | null>(null);
  const L = useMemo(() => comptesFrais(d), [d]);
  const aValider = useMemo(() => d.pieces.filter((p) => fraisAValider(d, p)), [d]);
  const du = totalFrais(L);
  return (
    <div>
      <BarreTitre titre="Notes de frais">
        {!moi.lecture && (
          <Button onClick={() => setOuverte({ achat: null })}>Nouvelle note de frais</Button>
        )}
      </BarreTitre>
      {aValider.length > 0 && (
        <section className="mb-6" data-testid="notes-a-valider">
          <h3 className="mt-0">À valider</h3>
          <p className="aide">
            Envoyées par un lien : rien n’est compté ni dû tant que tu n’as pas validé.
          </p>
          <ul className="border-border m-0 list-none border p-0">
            {aValider.map((p) => (
              <li
                key={p.id}
                className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0"
              >
                <span className="min-w-[180px] flex-1">
                  <Ouvrable
                    si={peut('justificatifs', 'voir')}
                    href={adressePage(societeId, 'justificatifs', 'piece', p.id)}
                    className="font-medium break-words"
                  >
                    {p.fournisseur || p.name || 'Document'}
                  </Ouvrable>
                  <span className="text-muted-foreground block text-[13px] break-words">
                    {[p.depot?.qui.nom, p.depot?.motif, ecartDepot(p)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <b className="num whitespace-nowrap">{p.ttc == null ? '' : eur(p.ttc)}</b>
                {!moi.lecture && (
                  <Button size="sm" onClick={() => setOuverte({ achat: null, piece: p })}>
                    Valider la note
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {L.length ? (
        <>
          <p className="mt-0" data-testid="total-frais">
            {du > 0 ? (
              <>
                La société doit encore rembourser <b className="num">{eur(du)}</b>, toutes années
                confondues.
              </>
            ) : (
              'Tout est remboursé.'
            )}
          </p>
          {L.map((c) => (
            <ComptePersonne key={c.cle} c={c} modifier={(achat) => setOuverte({ achat })} />
          ))}
        </>
      ) : (
        <Vide titre="Aucune note de frais">
          Quand un salarié, le gérant ou un associé paie une dépense de la société, crée une note de
          frais : ici, ou depuis une facture sans paiement dans Justificatifs › À vérifier.
        </Vide>
      )}
      <p className="note">
        La note compte la dépense dans la société et ce qu&apos;elle doit à la personne : compte
        4286 pour un salarié, 455 (compte courant) pour un associé, 468 pour un gérant non associé.
        Le remboursement n&apos;est pas une nouvelle dépense. Fais confirmer ces comptes par ton
        comptable.
      </p>
      {ouverte && (
        <FenetreNoteFrais
          key={ouverte.achat?.id ?? ouverte.piece?.id ?? 'nouvelle'}
          achat={ouverte.achat}
          piece={ouverte.piece}
          fermer={() => setOuverte(null)}
        />
      )}
    </div>
  );
}
