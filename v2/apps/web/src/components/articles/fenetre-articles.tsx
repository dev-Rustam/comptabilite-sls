'use client';

import {
  type DocumentArticles,
  FRAIS_ACHAT,
  type LectureArticles,
  type LigneArticle,
  NOUVEAU_PRODUIT,
  PAS_UN_ARTICLE,
  type ResultatSaisie,
  articleVide,
  coutInconnu,
  eur,
  fichierALire,
  fichierArticles,
  frDate,
  phraseReste,
  proposerArticles,
  rangerArticles,
  rienPourLeStock,
  stockAt,
  totalArticles,
  totauxArticles,
} from '@compta/engine';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { ErreurApi, adresseFichier, appel, cheminSociete } from '@/lib/client/api';
import { nouvelId } from '@/lib/client/dates';
import { useDossier } from '@/lib/client/dossier';

/** Un document à ranger : une facture de vente ou un achat. */
export type CleDocument = `vente:${string}` | `achat:${string}`;

export const cleDocument = (doc: DocumentArticles): CleDocument =>
  doc.genre === 'vente' ? `vente:${doc.facture.id}` : `achat:${doc.achat.id}`;

/** Le document d'une clé, tel qu'il est maintenant (`null` s'il a été supprimé). */
function useDocument(cle: CleDocument | undefined): DocumentArticles | null {
  const { d } = useDossier();
  if (!cle) return null;
  const id = cle.slice(6);
  if (cle.startsWith('vente:')) {
    const facture = d.factures.find((f) => f.id === id);
    return facture ? { genre: 'vente', facture } : null;
  }
  const achat = d.achats.find((a) => a.id === id);
  return achat ? { genre: 'achat', achat } : null;
}

const nomDocument = (doc: DocumentArticles): string =>
  doc.genre === 'vente'
    ? `Facture ${doc.facture.numero || 'sans numéro'} · ${doc.facture.client ?? ''}`
    : `Achat · ${doc.achat.fournisseur || 'sans fournisseur'}`;

