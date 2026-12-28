'use client';

import {
  aucuneEcritureFinAnnee,
  champsEcriture,
  ecranFinAnnee,
  enregistrerEcriture,
  eur,
  ficheEcriture,
  frDate,
  messagesFinAnnee,
  reprendreFacture,
  supprimer,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { Liste } from '@/components/liste';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions, LigneTotal, Td } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';

/** Une écriture de fin d'année à saisir (`odForm` de la v1). */
function FicheEcriture({ id, fermer }: { id: string | null; fermer: () => void }) {
  const { d, y, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const [fiche] = useState(() => ficheEcriture(d, id, y));
  const [saisie, setSaisie] = useState(() => ({
    type: fiche.type,
    ref: fiche.ref,
    pct: fiche.pct,
    libelle: fiche.libelle,
    montant: fiche.montant,
    tva: fiche.tva,
    compte: fiche.compte,
    taux: fiche.taux,
  }));
  const [envoi, setEnvoi] = useState(false);
  const ecriture = id ? d.odinv.find((x) => x.id === id) : undefined;
  const C = champsEcriture(saisie.type);

  /** La facture ou le risque change : le montant (et le libellé, s'il est vide) suivent. */
  const reprendre = (suite: { ref?: string; pct?: string }): void =>
    setSaisie((s) => {
      const n = { ...s, ...suite };
      const f = d.factures.find((x) => x.id === n.ref);
      return { ...n, ...reprendreFacture(f, n.type, n.pct, n.libelle) };
    });

  return (
    <Fenetre titre={fiche.titre} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          void valider(enregistrerEcriture(d, ecriture, fiche.annee, saisie))
            .then((ok) => {
              if (ok) fermer();
            })
            .finally(() => setEnvoi(false));
        }}
      >
        <Champ libelle="Type">
          <Select
            value={saisie.type}
            onChange={(e) => {
              const type = e.target.value;
              const defaut = champsEcriture(type).compteParDefaut;
              setSaisie((s) => ({ ...s, type, compte: s.compte || defaut }));
            }}
          >
            {fiche.types.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Champ>
        <p className="aide">{C.aide}</p>
        {C.facture && (
          <>
            <Champ libelle="Facture client concernée">
              <Select value={saisie.ref} onChange={(e) => reprendre({ ref: e.target.value })}>
                <option value="">—</option>
                {fiche.factures.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.texte}
                  </option>
                ))}
              </Select>
            </Champ>
            {C.pourcentage && (
              <Champ libelle="Risque de perte (%)">
                <Input
                  inputMode="decimal"
                  placeholder="Ex. : 50"
                  value={saisie.pct}
                  onChange={(e) => reprendre({ pct: e.target.value })}
                />
              </Champ>
            )}
          </>
        )}
        <Champ libelle="Libellé">
          <Input
            value={saisie.libelle}
            onChange={(e) => setSaisie((s) => ({ ...s, libelle: e.target.value }))}
          />
        </Champ>
        <Grille colonnes={2}>
          <Champ libelle={C.libelleMontant.trim()}>
            <Input
              inputMode="decimal"
              required
              value={saisie.montant}
              onChange={(e) => setSaisie((s) => ({ ...s, montant: e.target.value }))}
            />
          </Champ>
          {C.tva && (
            <Champ libelle="TVA">
              <Input
                inputMode="decimal"
                value={saisie.tva}
                onChange={(e) => setSaisie((s) => ({ ...s, tva: e.target.value }))}
              />
            </Champ>
          )}
          {C.compte && (
            <Champ libelle="Compte de charge ou de produit">
              <ChoixCompte
                libelle="Compte de charge ou de produit"
                exemple="Ex. : 6226 · Honoraires"
                className="mt-1 w-full min-w-0"
                valeur={saisie.compte}
                changer={(compte) => setSaisie((s) => ({ ...s, compte }))}
              />
            </Champ>
          )}
          {C.taux && (
            <Champ libelle="Taux des charges sociales (%)">
              <Input
                inputMode="decimal"
                value={saisie.taux}
                onChange={(e) => setSaisie((s) => ({ ...s, taux: e.target.value }))}
              />
            </Champ>
          )}
        </Grille>
        <BoutonsFenetre
          droite={
            ecriture && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('odinv', ecriture.id)])) {
                    dire(messagesFinAnnee.ecritureSupprimee);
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

/** Écritures de fin d'année : celles saisies, puis le journal des opérations diverses. */
export function FinAnnee() {
  const { moi, d, y } = useDossier();
  const [ouverte, setOuverte] = useState<{ id: string | null } | null>(null);
  const E = useMemo(() => ecranFinAnnee(d, y), [d, y]);

  return (
    <Card data-testid="fin-annee">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0">Écritures de fin d&apos;année (opérations diverses)</h3>
        {!moi.lecture && (
          <Button onClick={() => setOuverte({ id: null })}>Ajouter une écriture</Button>
        )}
      </div>
      <p className="aide">{E.aide}</p>
      {E.saisies.length > 0 && (
        <Liste
          nom="ecritures-saisies"
          colonnes={[
            { titre: 'Écriture saisie' },
            { titre: 'Type' },
            { titre: 'Montant', droite: true },
            { titre: '' },
          ]}
          lignes={E.saisies.map((s) => ({
            cle: s.o.id,
            cases: [s.libelle, s.type, eur(s.montant), ''],
            rendu: [
              <b key="l">{s.libelle}</b>,
              undefined,
              undefined,
              <Actions key="a">
                {!moi.lecture && (
                  <Button size="sm" variant="outline" onClick={() => setOuverte({ id: s.o.id })}>
                    Modifier
                  </Button>
                )}
              </Actions>,
            ],
          }))}
        />
      )}
      <h4 className="mt-[18px] mb-1.5 font-semibold">{E.titreJournal}</h4>
      {E.journal.length ? (
        <Liste
          nom="journal-od"
          empile={false}
          colonnes={[
            { titre: 'Date' },
            { titre: 'Pièce' },
            { titre: 'Compte' },
            { titre: 'Libellé' },
            { titre: 'Débit', droite: true },
            { titre: 'Crédit', droite: true },
          ]}
          lignes={E.journal.map((e, i) => ({
            cle: String(i),
            cases: [frDate(e.d), e.p, e.c, e.l, e.de ? eur(e.de) : '', e.cr ? eur(e.cr) : ''],
            tri: [e.d],
          }))}
          pied={
            <LigneTotal>
              <Td colSpan={4}>Total</Td>
              <Td droite>{eur(E.debit)}</Td>
              <Td droite>{eur(E.credit)}</Td>
            </LigneTotal>
          }
        />
      ) : (
        <p className="aide">{aucuneEcritureFinAnnee(y)}</p>
      )}
      {ouverte && (
        <FicheEcriture key={ouverte.id ?? ''} id={ouverte.id} fermer={() => setOuverte(null)} />
      )}
    </Card>
  );
}
