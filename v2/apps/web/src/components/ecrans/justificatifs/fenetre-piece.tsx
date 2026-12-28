'use client';

import {
  CATS,
  type Piece,
  type ReponseIa,
  SHORT,
  apresLectureIa,
  enregistrerPiece,
  estAvoir,
  eur,
  frDate,
  num,
  paiementsProposes,
  pieceDepuisIa,
  rappelSansTexte,
  reprendrePaiement,
  sansPaiementAttendu,
  textesPieces,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Fenetre } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Table, Td } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { enTexte } from '@/lib/client/saisie';
import { cn } from '@/lib/utils';

/**
 * « Corriger » ou « Taper le montant » (`pieceForm` de la v1) : on corrige ce
 * qui a été lu sur le document, et on désigne le paiement de la banque qui lui
 * correspond (« C'est celui-là »).
 */
export function FormulairePiece({
  piece,
  ia,
  fini,
  annuler,
}: {
  piece: Piece;
  /** Vrai si l'IA est réglée sur le serveur : le bouton « Lire avec l'IA » est proposé. */
  ia: boolean;
  /** La correction est enregistrée. */
  fini: () => void;
  /** Dans une fenêtre : la refermer sans rien changer. */
  annuler?: () => void;
}) {
  const { societeId, d, valider } = useDossier();
  const dire = useMessage();
  /** Le justificatif, enrichi du texte lu par l'IA quand on le lui a demandé. */
  const [p, setP] = useState(piece);
  const [champs, setChamps] = useState({
    fournisseur: enTexte(piece.fournisseur),
    numero: enTexte(piece.numero),
    date: enTexte(piece.date),
    categorie: enTexte(piece.categorie),
    ht: enTexte(piece.ht),
    tva: enTexte(piece.tva),
    ttc: enTexte(piece.ttc),
    sens:
      piece.sens === 'vente' || piece.sens === 'autre'
        ? piece.sens
        : estAvoir(piece)
          ? 'avoir'
          : 'achat',
  });
  // un avoir, une facture annulée ou une note de frais n'ont pas de paiement à trouver
  const aPayer =
    champs.sens !== 'avoir' &&
    (!!piece.bankId || !sansPaiementAttendu(d, { ...piece, pasAvoir: true, sens: champs.sens }));
  const [dateVue, setDateVue] = useState(enTexte(piece.date));
  const [choisi, setChoisi] = useState<string | null>(null);
  const [lectureIa, setLectureIa] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const changer = (suite: Partial<typeof champs>): void => setChamps((c) => ({ ...c, ...suite }));

  const paiements = useMemo(
    () => paiementsProposes(d, p, { ttc: champs.ttc, tva: champs.tva, date: champs.date }, dateVue),
    [d, p, champs.ttc, champs.tva, champs.date, dateVue],
  );

  const lireAvecIa = async (): Promise<void> => {
    setLectureIa(true);
    try {
      const reponse = await appel<ReponseIa>(cheminSociete(societeId, '/ia/lire'), {
        corps: { fileId: p.fileId },
      });
      const R = apresLectureIa(d, p, pieceDepuisIa(reponse));
      changer(R.champs);
      setP(R.piece);
      if (R.choisi) setChoisi(R.choisi);
      if (R.dateVue) setDateVue(R.dateVue);
      dire(R.message);
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible');
    } finally {
      setLectureIa(false);
    }
  };

  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      const r = enregistrerPiece(
        d,
        p,
        {
          fournisseur: champs.fournisseur,
          numero: champs.numero,
          date: champs.date,
          categorie: champs.categorie,
          ht: champs.ht,
          tva: champs.tva,
          ttc: champs.ttc,
          sens: champs.sens,
        },
        choisi,
      );
      if (await valider(r)) fini();
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <>
      <p className="aide">
        <a href={adresseFichier(p.fileId ?? '')} target="_blank" rel="noopener noreferrer">
          Ouvrir le document
        </a>
        {rappelSansTexte(p)}
        {ia && (
          <>
            {' · '}
            <Button
              variant="outline"
              size="sm"
              disabled={lectureIa}
              onClick={() => void lireAvecIa()}
            >
              {lectureIa ? textesPieces.iaLit : "Lire avec l'IA"}
            </Button>
          </>
        )}
      </p>
      {aPayer && (
        <Card className="mt-0 mb-4 p-3.5">
          <div className="flex flex-wrap items-end justify-between gap-2.5">
            <h3 className="m-0">Paiements de ta banque qui correspondent</h3>
            <Champ libelle="Voir les paiements du" className="m-0">
              <Input
                type="date"
                className="w-auto"
                value={dateVue}
                onChange={(e) => setDateVue(e.target.value)}
              />
            </Champ>
          </div>
          <div className="mt-2.5" data-testid="paiements-proposes">
            {paiements.length ? (
              <Table empile>
                <tbody>
                  {paiements.map(({ c, raison }, k) => (
                    <tr
                      key={c.b.id}
                      className={cn(choisi === c.b.id && 'bg-accent text-accent-foreground')}
                    >
                      <Td titre="Date">{frDate(c.b.date)}</Td>
                      <Td titre="Paiement">
                        <b>{c.b.libelle}</b>
                        <div className="text-muted-foreground text-xs">{raison}</div>
                      </Td>
                      <Td titre="Montant" droite>
                        {eur(num(c.b.montant))}
                      </Td>
                      <Td actions>
                        <Button
                          size="sm"
                          variant={k === 0 ? 'default' : 'outline'}
                          onClick={() => {
                            changer(reprendrePaiement(c.b, champs.tva, champs.categorie));
                            setChoisi(c.b.id);
                            dire(textesPieces.repris);
                          }}
                        >
                          C&apos;est celui-là
                        </Button>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              <p className="aide m-0">{textesPieces.aucunPaiement}</p>
            )}
          </div>
        </Card>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="Fournisseur">
            <Input
              value={champs.fournisseur}
              onChange={(e) => changer({ fournisseur: e.target.value })}
            />
          </Champ>
          <Champ libelle="N° de facture">
            <Input value={champs.numero} onChange={(e) => changer({ numero: e.target.value })} />
          </Champ>
          <Champ libelle="Date">
            <Input
              type="date"
              value={champs.date}
              onChange={(e) => changer({ date: e.target.value })}
            />
          </Champ>
          <Champ libelle="Catégorie">
            <Select
              value={champs.categorie}
              onChange={(e) => changer({ categorie: e.target.value })}
            >
              <option value="">—</option>
              {SHORT.map((k) => (
                <option key={k} value={k}>
                  {CATS[k]?.[0]}
                </option>
              ))}
            </Select>
          </Champ>
          <Champ libelle="HT">
            <Input
              inputMode="decimal"
              value={champs.ht}
              onChange={(e) => changer({ ht: e.target.value })}
            />
          </Champ>
          <Champ libelle="TVA">
            <Input
              inputMode="decimal"
              value={champs.tva}
              onChange={(e) => changer({ tva: e.target.value })}
            />
          </Champ>
          <Champ libelle="TTC">
            <Input
              inputMode="decimal"
              value={champs.ttc}
              placeholder={p.ttcGuess ? 'peut-être ' + enTexte(p.ttcGuess) : ''}
              onChange={(e) => changer({ ttc: e.target.value })}
            />
          </Champ>
          <Champ libelle="Type">
            <Select value={champs.sens} onChange={(e) => changer({ sens: e.target.value })}>
              <option value="achat">Dépense</option>
              <option value="avoir">Avoir (annule ou rembourse une facture)</option>
              <option value="vente">Facture de vente</option>
              <option value="autre">Autre document</option>
            </Select>
          </Champ>
        </Grille>
        <div className="flex gap-2.5">
          <Button type="submit" disabled={envoi}>
            Enregistrer
          </Button>
          {annuler && (
            <Button variant="outline" onClick={annuler}>
              Annuler
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

/** La correction d'un justificatif dans une fenêtre, depuis la liste. */
export function FenetrePiece({
  piece,
  ia,
  fermer,
}: {
  piece: Piece;
  ia: boolean;
  fermer: () => void;
}) {
  return (
    <Fenetre titre={`Corriger : ${piece.name ?? ''}`} ouverte fermer={fermer}>
      <FormulairePiece piece={piece} ia={ia} fini={fermer} annuler={fermer} />
    </Fenetre>
  );
}