/** Un article : ce qui est écrit sur la facture, puis où il va. */
function LigneAVerifier({
  l,
  doc,
  coutAConnaitre,
  changer,
  retirer,
}: {
  l: LigneArticle;
  doc: DocumentArticles;
  /** Vrai si le coût d'achat manque pour calculer la marge. */
  coutAConnaitre: boolean;
  changer: (c: Partial<LigneArticle>) => void;
  retirer?: () => void;
}) {
  const { d } = useDossier();
  const fige = !!l.origine;
  const enStock = l.choix !== PAS_UN_ARTICLE && l.choix !== FRAIS_ACHAT;
  const produits = useMemo(
    () => [...d.produits].sort((a, b) => (a.nom ?? '').localeCompare(b.nom ?? '', 'fr')),
    [d.produits],
  );
  return (
    <li className="border-border border-b px-3.5 pt-3 pb-1 last:border-b-0">
      <div className="max-tel:grid-cols-[1fr_1fr_auto] grid grid-cols-[1fr_90px_130px_auto] items-end gap-x-2.5">
        <Champ
          libelle={l.reference ? `Article · réf. ${l.reference}` : 'Article'}
          className="max-tel:col-span-3"
        >
          <Input
            value={l.designation}
            readOnly={fige}
            onChange={(e) => changer({ designation: e.target.value })}
          />
        </Champ>
        <Champ libelle="Qté">
          <Input
            inputMode="decimal"
            value={l.qte}
            readOnly={fige}
            onChange={(e) => changer({ qte: e.target.value })}
          />
        </Champ>
        <Champ libelle="Montant HT">
          <Input
            inputMode="decimal"
            value={l.montant}
            readOnly={fige}
            onChange={(e) => changer({ montant: e.target.value })}
          />
        </Champ>
        {retirer ? (
          <Button
            variant="outline"
            size="sm"
            className="mb-3"
            aria-label="Retirer l'article"
            onClick={retirer}
          >
            ✕
          </Button>
        ) : (
          <span />
        )}
      </div>
      <div className="max-tel:grid-cols-1 grid grid-cols-2 items-end gap-x-3.5">
        <Champ libelle="Dans le stock, c'est">
          <Select value={l.choix} onChange={(e) => changer({ choix: e.target.value })}>
            <option value={NOUVEAU_PRODUIT}>Un nouveau produit à créer</option>
            {doc.genre === 'achat' && (
              <option value={FRAIS_ACHAT}>Des frais à ajouter au coût (transport, douane)</option>
            )}
            <option value={PAS_UN_ARTICLE}>Pas un article (pose, remise…)</option>
            {produits.length > 0 && (
              <optgroup label="Produits déjà en stock">
                {produits.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        </Champ>
        {enStock && coutAConnaitre && (
          <Champ libelle="Coût d'achat d'une unité (€), si tu le connais">
            <Input
              inputMode="decimal"
              placeholder="pour calculer la marge"
              value={l.cout}
              onChange={(e) => changer({ cout: e.target.value })}
            />
          </Champ>
        )}
      </div>
      {enStock && doc.genre === 'vente' && (
        <ChampCase>
          <Checkbox
            checked={l.dejaVendu}
            onChange={(e) => changer({ dejaVendu: e.target.checked })}
          />
          Déjà vendu : garder la vente, ne pas toucher au stock
        </ChampCase>
      )}
    </li>
  );
}

/** Lit et montre les articles d'un document, à corriger avant d'enregistrer. */
function ArticlesDuDocument({
  doc,
  relire,
  suite,
  reste,
}: {
  doc: DocumentArticles;
  /** Vrai pour relire le fichier, même si des articles sont déjà rangés. */
  relire: boolean;
  /** Passe au document suivant, ou ferme la fenêtre. */
  suite: () => void;
  /** Nombre de documents après celui-ci. */
  reste: number;
}) {
  const { societeId, d, valider } = useDossier();
  const fichier = fichierArticles(doc);
  const aLire = !!fichier && (relire || fichierALire(doc));
  const [lecture, setLecture] = useState<LectureArticles | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [L, setL] = useState<LigneArticle[] | null>(null);
  const [note, setNote] = useState('');

  // ce qui est proposé vient du dossier à l'ouverture : la suite appartient à la personne
  const [depart] = useState({ d, doc, aLire, fichier });
  useEffect(() => {
    const { d, doc, aLire, fichier } = depart;
    let parti = false;
    const montrer = (lu: LectureArticles | null): void => {
      const P = proposerArticles(d, doc, lu);
      setNote(P.note);
      setL(P.lignes.length ? P.lignes : [articleVide()]);
    };
    if (!aLire || !fichier) {
      montrer(null);
      return;
    }
    const { ht, ttc } = totauxArticles(doc);
    appel<LectureArticles>(cheminSociete(societeId, '/articles/lire'), {
      corps: { fileId: fichier.id, ht, ttc },
    })
      .then((lu) => {
        if (parti) return;
        setLecture(lu);
        montrer(lu);
      })
      .catch((e: unknown) => {
        if (parti) return;
        setErreur(e instanceof ErreurApi && e.message ? e.message : 'Lecture impossible');
        setL([articleVide()]);
      });
    return () => {
      parti = true;
    };
  }, [depart, societeId]);

  const M = useMemo(() => stockAt(d, '9999-12-31'), [d]);
  const envoyer = (r: ResultatSaisie): void => {
    setEnvoi(true);
    void valider(r)
      .then((ok) => ok && suite())
      .finally(() => setEnvoi(false));
  };

  const date = doc.genre === 'vente' ? doc.facture.date : doc.achat.date;
  const { ht } = totauxArticles(doc);
  const entete = (
    <p className="mt-0 mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <span>
        <b className="break-words">{nomDocument(doc)}</b>
        <span className="text-muted-foreground block text-sm">
          {frDate(date)} · {eur(ht)} HT
        </span>
      </span>
      {fichier && (
        <a href={adresseFichier(fichier.id)} target="_blank" rel="noopener noreferrer">
          Voir le document
        </a>
      )}
    </p>
  );

  if (!L) {
    return (
      <>
        {entete}
        <p role="status" className="py-6 text-center">
          Lecture des articles… Une photo peut demander une minute.
        </p>
        <BoutonsFenetre>
          <Button variant="outline" onClick={suite}>
            Plus tard
          </Button>
        </BoutonsFenetre>
      </>
    );
  }

  const T = totalArticles(L, ht);
  const vide = erreur || (lecture && !lecture.lignes.length);
  const changer = (i: number, c: Partial<LigneArticle>): void =>
    setL((X) => X && X.map((l, k) => (k === i ? { ...l, ...c } : l)));
  const libre = !L.some((l) => l.origine);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        envoyer(rangerArticles(d, doc, L, nouvelId));
      }}
    >
      {entete}
      {vide ? (
        <p className="alerte" data-testid="lecture-articles">
          {erreur ? `${erreur}. ` : "Je n'ai pas trouvé les articles sur ce document. "}
          Tape-les ici, ou choisis « Rien pour le stock ».
        </p>
      ) : (
        <p className="aide" data-testid="lecture-articles">
          {lecture?.moyen === 'ocr' || lecture?.moyen === 'ia'
            ? 'Lu sur une image ou par l’IA : vérifie bien chaque ligne. '
            : 'Vérifie chaque ligne : '}
          rien n&apos;est enregistré avant ton accord, et le total de la facture ne change pas.
        </p>
      )}
      {note && <p className="alerte">{note}</p>}
      <ul
        className="border-border m-0 mb-3 list-none border p-0"
        aria-label="Articles"
        data-testid="articles"
      >
        {L.map((l, i) => (
          <LigneAVerifier
            key={i}
            l={l}
            doc={doc}
            coutAConnaitre={doc.genre === 'vente' && coutInconnu(M, l.choix)}
            changer={(c) => changer(i, c)}
            retirer={
              libre && L.length > 1
                ? () => setL((X) => X && X.filter((_, k) => k !== i))
                : undefined
            }
          />
        ))}
      </ul>
      {libre && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setL((X) => [...(X ?? []), articleVide()])}
        >
          Ajouter un article
        </Button>
      )}
      <p className="my-3" role="status" data-testid="total-articles">
        Total des articles : <b className="num">{eur(T.total)}</b> sur {eur(ht)} HT.{' '}
        <span className={T.reste < 0 ? 'alerte' : ''}>
          {T.reste ? phraseReste(doc.genre, T.reste) : 'Le compte est bon.'}
        </span>
      </p>
      <BoutonsFenetre
        droite={
          <Button variant="outline" disabled={envoi} onClick={() => envoyer(rienPourLeStock(doc))}>
            Rien pour le stock
          </Button>
        }
      >
        <Button type="submit" disabled={envoi}>
          Enregistrer
        </Button>
        <Button variant="outline" onClick={suite}>
          {reste ? 'Plus tard, voir la suivante' : 'Plus tard'}
        </Button>
      </BoutonsFenetre>
    </form>
  );
}

