'use client';

import {
  AUCUN_PRODUIT,
  type Produit,
  ecranStock,
  enregistrerProduit,
  eur,
  num,
  supprimer,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonSupprimer, Grille } from '@/components/outils';
import { Tuiles } from '@/components/phrase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { enTexte } from '@/lib/client/saisie';


/** Fiche d'un produit (`prodForm` de la v1). */
function FormulaireProduit({ produit, fermer }: { produit: Produit | null; fermer: () => void }) {
  const { valider, enregistrer } = useDossier();
  const dire = useMessage();
  const [s, setS] = useState({
    nom: enTexte(produit?.nom),
    ref: enTexte(produit?.ref),
    prixVente: enTexte(produit?.prixVente),
    seuil: enTexte(produit?.seuil),
    stockInit: enTexte(produit?.stockInit),
    coutInit: enTexte(produit?.coutInit),
  });
  const champ = (cle: keyof typeof s) => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });

  return (
    <Fenetre titre={produit ? 'Modifier le produit' : 'Nouveau produit'} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void valider(enregistrerProduit(produit, s)).then((ok) => ok && fermer());
        }}
      >
        <Grille>
          <Champ libelle="Nom">
            <Input required placeholder="ex. Sprinkler K80 pendant" {...champ('nom')} />
          </Champ>
          <Champ libelle="Référence">
            <Input {...champ('ref')} />
          </Champ>
          <Champ libelle="Prix de vente HT (€)">
            <Input inputMode="decimal" {...champ('prixVente')} />
          </Champ>
          <Champ libelle="Alerte quand le stock descend à">
            <Input inputMode="numeric" {...champ('seuil')} />
          </Champ>
          <Champ libelle="Stock de départ (quantité)">
            <Input inputMode="decimal" {...champ('stockInit')} />
          </Champ>
          <Champ libelle="Coût unitaire du stock de départ (€)">
            <Input inputMode="decimal" {...champ('coutInit')} />
          </Champ>
        </Grille>
        <BoutonsFenetre
          droite={
            produit && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('produits', produit.id)])) {
                    dire('Produit supprimé');
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit">{produit ? 'Enregistrer' : 'Créer'}</Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Onglet Stock : quantités, coût moyen (douane comprise), valeur et marge par produit. */
export function EcranStock() {
  const { d } = useDossier();
  const [ouvert, setOuvert] = useState<{ produit: Produit | null } | null>(null);
  const E = useMemo(() => ecranStock(d), [d]);

  return (
    <section aria-label="Stock">
      <BarreTitre titre="Stock et marges">
        <Button onClick={() => setOuvert({ produit: null })}>Nouveau produit</Button>
      </BarreTitre>
      <p className="aide">
        Les entrées viennent de tes achats (indique les produits reçus dans l&apos;achat), les
        sorties de tes factures (tape le nom du produit dans la ligne). Le coût moyen comprend les
        droits de douane.
      </p>
      {E.lignes.length === 0 ? (
        <Vide titre={AUCUN_PRODUIT.titre}>{AUCUN_PRODUIT.texte}</Vide>
      ) : (
        <>
          <div className="mb-4">
            <Tuiles
              haut
              tuiles={[
                { libelle: 'Valeur du stock', valeur: eur(E.valeur) },
                {
                  libelle: 'Marge sur produits vendus',
                  valeur: eur(E.marge),
                  note: 'depuis le début',
                },
                { libelle: 'Produits à recommander', valeur: E.aRecommander },
              ]}
            />
          </div>
          <Liste
            nom="stock"
            colonnes={[
              { titre: 'Produit' },
              { titre: 'En stock', droite: true },
              { titre: 'Coût moyen', droite: true },
              { titre: 'Valeur', droite: true },
              { titre: 'Prix de vente HT', droite: true },
              { titre: 'Vendus', droite: true },
              { titre: 'Marge', droite: true },
              { titre: 'Marge %', droite: true },
              { titre: '' },
            ]}
            lignes={E.lignes.map(({ m, low, pc }) => ({
              cle: m.p.id,
              cases: [
                `${m.p.nom ?? ''} ${m.p.ref ?? ''}`,
                String(m.stock) + (low ? ' · à recommander' : ''),
                eur(m.cump),
                eur(m.val),
                eur(num(m.p.prixVente)),
                String(m.qout),
                eur(m.marge),
                pc === null ? '—' : pc + ' %',
                '',
              ],
              tri: [undefined, String(m.stock)],
              rendu: [
                <>
                  <b>{m.p.nom}</b>
                  {m.p.ref && <div className="text-muted-foreground text-[13px]">{m.p.ref}</div>}
                </>,
                low ? <Badge variant="no">{m.stock} · à recommander</Badge> : undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                <Actions key="a">
                  <Button variant="outline" size="sm" onClick={() => setOuvert({ produit: m.p })}>
                    Modifier
                  </Button>
                </Actions>,
              ],
            }))}
          />
        </>
      )}
      {ouvert && (
        <FormulaireProduit
          key={ouvert.produit?.id ?? 'nouveau'}
          produit={ouvert.produit}
          fermer={() => setOuvert(null)}
        />
      )}
    </section>
  );
}
