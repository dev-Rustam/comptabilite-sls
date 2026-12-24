'use client';

import {
  type DocumentArticles,
  articlesALire,
  eur,
  fichierALire,
  fichierArticles,
  num,
  r2,
} from '@compta/engine';
import Link from 'next/link';
import { useState } from 'react';
import { FenetreArticles, cleDocument } from '@/components/articles/fenetre-articles';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

interface LigneMontree {
  nom: string;
  qte: number;
  montant: number;
  /** Le produit du stock, s'il y en a un. */
  pid: string;
  dejaVendu: boolean;
}

function lignesMontrees(doc: DocumentArticles): LigneMontree[] {
  if (doc.genre === 'achat')
    return (doc.achat.produits ?? []).map((l) => ({
      nom: l.desc ?? '',
      qte: num(l.qte),
      montant: num(l.montant),
      pid: l.pid ?? '',
      dejaVendu: false,
    }));
  if (articlesALire(doc.facture)) return [];
  return (doc.facture.lignes ?? []).map((l) => ({
    nom: l.desc ?? '',
    qte: num(l.qte),
    montant: r2(num(l.qte) * num(l.pu)),
    pid: l.pid ?? '',
    dejaVendu: !!l.dejaVendu,
  }));
}

/** Les articles d'une facture sur sa page, et leur place dans le stock. */
export function BlocArticles({ document: doc }: { document: DocumentArticles }) {
  const { societeId, d, moi } = useDossier();
  const [ouverte, setOuverte] = useState<'' | 'ranger' | 'relire'>('');
  const L = lignesMontrees(doc);
  const aLire = fichierALire(doc);
  // un achat de frais, ou sans facture jointe ni produit : rien à montrer
  if (doc.genre === 'achat' && (doc.achat.type === 'frais' || (!aLire && !L.length))) return null;
  if (doc.genre === 'vente' && !aLire && !L.length) return null;
  const suivi = doc.genre === 'vente' ? doc.facture.articles : doc.achat.articles;
  const produits = new Map(d.produits.map((p) => [p.id, p]));
  const range = L.some((l) => produits.has(l.pid));
  return (
    <section
      className="border-border mt-4 mb-5 rounded-md border p-4 text-sm"
      data-testid="articles-facture"
    >
      <h3 className="mt-0 mb-2">Articles et stock</h3>
      {L.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {L.map((l, i) => {
            const p = produits.get(l.pid);
            return (
              <li
                key={i}
                className="border-border flex items-baseline justify-between gap-3 border-b py-1.5 last:border-b-0"
              >
                <span className="min-w-0 break-words">
                  {l.nom || p?.nom}
                  <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    Qté {String(l.qte).replace('.', ',')}
                    {p ? (
                      <Link href={adressePage(societeId, 'stock', 'produit', p.id)}>{p.nom}</Link>
                    ) : (
                      suivi === 'ranges' && <span>· pas un article</span>
                    )}
                    {l.dejaVendu && <Badge>déjà vendu</Badge>}
                  </span>
                </span>
                {l.montant !== 0 && (
                  <b className="num shrink-0 whitespace-nowrap">{eur(l.montant)}</b>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="aide m-0">
          {suivi === 'aucun'
            ? 'Cette facture ne touche pas au stock.'
            : 'Les articles de cette facture ne sont pas encore lus.'}
        </p>
      )}
      {!moi.lecture && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={range || suivi ? 'outline' : 'default'}
            onClick={() => setOuverte('ranger')}
          >
            {aLire && !suivi
              ? 'Lire les articles'
              : range || suivi
                ? 'Changer le rangement'
                : 'Ranger dans le stock'}
          </Button>
          {!aLire && fichierArticles(doc) && (
            <Button size="sm" variant="outline" onClick={() => setOuverte('relire')}>
              Relire le document
            </Button>
          )}
        </div>
      )}
      {ouverte && (
        <FenetreArticles
          documents={[cleDocument(doc)]}
          relire={ouverte === 'relire'}
          fermer={() => setOuverte('')}
        />
      )}
    </section>
  );
}
