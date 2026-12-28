'use client';

import {
  type CleControle,
  type ControleDetaille,
  type EcranPieces,
  type ElementControle,
  direNature,
  doublonSupprimable,
  elementsControle,
  encaissementsFacture,
  estAvoir,
  etatAvoir,
  EXPLICATIONS,
  messagesControles,
  payeParSociete,
  retirerPiece,
  supprimerDoublon,
  textesPieces,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ConseilAvoir, FenetreAvoir } from '@/components/avoirs';
import { FormulaireAchat } from '@/components/ecrans/achats/formulaire-achat';
import { FenetreVentilation } from '@/components/ecrans/banque/ventilation-banque';
import { VirementSalaire } from '@/components/ecrans/social/paie';
import { FenetreRelance } from '@/components/ecrans/ventes/relances';
import { FenetreNoteFrais } from '@/components/note-frais';
import { BoutonFichiers, BoutonSupprimer } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { FenetrePaiementsAchat, FenetrePaiementsPiece } from '@/components/reglement';
import { FenetreEncaissements } from '@/components/reglement-vente';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from './depot';
import { FenetrePiece } from './fenetre-piece';

/** Éléments montrés d'un coup dans la fenêtre. */
const LOT = 50;

/** La fenêtre de correction ouverte par-dessus la liste. */
interface Correction {
  quoi:
    | 'classer'
    | 'piece'
    | 'achat'
    | 'paiement'
    | 'paiement-facture'
    | 'avoir'
    | 'note'
    | 'encaissement'
    | 'relance'
    | 'virement';
  id: string;
}

/** La fenêtre qui corrige un élément : la même que dans son onglet. */
function FenetreCorrection({ c, ia, fermer }: { c: Correction; ia: boolean; fermer: () => void }) {
  const { d } = useDossier();
  const trouver = <T extends { id: string }>(L: readonly T[]): T | undefined =>
    L.find((x) => x.id === c.id);
  switch (c.quoi) {
    case 'classer': {
      const b = trouver(d.banque);
      return b ? <FenetreVentilation b={b} fermer={fermer} /> : null;
    }
    case 'piece': {
      const p = trouver(d.pieces);
      return p ? <FenetrePiece piece={p} ia={ia} fermer={fermer} /> : null;
    }
    case 'achat': {
      const a = trouver(d.achats);
      return a ? <FormulaireAchat achat={a} fermer={fermer} /> : null;
    }
    case 'paiement': {
      const a = trouver(d.achats);
      return a ? <FenetrePaiementsAchat achat={a} fermer={fermer} /> : null;
    }
    case 'paiement-facture': {
      const p = trouver(d.pieces);
      return p ? <FenetrePaiementsPiece piece={p} fermer={fermer} /> : null;
    }
    case 'avoir': {
      const p = trouver(d.pieces);
      return p ? <FenetreAvoir piece={p} fermer={fermer} /> : null;
    }
    case 'note': {
      const p = trouver(d.pieces);
      return p ? <FenetreNoteFrais piece={p} fermer={fermer} /> : null;
    }
    case 'encaissement': {
      const f = trouver(d.factures);
      return f ? <FenetreEncaissements facture={f} fermer={fermer} /> : null;
    }
    case 'relance': {
      const f = trouver(d.factures);
      return f ? <FenetreRelance facture={f} fermer={fermer} /> : null;
    }
    case 'virement': {
      const x = trouver(d.paie);
      return x ? <VirementSalaire bulletin={x} fermer={fermer} /> : null;
    }
  }
}

