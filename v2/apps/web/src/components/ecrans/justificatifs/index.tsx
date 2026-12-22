'use client';

import {
  type LignePiece,
  type Piece,
  creerAchatDePiece,
  ecranPieces,
  eur,
  frDate,
  num,
  phraseLecture,
  rattacherPiece,
  retirerPiece,
  textesPieces,
  ventesEncaissees,
} from '@compta/engine';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BoutonFichiers, BoutonSupprimer, Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { adresseOnglet } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Classement } from './classement';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from './depot';
import { FenetrePiece } from './fenetre-piece';

/** Les factures déposées : ce qui a été lu, le paiement retrouvé, et les corrections. */
function FacturesDeposees({ lignes, ia }: { lignes: LignePiece[]; ia: boolean }) {
  const { societeId, d, aujourdhui, valider, recharger } = useDossier();
  const dire = useMessage();
  const [corrigee, setCorrigee] = useState<Piece | null>(null);
  const [occupees, setOccupees] = useState<ReadonlySet<string>>(new Set());
  const occuper = (id: string, oui: boolean): void =>
    setOccupees((O) => {
      const S = new Set(O);
      if (oui) S.add(id);
      else S.delete(id);
      return S;
    });

  const relire = async (p: Piece): Promise<void> => {
    occuper(p.id, true);
    try {
      const r = await appel<{ message: string }>(
        cheminSociete(societeId, `/justificatifs/${encodeURIComponent(p.id)}/relire`),
        { methode: 'POST' },
      );
      await recharger();
      dire(r.message);
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible');
    } finally {
      occuper(p.id, false);
    }
  };

  const creerAchat = async (p: Piece): Promise<void> => {
    occuper(p.id, true);
    try {
      await valider(creerAchatDePiece(p, aujourdhui));
    } finally {
      occuper(p.id, false);
    }
  };

  if (!lignes.length) {
    return <Vide titre={textesPieces.aucunePiece.titre}>{textesPieces.aucunePiece.texte}</Vide>;
  }
  return (
    <>
      <Liste
        nom="pieces"
        colonnes={[
          { titre: 'Document' },
          { titre: 'Fournisseur' },
          { titre: 'Date' },
          { titre: 'TTC', droite: true },
          { titre: 'TVA', droite: true },
          { titre: 'Paiement en banque' },
          { titre: '' },
        ]}
        lignes={lignes.map((l) => {
          const { p } = l;
          const occupee = occupees.has(p.id);
          return {
            cle: p.id,
            cases: [
              [p.name, l.lecture].filter(Boolean).join(' '),
              l.etat ? l.etat.texte : [l.fournisseur, l.numero].filter(Boolean).join(' '),
              l.date,
              l.ttc,
              l.tva,
              l.etiquette?.texte ?? textesPieces.rattacherA,
              '',
            ],
            rendu: [
              <span key="d">
                <a href={adresseFichier(p.fileId ?? '')} target="_blank" rel="noopener noreferrer">
                  {p.name}
                </a>
                {l.lecture && <span className="text-muted-foreground block text-xs">{l.lecture}</span>}
              </span>,
              l.etat ? (
                <Etiquette key="f" e={l.etat} />
              ) : (
                <span key="f">
                  {l.fournisseur}
                  {l.numero && (
                    <span className="text-muted-foreground block text-xs">{l.numero}</span>
                  )}
                </span>
              ),
              undefined,
              undefined,
              undefined,
              <span key="p" className="flex flex-wrap items-center gap-1.5">
                {l.etiquette ? (
                  <Etiquette e={l.etiquette} />
                ) : (
                  <Select
                    aria-label={`Paiement de ${p.name ?? 'ce document'}`}
                    className="m-0 w-auto max-w-full"
                    value=""
                    onChange={(e) => {
                      const b = d.banque.find((x) => x.id === e.target.value);
                      if (b) void valider(rattacherPiece(p, b));
                    }}
                  >
                    <option value="">{textesPieces.rattacherA}</option>
                    {l.candidats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.texte}
                      </option>
                    ))}
                  </Select>
                )}
                {l.achatCree && <Badge variant="ok">Achat créé</Badge>}
              </span>,
              <Actions key="a">
                <Button
                  size="sm"
                  variant={l.aSaisir ? 'default' : 'outline'}
                  onClick={() => setCorrigee(p)}
                >
                  {l.corriger}
                </Button>
                {l.creerAchat && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={occupee}
                    onClick={() => void creerAchat(p)}
                  >
                    Créer l&apos;achat
                  </Button>
                )}
                {l.relire && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={occupee}
                    onClick={() => void relire(p)}
                  >
                    Relire
                  </Button>
                )}
                <BoutonSupprimer
                  petit
                  texte="Retirer"
                  confirmer={textesPieces.confirmer}
                  supprimer={async () => {
                    await valider(retirerPiece(d, p));
                  }}
                />
              </Actions>,
            ],
          };
        })}
      />
      {corrigee && (
        <FenetrePiece
          key={corrigee.id}
          piece={corrigee}
          ia={ia}
          fermer={() => setCorrigee(null)}
        />
      )}
    </>
  );
}

