'use client';

import {
  AUCUNE_IMMO,
  type Immobilisation,
  apporteurDe,
  associesAvecCle,
  dureeProposee,
  ecranImmos,
  enregistrerFicheImmo,
  eur,
  ficheImmo,
  messagesFinAnnee,
  nomAssocie,
  num,
  planImmo,
  supprimerImmo,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Actions, LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';

/** Fiche d'une immobilisation (`immoForm` de la v1), neuve, existante ou créée depuis un paiement. */
function FicheImmo({
  id,
  bankId,
  fermer,
}: {
  id: string | null;
  bankId: string | null;
  fermer: () => void;
}) {
  const { d, aujourdhui, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const [fiche] = useState(() => ficheImmo(d, id, bankId, aujourdhui));
  const [saisie, setSaisie] = useState(() => ({
    libelle: fiche.libelle,
    compte: fiche.compte,
    valeur: fiche.valeur,
    dateAcq: fiche.dateAcq,
    dateService: fiche.dateService,
    duree: fiche.duree,
    mode: fiche.mode,
    horsBanque: fiche.horsBanque,
    tva: fiche.tva,
    sortieDate: fiche.sortieDate,
    sortiePrix: fiche.sortiePrix,
  }));
  const [aide, setAide] = useState(fiche.aide);
  const [envoi, setEnvoi] = useState(false);
  const immo = id ? d.immos.find((x) => x.id === id) : undefined;
  const [apporteur, setApporteur] = useState(immo?.apporteur ?? '');
  const associes = associesAvecCle(d);
  // un bien payé par la banque de la société n'a pas été apporté
  const apportable = !fiche.bankId && (associes.length > 0 || !!apporteur);
  const champ = (
    k:
      | 'libelle'
      | 'valeur'
      | 'dateAcq'
      | 'dateService'
      | 'duree'
      | 'tva'
      | 'sortieDate'
      | 'sortiePrix',
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });

  return (
    <Fenetre titre={fiche.titre} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          void valider(enregistrerFicheImmo(d, immo, saisie, fiche.bankId, apporteur))
            .then((ok) => {
              if (ok) fermer();
            })
            .finally(() => setEnvoi(false));
        }}
      >
        <Champ libelle="Désignation">
          <Input
            required
            placeholder="Ex. : ordinateur portable, chariot élévateur…"
            {...champ('libelle')}
          />
        </Champ>
        <Grille colonnes={2}>
          <Champ libelle="Compte">
            <Select
              value={saisie.compte}
              onChange={(e) => {
                const compte = e.target.value;
                const P = dureeProposee(compte);
                setAide(P.aide);
                // une fiche neuve prend la durée d'usage du compte choisi
                setSaisie((s) => ({ ...s, compte, duree: fiche.nouveau ? P.duree : s.duree }));
              }}
            >
              {fiche.comptes.map(([c, l]) => (
                <option key={c} value={c}>
                  {c} · {l}
                </option>
              ))}
            </Select>
          </Champ>
          <Champ libelle={apporteur ? "Valeur d'apport" : "Valeur d'achat HT"}>
            <Input inputMode="decimal" required {...champ('valeur')} />
          </Champ>
          <Champ libelle={apporteur ? "Date de l'apport" : "Date d'achat"}>
            <Input type="date" required {...champ('dateAcq')} />
          </Champ>
          <Champ libelle="Date de mise en service">
            <Input type="date" {...champ('dateService')} />
          </Champ>
          <Champ libelle="Durée d'amortissement (années)">
            <Input inputMode="numeric" {...champ('duree')} />
          </Champ>
          <Champ libelle="Mode">
            <Select
              value={saisie.mode}
              onChange={(e) => setSaisie((s) => ({ ...s, mode: e.target.value }))}
            >
              <option value="lineaire">Linéaire</option>
              <option value="degressif">Dégressif (biens neufs éligibles)</option>
            </Select>
          </Champ>
        </Grille>
        {apportable && (
          <Champ libelle="Apporté par un associé, pour former le capital">
            <Select value={apporteur} onChange={(e) => setApporteur(e.target.value)}>
              <option value="">Non, la société l&apos;a acheté</option>
              {associes.map((a) => (
                <option key={a.cle} value={a.cle}>
                  {nomAssocie(a) || 'Sans nom'}
                </option>
              ))}
              {immo?.apporteur && !associes.some((a) => a.cle === immo.apporteur) && (
                <option value={immo.apporteur}>Un ancien associé</option>
              )}
            </Select>
          </Champ>
        )}
        {apporteur ? (
          <p className="aide">
            Rien à payer et rien à chercher en banque : sa valeur est celle écrite dans les statuts.
          </p>
        ) : (
          <>
            <ChampCase className="mb-3.5">
              <Checkbox
                checked={saisie.horsBanque}
                onChange={(e) => setSaisie((s) => ({ ...s, horsBanque: e.target.checked }))}
              />
              Achat à comptabiliser ici (payé hors banque ou à crédit). Décoche si le paiement est
              déjà classé en immobilisation dans Justificatifs.
            </ChampCase>
            <Grille colonnes={2}>
              <Champ libelle="TVA sur l'achat">
                <Input inputMode="decimal" {...champ('tva')} />
              </Champ>
            </Grille>
          </>
        )}
        <details className="mb-3.5" open={!!fiche.sortieDate}>
          <summary className="cursor-pointer font-medium">Vente ou mise au rebut</summary>
          <Grille colonnes={2} className="mt-2.5">
            <Champ libelle="Date de sortie">
              <Input type="date" {...champ('sortieDate')} />
            </Champ>
            <Champ libelle="Prix de vente HT (0 si mis au rebut)">
              <Input inputMode="decimal" {...champ('sortiePrix')} />
            </Champ>
          </Grille>
        </details>
        <p className="aide">{aide}</p>
        <BoutonsFenetre
          droite={
            immo && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer(supprimerImmo(d, immo.id))) {
                    dire(messagesFinAnnee.immoSupprimee);
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            Enregistrer
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Le plan d'amortissement d'un bien, exercice par exercice. */
function PlanImmo({ immo, fermer }: { immo: Immobilisation; fermer: () => void }) {
  const { y } = useDossier();
  const P = planImmo(immo, y);
  return (
    <Fenetre titre={P.titre} ouverte fermer={fermer}>
      <p className="aide">{P.resume}</p>
      {P.lignes.length > 0 && (
        <Table data-testid="plan-amortissement">
          <thead>
            <tr>
              <Th>Exercice</Th>
              <Th droite>Base</Th>
              <Th droite>Dotation</Th>
              <Th droite>Cumul</Th>
              <Th droite>Valeur nette</Th>
            </tr>
          </thead>
          <tbody>
            {P.lignes.map((r) => {
              const Ligne = r.enCours ? LigneTotal : 'tr';
              return (
                <Ligne key={r.y}>
                  <Td>{r.y}</Td>
                  <Td droite>{eur(r.base)}</Td>
                  <Td droite>{eur(r.dot)}</Td>
                  <Td droite>{eur(r.cum)}</Td>
                  <Td droite>{eur(r.vnc)}</Td>
                </Ligne>
              );
            })}
          </tbody>
        </Table>
      )}
      <Button className="mt-3" onClick={fermer}>
        Fermer
      </Button>
    </Fenetre>
  );
}

type Ouverte =
  | { type: 'fiche'; id: string | null; bankId: string | null }
  | { type: 'plan'; immo: Immobilisation }
  | null;

/** Immobilisations et amortissements de l'année. */
export function Immobilisations() {
  const { moi, d, y } = useDossier();
  const telecharger = useTelechargement();
  const [ouverte, setOuverte] = useState<Ouverte>(null);
  const E = useMemo(() => ecranImmos(d, y), [d, y]);
  const fermer = (): void => setOuverte(null);

  return (
    <Card data-testid="immobilisations">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0">Immobilisations et amortissements</h3>
        <div className="flex flex-wrap gap-2.5">
          {!moi.lecture && (
            <Button onClick={() => setOuverte({ type: 'fiche', id: null, bankId: null })}>
              Ajouter une immobilisation
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() =>
              void telecharger(
                `/exports/immos?format=pdf&annee=${y}`,
                `immobilisations-amortissements-${y}.pdf`,
              )
            }
          >
            Tableau d&apos;amortissement (PDF)
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              void telecharger(
                `/exports/immos?format=csv&annee=${y}`,
                `immobilisations-amortissements-${y}.csv`,
              )
            }
          >
            CSV
          </Button>
        </div>
      </div>
      {E.alerteTva && <p className="aide alerte">{E.alerteTva}</p>}
      {E.alerteFiches && (
        <p className="aide alerte" data-testid="immos-sans-fiche">
          {E.alerteFiches.debut}
          {E.alerteFiches.liens.map((l, i) => (
            <span key={l.bankId}>
              {i > 0 && ' · '}
              {moi.lecture ? (
                l.texte
              ) : (
                <button
                  type="button"
                  className="cursor-pointer underline"
                  onClick={() => setOuverte({ type: 'fiche', id: null, bankId: l.bankId })}
                >
                  {l.texte}
                </button>
              )}
            </span>
          ))}
          {E.alerteFiches.fin}
        </p>
      )}
      {E.lignes.length ? (
        <Liste
          nom="immobilisations"
          colonnes={[
            { titre: 'Immobilisation' },
            { titre: 'Compte' },
            { titre: 'Mise en service' },
            { titre: 'Valeur HT', droite: true },
            { titre: 'Durée' },
            { titre: `Dotation ${y}`, droite: true },
            { titre: 'Amort. cumulés', droite: true },
            { titre: 'Valeur nette', droite: true },
            { titre: '' },
          ]}
          lignes={E.lignes.map((l) => ({
            cle: l.im.id,
            cases: [
              [l.im.libelle, l.cedee].filter(Boolean).join(' '),
              l.im.compte ?? '',
              l.service,
              eur(num(l.im.valeur)),
              l.duree,
              eur(l.dot),
              eur(l.cum),
              eur(l.vnc),
              '',
            ],
            tri: [undefined, undefined, l.im.dateService || l.im.dateAcq],
            rendu: [
              <span key="l">
                <b>{l.im.libelle}</b>
                {[l.cedee, l.im.apporteur && `apporté par ${apporteurDe(d, l.im)}`]
                  .filter(Boolean)
                  .map((texte) => (
                    <span key={texte}>
                      {' '}
                      <Badge>{texte}</Badge>
                    </span>
                  ))}
              </span>,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              <Actions key="a">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOuverte({ type: 'plan', immo: l.im })}
                >
                  Plan
                </Button>
                {!moi.lecture && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOuverte({ type: 'fiche', id: l.im.id, bankId: null })}
                  >
                    Modifier
                  </Button>
                )}
              </Actions>,
            ],
          }))}
          pied={
            <LigneTotal>
              <Td>Total</Td>
              <Td />
              <Td />
              <Td droite titre="Valeur HT">
                {eur(E.total.v)}
              </Td>
              <Td />
              <Td droite titre={`Dotation ${y}`}>
                {eur(E.total.d)}
              </Td>
              <Td droite titre="Amort. cumulés">
                {eur(E.total.c)}
              </Td>
              <Td droite titre="Valeur nette">
                {eur(E.total.n)}
              </Td>
              <Td />
            </LigneTotal>
          }
        />
      ) : (
        <Vide titre={AUCUNE_IMMO.titre}>{AUCUNE_IMMO.texte}</Vide>
      )}
      {ouverte?.type === 'fiche' && (
        <FicheImmo
          key={(ouverte.id ?? '') + '|' + (ouverte.bankId ?? '')}
          id={ouverte.id}
          bankId={ouverte.bankId}
          fermer={fermer}
        />
      )}
      {ouverte?.type === 'plan' && <PlanImmo immo={ouverte.immo} fermer={fermer} />}
    </Card>
  );
}