/** Le ou les boutons qui corrigent un élément. */
function BoutonsCorrection({
  cle,
  e,
  corriger,
}: {
  cle: CleControle;
  e: ElementControle;
  corriger: (quoi: Correction['quoi']) => void;
}) {
  const { d, valider } = useDossier();
  const { enCours, deposer } = useDepot();
  const bouton = (quoi: Correction['quoi'], texte: string, second = false): ReactNode => (
    <Button
      key={quoi}
      size="sm"
      variant={second ? 'outline' : 'default'}
      onClick={() => corriger(quoi)}
    >
      {texte}
    </Button>
  );
  switch (cle) {
    case 'sans-facture':
      return (
        <>
          <BoutonFichiers
            petit
            accept={ACCEPTE_JUSTIFICATIFS}
            choisir={(F) => void deposer(F, e.id)}
            disabled={enCours > 0}
            nom={`joindre-${e.id}`}
          >
            {enCours ? 'Lecture…' : 'Joindre la facture'}
          </BoutonFichiers>
          {bouton('classer', 'Classer', true)}
        </>
      );
    case 'non-classees':
      return bouton('classer', 'Classer');
    case 'sans-paiement': {
      const p = d.pieces.find((x) => x.id === e.id);
      if (!p) return null;
      if (estAvoir(p)) return <ConseilAvoir piece={p} ouvrir={() => corriger('avoir')} />;
      return [
        bouton('paiement-facture', 'Chercher le paiement'),
        bouton('note', 'Créer une note de frais', true),
        <Button
          key="avoir"
          size="sm"
          variant="outline"
          onClick={() => void valider(direNature(p, true))}
        >
          C&apos;est un avoir
        </Button>,
        bouton('piece', 'Corriger', true),
      ];
    }
    case 'frais-a-valider': {
      const p = d.pieces.find((x) => x.id === e.id);
      if (!p) return null;
      return [
        bouton('note', 'Valider la note'),
        bouton('piece', 'Corriger', true),
        <Button
          key="societe"
          size="sm"
          variant="outline"
          onClick={() => void valider(payeParSociete(p))}
        >
          Payé par la société
        </Button>,
      ];
    }
    case 'a-saisir':
      return bouton('piece', 'Taper le montant');
    case 'achats-impayes':
      return bouton('paiement', 'Chercher le paiement');
    case 'ventes-sans-encaissement':
      return encaissementsFacture(d, e).length ? (
        <span className="text-muted-foreground text-xs">{messagesControles.dejaPayee}</span>
      ) : (
        bouton('encaissement', "Chercher l'encaissement")
      );
    case 'retards':
      return [bouton('encaissement', "Relier l'encaissement"), bouton('relance', 'Relancer', true)];
    case 'tva':
      return bouton('achat', "Corriger l'achat");
    case 'achats-sans-justificatif':
      return bouton('achat', 'Joindre la facture');
    case 'salaires':
      return bouton('virement', 'Chercher le virement');
    case 'pieces-doubles': {
      const p = d.pieces.find((x) => x.id === e.id);
      return (
        p && (
          <BoutonSupprimer
            petit
            texte="Retirer"
            confirmer={textesPieces.confirmer}
            supprimer={async () => {
              await valider(retirerPiece(d, p));
            }}
          />
        )
      );
    }
    case 'paiements-doubles': {
      const b = d.banque.find((x) => x.id === e.id);
      if (!b) return null;
      if (!doublonSupprimable(d, b))
        return (
          <span className="text-muted-foreground text-xs">
            {b.qontoId ? messagesControles.deuxVrais : messagesControles.aGarder}
          </span>
        );
      return (
        <BoutonSupprimer
          petit
          texte="Supprimer"
          supprimer={async () => {
            await valider(supprimerDoublon(d, b));
          }}
        />
      );
    }
  }
}

/** Dit si le document est une facture ou un avoir, avant de proposer quoi faire. */
function NatureDocument({ id }: { id: string }) {
  const { d } = useDossier();
  const p = d.pieces.find((x) => x.id === id);
  if (!p) return null;
  if (!estAvoir(p)) return <Badge>Facture</Badge>;
  const etat = etatAvoir(d, p).texte;
  return (
    <>
      <Badge variant="ok">Avoir</Badge>
      {etat !== 'Avoir à relier' && <Badge variant="no">{etat}</Badge>}
    </>
  );
}