/** Les factures de vente de l'année et leur encaissement en banque (`renderSalesJustif` de la v1). */
function VentesEtEncaissements() {
  const { d, y } = useDossier();
  const telecharger = useTelechargement();
  const V = useMemo(() => ventesEncaissees(d, y), [d, y]);
  return (
    <>
      {V.ventes.length ? (
        <Liste
          nom="ventes-encaissees"
          colonnes={[
            { titre: 'N°' },
            { titre: 'Date' },
            { titre: 'Client' },
            { titre: 'TTC', droite: true },
            { titre: 'Encaissement en banque' },
            { titre: '' },
          ]}
          lignes={V.ventes.map(({ f, ttc, etat }) => ({
            cle: f.id,
            cases: [f.numero, frDate(f.date), f.client, eur(ttc), etat.texte, ''],
            rendu: [
              <b key="n">{f.numero}</b>,
              undefined,
              undefined,
              undefined,
              <Etiquette key="e" e={etat} />,
              <Actions key="a">
                {f.fichier ? (
                  <a
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    href={adresseFichier(f.fichier.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Voir
                  </a>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void telecharger(`/factures/${f.id}/pdf`, `${f.numero ?? 'facture'}.pdf`)
                    }
                  >
                    PDF
                  </Button>
                )}
              </Actions>,
            ],
          }))}
        />
      ) : (
        <Vide titre={'Aucune facture de vente en ' + y}>
          Crée ou importe tes factures dans l&apos;onglet Ventes.
        </Vide>
      )}
      {V.alerte && <p className="aide alerte mt-2.5">{V.alerte}</p>}
    </>
  );
}

/**
 * Onglet Justificatifs : la part des dépenses qui ont leur facture, le dépôt
 * des factures d'achat, ce qui ne concorde pas, le classement des opérations
 * bancaires, les dépenses sans facture et les factures déposées.
 */
export function EcranJustificatifs() {
  const { societeId, d, y, aujourdhui } = useDossier();
  const { enCours, deposer } = useDepot();
  const [ia, setIa] = useState(false);
  const [survol, setSurvol] = useState(false);
  const E = useMemo(() => ecranPieces(d, y, aujourdhui), [d, y, aujourdhui]);

  useEffect(() => {
    let actif = true;
    appel<{ configure: boolean }>(cheminSociete(societeId, '/ia'))
      .then((r) => {
        if (actif) setIa(r.configure);
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [societeId]);

  return (
    <section aria-label="Justificatifs">
      <div className="border-border grid grid-cols-2 border max-[760px]:grid-cols-1">
        <div className="bg-accent text-accent-foreground p-7">
          <div className="font-semibold">Dépenses de l&apos;année avec leur facture</div>
          <div
            className="num text-[clamp(44px,6vw,76px)] font-bold whitespace-nowrap"
            data-testid="part-justifiee"
          >
            {E.pct} %
          </div>
          <div
            className="mt-3 mb-1 h-2.5 bg-black/15"
            role="progressbar"
            aria-label="Dépenses de l'année avec leur facture"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={E.pct}
          >
            <div className="h-full bg-[#0b0b0b]" style={{ width: `${E.pct}%` }} />
          </div>
          <p className="mt-1.5 text-[15px]" data-testid="resume-justificatifs">
            {E.resume}
          </p>
        </div>
        <label
          className={cn(
            'border-border text-muted-foreground m-4 grid cursor-pointer place-content-center justify-items-center gap-1.5 border-2 border-dashed p-7 text-center text-[15px]',
            survol && 'border-foreground bg-muted',
          )}
          onDragEnter={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setSurvol(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setSurvol(false);
            if (e.dataTransfer.files.length) void deposer([...e.dataTransfer.files]);
          }}
        >
          <input
            type="file"
            hidden
            multiple
            data-testid="depot-justificatifs"
            accept={ACCEPTE_JUSTIFICATIFS}
            onChange={(e) => {
              const F = [...(e.target.files ?? [])];
              e.target.value = '';
              if (F.length) void deposer(F);
            }}
          />
          <b className="font-display text-foreground text-xl">
            Dépose tes factures d&apos;achat ici
          </b>
          <span>
            PDF, photos ou factures électroniques XML (UBL, CII, Factur-X), plusieurs à la fois, ou
            clique pour les choisir
          </span>
          <span className="aide mt-2 mb-0" data-testid="etat-lecture">
            {phraseLecture({ serveur: true, ia, enCours })}
          </span>
        </label>
      </div>

      <Card>
        <h3>Ce qui ne concorde pas</h3>
        <ul className="m-0 list-disc pl-5" data-testid="controles">
          {E.controles.length ? (
            E.controles.map((c) => (
              <li key={c.txt} className={c.lvl === 'bad' ? 'alerte' : undefined}>
                <Link href={adresseOnglet(societeId, c.go)} className="text-inherit">
                  {c.txt}
                </Link>
              </li>
            ))
          ) : (
            <li>{textesPieces.toutConcorde}</li>
          )}
        </ul>
      </Card>

      <h3 className="mt-7">Classer les opérations bancaires</h3>
      <Classement />

      <h3 className="mt-7">Dépenses sans facture</h3>
      {E.manquantes.length ? (
        <>
          <Liste
            nom="depenses-sans-facture"
            colonnes={[
              { titre: 'Date' },
              { titre: 'Dépense' },
              { titre: 'Montant', droite: true },
              { titre: '' },
            ]}
            lignes={E.manquantes.map(({ b, classement }) => ({
              cle: b.id,
              cases: [
                frDate(b.date),
                [b.libelle, classement].filter(Boolean).join(' '),
                eur(num(b.montant)),
                '',
              ],
              rendu: [
                undefined,
                <span key="l">
                  {b.libelle}
                  {classement && (
                    <>
                      {' '}
                      <Badge>{classement}</Badge>
                    </>
                  )}
                </span>,
                <b key="m">{eur(num(b.montant))}</b>,
                <Actions key="a">
                  <BoutonFichiers
                    petit
                    accept={ACCEPTE_JUSTIFICATIFS}
                    choisir={(F) => void deposer(F, b.id)}
                    nom={`joindre-${b.id}`}
                  >
                    Joindre la facture
                  </BoutonFichiers>
                </Actions>,
              ],
            }))}
          />
          {E.manquantesCoupees && <p className="aide">{textesPieces.coupees}</p>}
        </>
      ) : (
        <Vide titre={textesPieces.aucuneManquante.titre}>{textesPieces.aucuneManquante.texte}</Vide>
      )}

      <h3 className="mt-7">Factures déposées</h3>
      <FacturesDeposees lignes={E.pieces} ia={ia} />

      <h3 className="mt-7">Factures de vente et encaissements</h3>
      <VentesEtEncaissements />

      <p className="note">
        Rattachement automatique : même montant TTC, paiement entre 7 jours avant et 60 jours après
        la date de la facture, et le nom du fournisseur s&apos;il apparaît dans le libellé bancaire.
        Les salaires, l&apos;URSSAF, les impôts, les frais bancaires et les virements entre tes
        comptes n&apos;ont pas besoin de facture.
      </p>
    </section>
  );
}
