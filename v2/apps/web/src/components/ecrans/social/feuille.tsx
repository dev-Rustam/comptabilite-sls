'use client';

import {
  type CompteFrais,
  type EnteteFeuille,
  type FabriquePdf,
  RUBRIQUES_FRAIS,
  type ResultatSaisie,
  type RubriqueFrais,
  choixNotes,
  enteteFeuille,
  estTrajet,
  eur,
  feuilleFrais,
  frDate,
  modeleActif,
  noteFraisPdf,
  preciserNote,
  rubriqueFrais,
} from '@compta/engine';
import { useCallback, useMemo, useState } from 'react';
import { ApercuPdf } from '@/components/apercu-pdf';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { enregistrerSous } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { feuillePdf } from '@/lib/client/feuille';
import { useLogo } from '@/lib/client/logo';

/** Les notes cochées à la main, sans suivre un choix tout fait. */
const MAIN = 'main';
/** Un trajet va toujours dans « Déplacement » : ce tableau compte des kilomètres. */
const RUBRIQUES = RUBRIQUES_FRAIS.filter(([cle]) => cle !== 'deplacement');

/** Combien de repas, de nuits… : enregistré quand on quitte le champ. */
function Quantite({
  valeur,
  nom,
  poser,
}: {
  valeur: number;
  nom: string;
  poser: (n: number) => void;
}) {
  const [texte, setTexte] = useState(String(valeur));
  return (
    <Input
      aria-label={`Quantité : ${nom}`}
      inputMode="numeric"
      className="w-14 px-2 py-1 text-right text-sm"
      value={texte}
      onChange={(e) => setTexte(e.target.value)}
      onBlur={() => {
        const n = Math.min(999, Math.max(1, Math.round(Number(texte)) || 1));
        setTexte(String(n));
        if (n !== valeur) poser(n);
      }}
    />
  );
}

/** La feuille de note de frais d'une personne : ce qu'on y met à gauche, le vrai PDF à droite. */
export function FenetreFeuille({ c, fermer }: { c: CompteFrais; fermer: () => void }) {
  const { d, moi, aujourdhui, valider } = useDossier();
  const choix = useMemo(() => choixNotes(c), [c]);
  const [quoi, setQuoi] = useState(choix[0]?.cle ?? 'toutes');
  const [coches, setCoches] = useState<readonly string[]>(choix[0]?.ids ?? []);
  const [entete, setEntete] = useState<EnteteFeuille>(() => enteteFeuille(d, c));
  const modele = useMemo(() => modeleActif(d), [d]);
  const logo = useLogo(modele?.logo?.id ?? '');

  const dessiner = useCallback(
    (nouveau: FabriquePdf) => {
      const r = noteFraisPdf(nouveau, {
        cfg: d.cfg,
        feuille: feuilleFrais(c, coches, entete, aujourdhui),
        modele,
        logo,
      });
      if (!r.ok) throw new Error(r.erreur);
      return r;
    },
    [d.cfg, c, coches, entete, aujourdhui, modele, logo],
  );
  const telecharger = async (): Promise<void> => {
    const r = dessiner(await feuillePdf());
    enregistrerSous(r.nom, new Blob([r.pdf.output('arraybuffer')], { type: 'application/pdf' }));
  };
  const enregistrer = (r: ResultatSaisie): void => void valider(r);
  const champ = (cle: keyof EnteteFeuille) => ({
    value: entete[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setEntete((x) => ({ ...x, [cle]: e.target.value })),
  });

  return (
    <Fenetre titre={`Note de frais · ${c.personne.nom}`} ouverte fermer={fermer} large>
      <div className="grid gap-x-7 gap-y-5 min-[860px]:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <div className="min-w-0">
          <Champ libelle="Quelles dépenses ?">
            <Select
              value={quoi}
              onChange={(e) => {
                setQuoi(e.target.value);
                setCoches(choix.find((x) => x.cle === e.target.value)?.ids ?? []);
              }}
            >
              {choix.map((x) => (
                <option key={x.cle} value={x.cle}>
                  {x.texte} ({x.ids.length})
                </option>
              ))}
              {quoi === MAIN && <option value={MAIN}>Choisies à la main ({coches.length})</option>}
            </Select>
          </Champ>
          <ul
            className="border-border mt-0 mb-5 max-h-[300px] list-none overflow-auto border p-0"
            data-testid="notes-feuille"
            tabIndex={0}
            aria-label="Dépenses de la feuille"
          >
            {c.notes.map(({ a, ttc }) => {
              const nom = [a.fournisseur, a.libelle].filter(Boolean).join(' · ') || 'Sans nom';
              const trajet = estTrajet(a);
              return (
                <li
                  key={a.id}
                  className="border-border flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 text-sm last:border-b-0"
                >
                  <label className="m-0 flex min-w-[170px] flex-1 items-start gap-2.5 font-normal">
                    <Checkbox
                      className="mt-0.5"
                      checked={coches.includes(a.id)}
                      onChange={(e) => {
                        setQuoi(MAIN);
                        setCoches((L) =>
                          e.target.checked ? [...L, a.id] : L.filter((x) => x !== a.id),
                        );
                      }}
                    />
                    <span className="min-w-0 break-words">
                      {nom}
                      <span className="text-muted-foreground block text-[13px]">
                        {frDate(a.date)} · <span className="num">{eur(ttc)}</span>
                      </span>
                    </span>
                  </label>
                  {trajet ? (
                    <span className="text-muted-foreground">Déplacement</span>
                  ) : (
                    <span className="flex items-center gap-1.5">
                      <Select
                        aria-label={`Tableau : ${nom}`}
                        className="w-auto px-2 py-1 text-sm"
                        disabled={moi.lecture}
                        value={rubriqueFrais(a)}
                        onChange={(e) =>
                          enregistrer(
                            preciserNote(a, { rubrique: e.target.value as RubriqueFrais }),
                          )
                        }
                      >
                        {RUBRIQUES.map(([cle, titre]) => (
                          <option key={cle} value={cle}>
                            {titre}
                          </option>
                        ))}
                      </Select>
                      {!moi.lecture && (
                        <Quantite
                          nom={nom}
                          valeur={Number(a.detailFrais?.quantite) || 1}
                          poser={(quantite) => enregistrer(preciserNote(a, { quantite }))}
                        />
                      )}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <Grille colonnes={2}>
            <Champ libelle="Poste">
              <Input {...champ('poste')} />
            </Champ>
            <Champ libelle="Véhicule">
              <Input {...champ('vehicule')} />
            </Champ>
            <Champ libelle="Départ">
              <Input type="datetime-local" {...champ('depart')} />
            </Champ>
            <Champ libelle="Retour">
              <Input type="datetime-local" {...champ('retour')} />
            </Champ>
          </Grille>
          <Champ libelle="Objet du déplacement">
            <Input placeholder="ex. salon professionnel" {...champ('objet')} />
          </Champ>
          <p className="aide">
            Un champ vide n’est pas imprimé. Le logo et la couleur viennent de Ventes › Modèle de
            facture.
          </p>
          <BoutonsFenetre>
            <Button disabled={!coches.length} onClick={() => void telecharger()}>
              Télécharger le PDF
            </Button>
            <Button variant="outline" onClick={fermer}>
              Fermer
            </Button>
          </BoutonsFenetre>
        </div>
        <div className="min-w-0">
          {coches.length ? (
            <ApercuPdf testid="apercu-feuille" dessiner={dessiner} />
          ) : (
            <p className="aide">Coche au moins une dépense pour voir la feuille.</p>
          )}
        </div>
      </div>
    </Fenetre>
  );
}
