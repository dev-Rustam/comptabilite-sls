'use client';

import {
  type LigneEcranBanque,
  aucuneLigneBancaire,
  delierBanque,
  ecranBanque,
  eur,
  frDate,
  linkBank,
  messagesBanque,
  validerPropositions,
} from '@compta/engine';
import { useMemo, useRef, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { LibelleBanque } from '@/components/ecrans/banque';
import { Liste } from '@/components/liste';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';

/**
 * Classement des opérations bancaires (seconde moitié de `renderBank` en v1) :
 * chaque ligne se range dans un compte du plan 2026, ou sur la facture ou
 * l'achat du même montant. Les propositions se valident une à une (« OK ») ou
 * toutes ensemble.
 */
export function Classement() {
  const { d, y, q, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const E = useMemo(() => ecranBanque(d, y, q), [d, y, q]);
  /** Ce qui est tapé dans la recherche de compte de chaque ligne. */
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  /** Ce qui est choisi dans la liste des factures et achats de chaque ligne. */
  const [listes, setListes] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState(false);
  const occupees = useRef(new Set<string>());

  if (!E.lignes.length) {
    const vide = aucuneLigneBancaire(q);
    return <Vide titre={vide.titre}>{vide.texte}</Vide>;
  }

  const compte = (l: LigneEcranBanque): string => saisies[l.b.id] ?? l.propose;
  const liste = (l: LigneEcranBanque): string =>
    listes[l.b.id] ?? (l.propositionListe ? (E.sug[l.b.id] ?? '') : '');
  /** Ce que l'écran montre pour une ligne : la liste d'abord, sinon le compte (`pickOf` de la v1). */
  const affiche = (id: string): string => {
    const l = E.lignes.find((x) => x.b.id === id);
    return l ? liste(l) || compte(l) : '';
  };

  const classer = async (id: string, val: string): Promise<void> => {
    if (occupees.current.has(id)) return;
    occupees.current.add(id);
    try {
      await valider(linkBank(d, id, val));
    } finally {
      occupees.current.delete(id);
    }
  };

  const validerTout = async (): Promise<void> => {
    const R = validerPropositions(d, E.sug, affiche);
    setValidation(true);
    try {
      if (await enregistrer(R.modifications)) dire(R.message);
    } finally {
      setValidation(false);
    }
  };

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="aide m-0" data-testid="phrase-classement">
          {E.phraseClassement}
        </div>
        {E.boutonValider && (
          <Button disabled={validation} onClick={() => void validerTout()}>
            {validation ? 'Validation…' : E.boutonValider}
          </Button>
        )}
      </div>
      <Liste
        nom="classement"
        colonnes={[
          { titre: 'Date' },
          { titre: 'Libellé' },
          { titre: 'Montant', droite: true },
          { titre: 'Compte' },
        ]}
        lignes={E.lignes.map((l) => {
          const { b, m, voir, classement, candidats, suggestion } = l;
          return {
            cle: b.id,
            cases: [frDate(b.date), b.libelle, eur(m), classement ?? compte(l)],
            rendu: [
              undefined,
              <LibelleBanque key="l" libelle={b.libelle} voir={voir} />,
              <span key="m" className={m < 0 ? undefined : 'font-semibold'}>
                {eur(m)}
              </span>,
              classement ? (
                <span key="c" className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="ok">{classement}</Badge>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void enregistrer(delierBanque(b))}
                  >
                    Changer
                  </Button>
                </span>
              ) : (
                <div key="c" className="flex flex-wrap items-center justify-end gap-1.5">
                  {candidats.length > 0 && (
                    <Select
                      aria-label={`Facture ou achat pour ${b.libelle ?? ''}`}
                      className="m-0 w-auto max-w-full"
                      value={liste(l)}
                      onChange={(e) => {
                        const v = e.target.value;
                        setListes((L) => ({ ...L, [b.id]: v }));
                        if (v) void classer(b.id, v);
                      }}
                    >
                      <option value="">{messagesBanque.choisir}</option>
                      {candidats.map((c) => (
                        <option key={c.type + c.id} value={c.type + '|' + c.id}>
                          {c.lab}
                        </option>
                      ))}
                    </Select>
                  )}
                  <ChoixCompte
                    libelle={`Compte pour ${b.libelle ?? ''}`}
                    valeur={compte(l)}
                    propose={!!suggestion && !l.propositionListe}
                    changer={(v) => setSaisies((S) => ({ ...S, [b.id]: v }))}
                    valider={(v) => void classer(b.id, v)}
                  />
                  {suggestion && (
                    <>
                      <Button size="sm" onClick={() => void classer(b.id, affiche(b.id))}>
                        OK
                      </Button>
                      <Badge>{suggestion.why}</Badge>
                    </>
                  )}
                </div>
              ),
            ],
          };
        })}
      />
      <p className="note">{messagesBanque.aide}</p>
    </>
  );
}
