'use client';

import {
  type FactureAnnulable,
  type Piece,
  type RemboursementPropose,
  annulerFacture,
  avoirDeFacture,
  chercherLignes,
  conseilAvoir,
  delierAvoir,
  direNature,
  etatAvoir,
  eur,
  facturesAnnulables,
  frDate,
  messagesAvoirs,
  montantsAvoir,
  normTxt,
  proposerRemboursements,
  recu,
  relierRemboursement,
  remboursementsPossibles,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

/** Au-delà, la liste demande de préciser la recherche. */
const MAXIMUM = 20;

/** Un choix de la fenêtre : un virement reçu, ou une facture. */
function Choix({
  titre,
  date,
  montant,
  raisons,
  conseille,
  bouton,
  choisir,
  envoi,
  children,
}: {
  titre: string;
  date: string;
  montant: string;
  raisons: readonly string[];
  conseille: boolean;
  bouton: string;
  choisir: () => void;
  envoi: boolean;
  children?: ReactNode;
}) {
  return (
    <li className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2.5 text-sm last:border-b-0">
      <span className="min-w-[180px] flex-1">
        <span className="font-medium break-words">{titre}</span>
        <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
          {date}
          {conseille && <Badge variant="ok">Conseillé</Badge>}
          {raisons.length > 0 && <span>· {raisons.join(', ')}</span>}
          {children}
        </span>
      </span>
      <b className="num whitespace-nowrap">{montant}</b>
      <Button
        size="sm"
        variant={conseille ? 'default' : 'outline'}
        disabled={envoi}
        onClick={choisir}
      >
        {bouton}
      </Button>
    </li>
  );
}

const LISTE = 'border-border m-0 max-h-[34vh] list-none overflow-auto border p-0 empty:hidden';

/**
 * Relier un avoir : au virement que le fournisseur a fait pour rendre l'argent,
 * ou à la facture qu'il annule. Le choix conseillé est marqué ; rien n'est
 * enregistré sans un clic.
 */
export function FenetreAvoir({ piece, fermer }: { piece: Piece; fermer: () => void }) {
  const { d, valider } = useDossier();
  const [recherche, setRecherche] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const { ttc } = montantsAvoir(piece);

  const proposes = useMemo(() => proposerRemboursements(d, piece), [d, piece]);
  const factures = useMemo(() => facturesAnnulables(d, piece), [d, piece]);
  const cherche = recherche.trim();
  const virements = useMemo((): RemboursementPropose[] => {
    if (!cherche) return proposes;
    return chercherLignes(remboursementsPossibles(d, piece), cherche).map(
      (b) => proposes.find((x) => x.b.id === b.id) ?? { b, note: 0, raisons: [], conseille: false },
    );
  }, [cherche, d, piece, proposes]);
  const annulables = useMemo((): FactureAnnulable[] => {
    if (!cherche) return factures;
    const mots = normTxt(cherche).split(' ');
    return facturesAnnulables(d, piece, true).filter((f) => {
      const t = normTxt(`${f.titre} ${frDate(f.date)} ${f.ttc.toFixed(2).replace('.', ',')}`);
      return mots.every((m) => t.includes(m));
    });
  }, [cherche, d, piece, factures]);
  const conseil = useMemo(() => conseilAvoir(d, piece), [d, piece]);

  const faire = async (r: Parameters<typeof valider>[0]): Promise<void> => {
    setEnvoi(true);
    try {
      if (await valider(r)) fermer();
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre={`Avoir · ${piece.fournisseur || piece.name || ''}`} ouverte fermer={fermer}>
      <p className="mt-0 mb-3" data-testid="phrase-avoir">
        Un avoir de <b className="num">{eur(ttc)}</b>
        {piece.numero ? ` (n° ${piece.numero})` : ''}
        {piece.date ? ` du ${frDate(piece.date)}` : ''} : soit le fournisseur t&apos;a rendu
        l&apos;argent, soit il annule une facture.
      </p>
      {ttc ? (
        <>
          <Champ libelle="Chercher un virement ou une facture (nom, montant ou date)">
            <Input
              type="search"
              value={recherche}
              placeholder="ex. 120,00 ou durand"
              onChange={(e) => setRecherche(e.target.value)}
            />
          </Champ>
          <h3 className="mt-4 mb-2 text-base">L&apos;argent est revenu sur le compte</h3>
          {!virements.length && (
            <p className="aide m-0" data-testid="aucun-remboursement">
              {cherche
                ? 'Aucun virement reçu ne correspond à ta recherche.'
                : 'Aucun virement reçu ne correspond à cet avoir.'}
            </p>
          )}
          <ul className={LISTE} data-testid="remboursements">
            {virements.slice(0, MAXIMUM).map((x) => (
              <Choix
                key={x.b.id}
                titre={String(x.b.libelle ?? '')}
                date={frDate(x.b.date)}
                montant={eur(recu(x.b))}
                raisons={x.raisons}
                conseille={x.b.id === conseil.remboursement?.b.id}
                bouton="Relier ce virement"
                envoi={envoi}
                choisir={() => void faire(relierRemboursement(d, piece, x.b.id))}
              />
            ))}
          </ul>
          <h3 className="mt-5 mb-2 text-base">L&apos;avoir annule une facture</h3>
          {!annulables.length && (
            <p className="aide m-0" data-testid="aucune-facture">
              {cherche
                ? 'Aucune facture reçue ne correspond à ta recherche.'
                : 'Aucune facture de ce fournisseur ne correspond : cherche-la ci-dessus, ou dépose-la.'}
            </p>
          )}
          <ul className={LISTE} data-testid="factures-annulables">
            {annulables.slice(0, MAXIMUM).map((f) => (
              <Choix
                key={f.genre + f.id}
                titre={f.titre}
                date={frDate(f.date)}
                montant={eur(f.ttc)}
                raisons={f.raisons}
                conseille={f.id === conseil.facture?.id && f.genre === conseil.facture.genre}
                bouton="Annuler cette facture"
                envoi={envoi}
                choisir={() => void faire(annulerFacture(d, piece, f))}
              >
                {f.payee && <span>· déjà payée : un remboursement sera attendu</span>}
              </Choix>
            ))}
          </ul>
        </>
      ) : (
        <p className="alerte">{messagesAvoirs.montant}.</p>
      )}
      <div className="mt-5">
        <BoutonsFenetre
          droite={
            <Button
              variant="outline"
              disabled={envoi}
              onClick={() => void faire(direNature(piece, false))}
            >
              Ce n&apos;est pas un avoir
            </Button>
          }
        >
          <Button variant="outline" onClick={fermer}>
            Fermer
          </Button>
        </BoutonsFenetre>
      </div>
    </Fenetre>
  );
}

/**
 * Ce que le logiciel conseille pour un avoir, à relier d'un clic, et le bouton
 * qui montre tous les choix.
 */
export function ConseilAvoir({ piece, ouvrir }: { piece: Piece; ouvrir: () => void }) {
  const { d, valider } = useDossier();
  const [envoi, setEnvoi] = useState(false);
  const { remboursement, facture } = useMemo(() => conseilAvoir(d, piece), [d, piece]);
  const attendu = etatAvoir(d, piece).texte !== 'Avoir à relier';
  const faire = async (r: Parameters<typeof valider>[0]): Promise<void> => {
    setEnvoi(true);
    try {
      await valider(r);
    } finally {
      setEnvoi(false);
    }
  };
  const conseil = remboursement
    ? {
        texte: `Conseillé : le virement reçu le ${frDate(remboursement.b.date)}, ${eur(recu(remboursement.b))}, « ${remboursement.b.libelle ?? ''} »`,
        bouton: 'Relier ce virement',
        faire: () => faire(relierRemboursement(d, piece, remboursement.b.id)),
      }
    : facture
      ? {
          texte: `Conseillé : il annule la facture ${facture.titre} du ${frDate(facture.date)}, ${eur(facture.ttc)}${facture.payee ? ' (déjà payée : un remboursement sera attendu)' : ''}`,
          bouton: 'Annuler cette facture',
          faire: () => faire(annulerFacture(d, piece, facture)),
        }
      : null;
  return (
    <div
      className="bg-muted flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-md px-3 py-2"
      data-testid="conseil-avoir"
    >
      <span className="min-w-[180px] flex-1 text-[13px] break-words">
        {conseil?.texte ??
          (attendu
            ? 'Le virement du fournisseur n’est pas encore arrivé en banque.'
            : 'Aucun virement reçu ni aucune facture ne correspond tout seul.')}
      </span>
      {conseil && (
        <Button size="sm" disabled={envoi} onClick={() => void conseil.faire()}>
          {conseil.bouton}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={ouvrir}>
        {conseil ? 'Autre choix' : 'Chercher'}
      </Button>
    </div>
  );
}

/** Où en est un avoir, sur la page de son document ou de son achat. */
export function BlocAvoir({ piece }: { piece: Piece }) {
  const { d, moi, valider } = useDossier();
  const [ouverte, setOuverte] = useState(false);
  const etat = etatAvoir(d, piece);
  const relie = !!piece.annule || !!d.achats.find((a) => a.id === piece.achatId)?.avoir;
  return (
    <div className="mt-3 mb-4 text-sm" data-testid="bloc-avoir">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Badge>Avoir</Badge>
        <Etiquette e={etat} />
        {!moi.lecture && relie && (
          <Button size="sm" variant="outline" onClick={() => void valider(delierAvoir(d, piece))}>
            Retirer le lien
          </Button>
        )}
      </div>
      {!moi.lecture && etat.niveau === 'alerte' && (
        <div className="mt-2.5">
          <ConseilAvoir piece={piece} ouvrir={() => setOuverte(true)} />
        </div>
      )}
      {ouverte && <FenetreAvoir piece={piece} fermer={() => setOuverte(false)} />}
    </div>
  );
}

/** Une facture annulée par un avoir : rien à payer, et le lien vers l'avoir. */
export function BlocAnnulee({ piece }: { piece: Piece }) {
  const { d, societeId } = useDossier();
  const avoir =
    avoirDeFacture(d, piece) ??
    d.pieces.find((x) => {
      const a = d.achats.find((y) => y.id === x.achatId);
      return !!a?.avoir && !!a.avoirDe && a.avoirDe === piece.achatId;
    });
  return (
    <div className="mt-3 mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <Etiquette e={{ niveau: 'ok', texte: 'Annulée par un avoir' }} />
      <span>Il n&apos;y a rien à payer.</span>
      {avoir && (
        <Link href={adressePage(societeId, 'justificatifs', 'piece', avoir.id)}>
          Voir l&apos;avoir{avoir.numero ? ` ${avoir.numero}` : ''}
        </Link>
      )}
    </div>
  );
}