/** Un contrôle en détail : ce qui ne va pas, ce qu'il faut faire, et chaque élément avec son bouton. */
function FenetreControle({
  cle,
  titre,
  controle,
  ia,
  fermer,
}: {
  cle: CleControle;
  /** Le texte du contrôle au moment du clic : il reste affiché une fois tout corrigé. */
  titre: string;
  controle: ControleDetaille | undefined;
  ia: boolean;
  fermer: () => void;
}) {
  const { societeId, d, moi, aujourdhui } = useDossier();
  const [correction, setCorrection] = useState<Correction | null>(null);
  const [montres, setMontres] = useState(LOT);
  const elements = useMemo(
    () => (controle ? elementsControle(d, controle, aujourdhui) : []),
    [d, controle, aujourdhui],
  );
  const X = EXPLICATIONS[cle];
  const page = (e: ElementControle): string =>
    e.collection === 'pieces'
      ? adressePage(societeId, 'justificatifs', 'piece', e.id)
      : e.collection === 'achats'
        ? adressePage(societeId, 'achats', 'achat', e.id)
        : e.collection === 'factures'
          ? adressePage(societeId, 'ventes', 'facture', e.id)
          : '';
  return (
    <>
      <Fenetre titre={controle?.txt ?? titre} ouverte fermer={fermer} large>
        {elements.length ? (
          <>
            <p className="mt-0 mb-2" data-testid="probleme">
              {X.probleme}
            </p>
            <p className="bg-muted mt-0 mb-4 rounded-md px-3.5 py-2.5" data-testid="que-faire">
              <b>Que faire :</b> {X.faire}
            </p>
            <ul
              className="border-border m-0 list-none border p-0"
              data-testid="elements-a-corriger"
            >
              {elements.slice(0, montres).map((e, i) => {
                const adresse = page(e);
                // un trait plus fort sépare deux doublons différents
                const nouveau = i > 0 && !!e.groupe && e.groupe !== elements[i - 1]?.groupe;
                return (
                  <li
                    key={e.id}
                    className={cn(
                      'border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0',
                      nouveau && 'border-t-foreground border-t-2',
                    )}
                  >
                    <span className="text-muted-foreground num w-[84px] flex-none text-sm">
                      {e.date}
                    </span>
                    <span className="min-w-[180px] flex-1">
                      {adresse ? (
                        <Link href={adresse} className="font-medium break-words">
                          {e.titre}
                        </Link>
                      ) : (
                        <span className="font-medium break-words">{e.titre}</span>
                      )}
                      {cle === 'sans-paiement' && (
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          <NatureDocument id={e.id} />
                        </span>
                      )}
                      {e.detail && (
                        <span className="text-muted-foreground block text-[13px] break-words">
                          {e.detail}
                        </span>
                      )}
                    </span>
                    {e.montant && <b className="num whitespace-nowrap">{e.montant}</b>}
                    {!moi.lecture && (
                      <span
                        className={cn(
                          'flex flex-wrap items-center gap-1.5',
                          // le conseil d'un avoir prend toute la ligne
                          'has-[[data-testid=conseil-avoir]]:w-full',
                        )}
                      >
                        <BoutonsCorrection
                          cle={cle}
                          e={e}
                          corriger={(quoi) => setCorrection({ quoi, id: e.id })}
                        />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {elements.length > montres && (
              <p className="mt-3 mb-0">
                <Button variant="outline" size="sm" onClick={() => setMontres((n) => n + LOT)}>
                  Voir les suivants ({elements.length - montres})
                </Button>
              </p>
            )}
          </>
        ) : (
          <p className="my-4" data-testid="controle-regle">
            {messagesControles.regle}
          </p>
        )}
        <div className="mt-4">
          <BoutonsFenetre>
            <Button variant="outline" onClick={fermer}>
              Fermer
            </Button>
          </BoutonsFenetre>
        </div>
      </Fenetre>
      {correction && (
        <FenetreCorrection
          key={correction.quoi + correction.id}
          c={correction}
          ia={ia}
          fermer={() => setCorrection(null)}
        />
      )}
    </>
  );
}

/** Ce qui ne concorde pas : chaque ligne ouvre la liste des éléments à corriger. */
export function Controles({ E, ia }: { E: EcranPieces; ia: boolean }) {
  const [ouvert, setOuvert] = useState<ControleDetaille | null>(null);
  return (
    <>
      <Card className="mt-0">
        <h3>Ce qui ne concorde pas</h3>
        {E.controles.length > 0 && (
          <p className="aide">
            Clique sur une ligne : tu vois ce qui est concerné, quoi faire, et le bouton pour
            corriger.
          </p>
        )}
        <ul className="m-0 list-none p-0" data-testid="controles">
          {E.controles.length ? (
            E.controles.map((c) => (
              <li key={c.cle} className="border-border border-b last:border-b-0">
                <button
                  type="button"
                  className={cn(
                    'focus-visible:outline-ring hover:bg-muted flex w-full cursor-pointer items-center justify-between gap-3 px-1.5 py-2.5 text-left outline-none focus-visible:outline-[3px]',
                    c.lvl === 'bad' && 'alerte',
                  )}
                  onClick={() => setOuvert(c)}
                >
                  <span>{c.txt}</span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))
          ) : (
            <li>{textesPieces.toutConcorde}</li>
          )}
        </ul>
      </Card>
      {ouvert && (
        <FenetreControle
          key={ouvert.cle}
          cle={ouvert.cle}
          titre={ouvert.txt}
          controle={E.controles.find((c) => c.cle === ouvert.cle)}
          ia={ia}
          fermer={() => setOuvert(null)}
        />
      )}
    </>
  );
}
