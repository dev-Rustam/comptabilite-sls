'use client';

import {
  type Achat,
  type Facture,
  type VentesASortir,
  articlesAVerifier,
  phraseArticles,
  sortirDuStock,
  toutEcarter,
  ventesASortir,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import {
  type CleDocument,
  FenetreArticles,
  cleDocument,
} from '@/components/articles/fenetre-articles';
import { BoutonSupprimer } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useDossier } from '@/lib/client/dossier';

const nombre = (n: number, nom: string): string => `${n} ${nom}${n > 1 ? 's' : ''}`;

/** La carte et sa fenêtre : la fenêtre reste ouverte même si la liste se vide pendant qu'on range. */
function Carte({
  achats,
  ventes,
  plusTard,
}: {
  achats: readonly Achat[];
  ventes: readonly Facture[];
  /** Cache la carte ; sans lui, elle reste tant qu'il y a des factures à vérifier. */
  plusTard?: () => void;
}) {
  const { valider } = useDossier();
  const [file, setFile] = useState<CleDocument[] | null>(null);
  const n = achats.length + ventes.length;
  const docs = [
    ...achats.map((achat) => ({ genre: 'achat' as const, achat })),
    ...ventes.map((facture) => ({ genre: 'vente' as const, facture })),
  ];
  const cles = (genre: 'achat' | 'vente'): CleDocument[] =>
    docs.filter((x) => x.genre === genre).map(cleDocument);
  return (
    <>
      {n > 0 && (
        <Card className="mt-0 mb-5" data-testid="articles-a-verifier">
          <h3 className="mb-1">Ranger les articles dans le stock ?</h3>
          <p className="aide mb-3">
            {phraseArticles({ achats: achats.length, ventes: ventes.length })}{' '}
            {n > 1 ? 'ont des articles' : 'a des articles'} qui ne sont pas encore dans ton stock.
            Je les lis, tu vérifies, puis je range.
            {achats.length > 0 &&
              ventes.length > 0 &&
              ' Commence par les achats : ils donnent le coût, donc la marge.'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {achats.length > 0 && (
              <Button size="sm" onClick={() => setFile(cles('achat'))}>
                Vérifier {nombre(achats.length, 'achat')}
              </Button>
            )}
            {ventes.length > 0 && (
              <Button
                size="sm"
                variant={achats.length ? 'outline' : 'default'}
                onClick={() => setFile(cles('vente'))}
              >
                Vérifier {nombre(ventes.length, 'vente')}
              </Button>
            )}
            {plusTard ? (
              <Button size="sm" variant="outline" onClick={plusTard}>
                Plus tard
              </Button>
            ) : (
              <BoutonSupprimer
                petit
                texte="Aucune ne concerne le stock"
                confirmer="Confirmer : ne plus les proposer"
                supprimer={async () => {
                  await valider(toutEcarter(docs));
                }}
              />
            )}
          </div>
        </Card>
      )}
      {file && <FenetreArticles documents={file} fermer={() => setFile(null)} />}
    </>
  );
}

/** Onglet Stock : toutes les factures, même anciennes, dont les articles ne sont pas rangés. */
export function ArticlesAVerifier() {
  const { d, moi, peut } = useDossier();
  const A = useMemo(() => articlesAVerifier(d), [d]);
  if (moi.lecture || !peut('ventes') || !peut('achats')) return null;
  return <Carte achats={A.achats} ventes={A.ventes} />;
}

/**
 * Onglets Ventes et Achats : seulement les factures ajoutées depuis l'ouverture
 * de la page, pour proposer de les ranger au bon moment sans insister ensuite.
 */
export function ArticlesAjoutes({ genre }: { genre: 'ventes' | 'achats' }) {
  const { d, moi, peut } = useDossier();
  const [connues, setConnues] = useState(
    () => new Set((genre === 'ventes' ? d.factures : d.achats).map((x) => x.id)),
  );
  const A = useMemo(() => articlesAVerifier(d), [d]);
  // une facture tapée ici ne parle de stock que si la société en tient un
  const ventes =
    genre === 'ventes'
      ? A.ventes.filter((f) => !connues.has(f.id) && (f.importee || d.produits.length > 0))
      : [];
  const achats = genre === 'achats' ? A.achats.filter((a) => !connues.has(a.id)) : [];
  if (moi.lecture || !peut('stock')) return null;
  return (
    <Carte
      achats={achats}
      ventes={ventes}
      plusTard={() =>
        setConnues((S) => new Set([...S, ...[...ventes, ...achats].map((x) => x.id)]))
      }
    />
  );
}

function LigneASortir({ x }: { x: VentesASortir }) {
  const { valider } = useDossier();
  const [envoi, setEnvoi] = useState(false);
  const repondre = (oui: boolean): void => {
    setEnvoi(true);
    void valider(sortirDuStock(x, oui)).finally(() => setEnvoi(false));
  };
  return (
    <li className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
      <span className="min-w-0 flex-[1_1_300px] text-sm">
        <b className="block break-words">{x.p.nom}</b>
        {String(x.qte).replace('.', ',')} vendu{x.qte > 1 ? 's' : ''} après l&apos;achat, sur{' '}
        {nombre(x.ventes.length, 'facture')} : les retirer du stock ?
      </span>
      <div className="flex gap-2">
        <Button size="sm" disabled={envoi} onClick={() => repondre(true)}>
          Oui, retirer
        </Button>
        <Button size="sm" variant="outline" disabled={envoi} onClick={() => repondre(false)}>
          Non
        </Button>
      </div>
    </li>
  );
}

/** Des ventes notées « déjà vendu » dont l'achat est arrivé depuis : le stock les compterait encore. */
export function VentesDejaParties() {
  const { d, moi, peut } = useDossier();
  const L = useMemo(() => ventesASortir(d), [d]);
  if (moi.lecture || !peut('ventes') || !L.length) return null;
  return (
    <Card className="mt-0 mb-5" data-testid="ventes-a-sortir">
      <h3 className="mb-1">Ces articles sont-ils encore en stock ?</h3>
      <p className="aide mb-1">
        Tu avais noté ces ventes « déjà vendu ». Leur achat est maintenant dans le stock : sans ta
        réponse, le stock compte des articles déjà partis.
      </p>
      <ul className="m-0 list-none p-0">
        {L.map((x) => (
          <LigneASortir key={x.p.id} x={x} />
        ))}
      </ul>
    </Card>
  );
}
