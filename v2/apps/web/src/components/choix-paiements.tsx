'use client';

import {
  type LigneBanque,
  type Nombre,
  type PaiementPropose,
  chercherLignes,
  classementBanque,
  ecartPaiements,
  eur,
  frDate,
  paye,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useDossier } from '@/lib/client/dossier';

/** Au-delà, la liste demande de préciser la recherche. */
const MAXIMUM = 40;

/** « Ces 2 paiements font 100,00 € : il manque 0,03 €. » */
function ditGroupe(
  du: Nombre,
  L: readonly LigneBanque[],
  montant: (b: LigneBanque) => number,
): string {
  const E = ecartPaiements(du, L, montant);
  return `Ces ${L.length} paiements font ${eur(E.total)} : ${
    E.ecart ? E.etiquette.texte.toLowerCase() : 'le compte est bon'
  }.`;
}

/**
 * Choisir le ou les paiements de la banque qui paient quelque chose. Les
 * propositions sont en haut avec leurs raisons, la recherche porte sur tous
 * les paiements, et l'écart avec le montant dû se calcule à chaque case cochée.
 */
export function ChoixPaiements({
  titre,
  du,
  quoi,
  propositions,
  possibles,
  depart,
  retirable = depart.length > 0,
  montant = paye,
  groupe,
  valider,
  autre,
  fermer,
  children,
}: {
  titre: string;
  /** Le montant à payer. */
  du: Nombre;
  /** Ce qui est payé : « Net du bulletin ». */
  quoi: string;
  propositions: readonly PaiementPropose[];
  possibles: readonly LigneBanque[];
  /** Les paiements déjà reliés. */
  depart: readonly string[];
  /** Faux si le lien a été trouvé tout seul : il n'y a rien à retirer. */
  retirable?: boolean;
  /** Le montant compté pour une ligne : ce qui est payé, ou ce qui est reçu pour un encaissement. */
  montant?: (b: LigneBanque) => number;
  /** Des paiements dont le total tombe juste, ou presque : à cocher d'un clic. */
  groupe?: readonly LigneBanque[] | null;
  /** Enregistre le choix ; rend vrai si c'est fait. */
  valider: (ids: string[]) => Promise<boolean>;
  /** Un autre choix que les paiements de la liste ; rend vrai si c'est fait. */
  autre?: { nom: string; faire: () => Promise<boolean> };
  fermer: () => void;
  children?: ReactNode;
}) {
  const { d } = useDossier();
  const [choisis, setChoisis] = useState<ReadonlySet<string>>(() => new Set(depart));
  const [recherche, setRecherche] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const raisons = useMemo(
    () => new Map(propositions.map((p) => [p.b.id, p.raisons])),
    [propositions],
  );
  const coches = useMemo(() => possibles.filter((b) => choisis.has(b.id)), [possibles, choisis]);
  const E = ecartPaiements(du, coches, montant);
  // un paiement coché, il manque quelque chose : ceux qui font exactement le reste
  const complements = useMemo(
    () =>
      coches.length && E.ecart > 0
        ? possibles.filter((b) => !choisis.has(b.id) && Math.abs(montant(b) - E.ecart) < 0.005)
        : [],
    [coches, E.ecart, possibles, choisis, montant],
  );
  const lignes = useMemo(() => {
    if (recherche.trim()) return chercherLignes(possibles, recherche);
    // les paiements cochés restent visibles, puis ceux qui complètent, puis les propositions
    const proposes = propositions.map((p) => p.b);
    const devant = [...coches, ...complements].filter((b) => !proposes.includes(b));
    return [...devant, ...proposes];
  }, [recherche, possibles, propositions, coches, complements]);

  const basculer = (id: string): void =>
    setChoisis((C) => {
      const S = new Set(C);
      if (!S.delete(id)) S.add(id);
      return S;
    });
  const faire = async (action: () => Promise<boolean>): Promise<void> => {
    setEnvoi(true);
    try {
      if (await action()) fermer();
    } finally {
      setEnvoi(false);
    }
  };

  const enregistrer = (ids: string[]): Promise<void> => faire(() => valider(ids));

  return (
    <Fenetre titre={titre} ouverte fermer={fermer}>
      {children}
      <Champ libelle="Chercher un paiement (nom, montant ou date)">
        <Input
          type="search"
          value={recherche}
          placeholder="ex. 1 250,50 ou dupont"
          onChange={(e) => setRecherche(e.target.value)}
        />
      </Champ>
      <p className="aide">
        {recherche.trim()
          ? `${lignes.length} paiement${lignes.length > 1 ? 's' : ''} trouvé${lignes.length > 1 ? 's' : ''}`
          : lignes.length
            ? 'Paiements qui peuvent correspondre. Coche le bon, ou plusieurs.'
            : 'Aucun paiement ne correspond tout seul : cherche-le par son nom, son montant ou sa date.'}
      </p>
      {groupe && !coches.length && !recherche.trim() && (
        <p
          className="bg-muted mt-0 mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md px-3.5 py-2.5"
          data-testid="groupe-propose"
        >
          <span>{ditGroupe(du, groupe, montant)}</span>
          <Button size="sm" onClick={() => setChoisis(new Set(groupe.map((b) => b.id)))}>
            Les cocher
          </Button>
        </p>
      )}
      <ul
        className="border-border m-0 max-h-[42vh] list-none overflow-auto border p-0 empty:hidden"
        data-testid="choix-paiements"
      >
        {lignes.slice(0, MAXIMUM).map((b) => {
          const classement = b.lien ? classementBanque(d, b) : '';
          return (
            <li key={b.id} className="border-border border-b last:border-b-0">
              <label className="hover:bg-muted flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={choisis.has(b.id)}
                  onChange={() => basculer(b.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium break-words">{b.libelle}</span>
                  <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    {frDate(b.date)}
                    {classement && <span>· {classement}</span>}
                    {complements.includes(b) && <Badge variant="ok">complète le total</Badge>}
                    {raisons.get(b.id)?.map((r) => (
                      <Badge key={r} variant="ok">
                        {r}
                      </Badge>
                    ))}
                  </span>
                </span>
                <b className="num whitespace-nowrap">{eur(montant(b))}</b>
              </label>
            </li>
          );
        })}
      </ul>
      {lignes.length > MAXIMUM && (
        <p className="aide">Les {MAXIMUM} premiers seulement : précise ta recherche.</p>
      )}
      <p className="my-3 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="ecart-paiements">
        <span>
          {quoi} : <b className="num">{eur(du)}</b>
        </span>
        <span>
          Coché : <b className="num">{eur(E.total)}</b>
        </span>
        {coches.length > 0 && <Etiquette e={E.etiquette} />}
      </p>
      <BoutonsFenetre
        droite={
          (retirable || autre) && (
            <div className="flex flex-wrap gap-2.5">
              {autre && (
                <Button variant="outline" disabled={envoi} onClick={() => void faire(autre.faire)}>
                  {autre.nom}
                </Button>
              )}
              {retirable && (
                <Button variant="outline" disabled={envoi} onClick={() => void enregistrer([])}>
                  Retirer le lien
                </Button>
              )}
            </div>
          )
        }
      >
        <Button
          disabled={envoi || !coches.length}
          onClick={() => void enregistrer(coches.map((b) => b.id))}
        >
          {E.ecart && coches.length ? 'Relier malgré l’écart' : 'Relier'}
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}