/**
 * Vérifier les articles d'une ou plusieurs factures, l'une après l'autre, et
 * les ranger dans le stock.
 */
export function FenetreArticles({
  documents,
  relire = false,
  fermer,
}: {
  documents: readonly CleDocument[];
  relire?: boolean;
  fermer: () => void;
}) {
  // la file ne bouge pas pendant qu'on la suit, même si la liste de départ se vide
  const [file] = useState(documents);
  const [rang, setRang] = useState(0);
  const cle = file[rang];
  const doc = useDocument(cle);
  const reste = file.length - rang - 1;
  const suite = (): void => {
    if (reste > 0) setRang(rang + 1);
    else fermer();
  };
  return (
    <Fenetre
      titre={file.length > 1 ? `Articles · ${rang + 1} sur ${file.length}` : 'Articles'}
      ouverte
      fermer={fermer}
    >
      {doc ? (
        <ArticlesDuDocument key={cle} doc={doc} relire={relire} suite={suite} reste={reste} />
      ) : (
        <>
          <p>Cette facture a été supprimée.</p>
          <BoutonsFenetre>
            <Button onClick={suite}>{reste ? 'Suivante' : 'Fermer'}</Button>
          </BoutonsFenetre>
        </>
      )}
    </Fenetre>
  );
}
