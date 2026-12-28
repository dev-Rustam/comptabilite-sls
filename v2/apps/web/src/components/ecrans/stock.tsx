'use client';

import {
  AUCUN_PRODUIT,
  type Produit,
  ecranStock,
  enregistrerProduit,
  eur,
  frDate,
  historiqueProduit,
  num,
  supprimer,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArticlesAVerifier, VentesDejaParties } from '@/components/articles/a-verifier';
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
import { adressePage } from '@/lib/types';

const quantite = (n: number): string => String(n).replace('.', ',');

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

/** La page d'un produit : ce qui est entré, ce qui a été vendu, et la marge. */
function DetailProduit({ id }: { id: string }) {
  const { societeId, d, moi } = useDossier();
  const [modifie, setModifie] = useState(false);
  const H = useMemo(() => historiqueProduit(d, id), [d, id]);
  const retour = adressePage(societeId, 'stock');
  const lien = (
    <p className="mt-0 mb-3">
      <Link href={retour}>← Tout le stock</Link>
    </p>
  );
  if (!H) {
    return (
      <>
        {lien}
        <Vide titre="Produit introuvable">Il a peut-être été supprimé.</Vide>
      </>
    );
  }
  const { m } = H;
  return (
    <section aria-label="Produit">
      {lien}
      <BarreTitre titre={m.p.nom || 'Produit'} sousTitre={m.p.ref ? `Réf. ${m.p.ref}` : undefined}>
        {!moi.lecture && (
          <Button variant="outline" onClick={() => setModifie(true)}>
            Modifier
          </Button>
        )}
      </BarreTitre>
      <div className="mb-5">
        <Tuiles
          haut
          tuiles={[
            { libelle: 'En stock', valeur: quantite(m.stock), note: `${eur(m.val)} au coût moyen` },
            { libelle: 'Coût moyen', valeur: m.cump ? eur(m.cump) : 'à renseigner' },
            { libelle: 'Vendus', valeur: quantite(H.vendus), note: `${eur(H.ca)} HT` },
            { libelle: 'Marge', valeur: H.marge === null ? 'à calculer' : eur(H.marge) },
          ]}
        />
      </div>
      {H.vendus > 0 && H.marge === null && (
        <p className="alerte">
          Le coût d&apos;achat manque : la marge ne peut pas être calculée. Ajoute la facture
          d&apos;achat, ou tape le coût d&apos;une unité avec « Modifier ».
        </p>
      )}
      <h3>Ventes</h3>
      {H.ventes.length === 0 ? (
        <p className="aide">Aucune vente de ce produit.</p>
      ) : (
        <Liste
          nom="ventes-produit"
          colonnes={[
            { titre: 'Date' },
            { titre: 'Facture' },
            { titre: 'Client' },
            { titre: 'Qté', droite: true },
            { titre: 'Prix unitaire HT', droite: true },
            { titre: 'Total HT', droite: true },
            { titre: 'Marge', droite: true },
            { titre: 'Stock' },
          ]}
          lignes={H.ventes.map((v, i) => ({
            cle: `${v.f.id}-${i}`,
            cases: [
              frDate(v.f.date),
              v.f.numero || 'Sans numéro',
              v.f.client ?? '',
              quantite(v.qte),
              eur(v.pu),
              eur(v.ca),
              v.marge === null ? 'coût à renseigner' : eur(v.marge),
              v.dejaVendu ? 'déjà vendu' : 'sorti du stock',
            ],
            rendu: [
              undefined,
              <Link key="f" href={adressePage(societeId, 'ventes', 'facture', v.f.id)}>
                {v.f.numero || 'Sans numéro'}
              </Link>,
            ],
          }))}
        />
      )}
      <h3 className="mt-6">Entrées</h3>
      {H.entrees.length === 0 ? (
        <p className="aide">
          Aucun achat de ce produit
          {num(m.p.stockInit)
            ? ` : stock de départ de ${quantite(num(m.p.stockInit))}, à ${eur(num(m.p.coutInit))} l'unité.`
            : '.'}
        </p>
      ) : (
        <Liste
          nom="entrees-produit"
          colonnes={[
            { titre: 'Date' },
            { titre: 'Fournisseur' },
            { titre: 'Qté', droite: true },
            { titre: 'Coût unitaire', droite: true },
            { titre: 'Coût total', droite: true },
          ]}
          lignes={H.entrees.map((e, i) => ({
            cle: `${e.a.id}-${i}`,
            cases: [
              frDate(e.a.date),
              e.a.fournisseur || 'Sans fournisseur',
              quantite(e.qte),
              eur(e.unitaire),
              eur(e.cout),
            ],
            rendu: [
              undefined,
              <Link key="a" href={adressePage(societeId, 'achats', 'achat', e.a.id)}>
                {e.a.fournisseur || 'Sans fournisseur'}
              </Link>,
            ],
          }))}
        />
      )}
      {modifie && <FormulaireProduit produit={m.p} fermer={() => setModifie(false)} />}
    </section>
  );
}

/** Onglet Stock : quantités, coût moyen (douane comprise), valeur et marge par produit. */
export function EcranStock({ chemin = [] }: { chemin?: readonly string[] }) {
  const [partie = '', id = ''] = chemin;
  return partie === 'produit' && id ? <DetailProduit key={id} id={id} /> : <ToutLeStock />;
}

function ToutLeStock() {
  const { societeId, moi, d } = useDossier();
  const [ouvert, setOuvert] = useState<{ produit: Produit | null } | null>(null);
  const E = useMemo(() => ecranStock(d), [d]);

  return (
    <section aria-label="Stock">
      <BarreTitre titre="Stock et marges">
        {!moi.lecture && (
          <Button onClick={() => setOuvert({ produit: null })}>Nouveau produit</Button>
        )}
      </BarreTitre>
      <p className="aide">
        Les entrées viennent de tes achats, les sorties de tes factures : leurs articles sont lus,
        tu les vérifies. Clique sur un produit pour voir toutes ses ventes. Le coût moyen comprend
        les droits de douane.
      </p>
      <ArticlesAVerifier />
      <VentesDejaParties />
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
                  valeur: eur(E.margeSure),
                  note: E.sansCout
                    ? `${E.sansCout} produit${E.sansCout > 1 ? 's' : ''} sans coût d'achat, non compté${E.sansCout > 1 ? 's' : ''}`
                    : 'depuis le début',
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
            lignes={E.lignes.map(({ m, low, pc, vendus, sansCout }) => ({
              cle: m.p.id,
              cases: [
                `${m.p.nom ?? ''} ${m.p.ref ?? ''}`,
                String(m.stock) +
                  (m.stock < 0 ? ' · achat manquant' : low ? ' · à recommander' : ''),
                sansCout ? '—' : eur(m.cump),
                eur(m.val),
                eur(num(m.p.prixVente)),
                String(vendus),
                sansCout ? 'coût à renseigner' : eur(m.marge),
                pc === null || sansCout ? '—' : pc + ' %',
                '',
              ],
              tri: [undefined, String(m.stock)],
              rendu: [
                <>
                  <Link
                    href={adressePage(societeId, 'stock', 'produit', m.p.id)}
                    className="font-bold"
                  >
                    {m.p.nom}
                  </Link>
                  {m.p.ref && <div className="text-muted-foreground text-[13px]">{m.p.ref}</div>}
                </>,
                m.stock < 0 ? (
                  <Badge variant="no">{m.stock} · achat manquant</Badge>
                ) : low ? (
                  <Badge variant="no">{m.stock} · à recommander</Badge>
                ) : undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                sansCout ? <Badge>coût à renseigner</Badge> : undefined,
                undefined,
                <Actions key="a">
                  {!moi.lecture && (
                    <Button variant="outline" size="sm" onClick={() => setOuvert({ produit: m.p })}>
                      Modifier
                    </Button>
                  )}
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
