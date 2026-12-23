'use client';

import { Download, ExternalLink, Maximize, Minus, Plus, RotateCw } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { adresseOrigine, enregistrerSous } from '@/lib/client/api';
import { ouvrirPdf } from '@/lib/client/pdf';

/** Pages montrées d'abord : au-delà, on les demande (un relevé de 200 pages reste léger). */
const PAGES = 10;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;

type Contenu =
  | { etat: 'lecture' }
  | { etat: 'pdf'; pdf: PDFDocumentProxy }
  | { etat: 'image'; adresse: string }
  | { etat: 'texte'; texte: string }
  | { etat: 'impossible' };

/** Une page de PDF, redessinée à chaque changement de taille ou de sens. */
function PagePdf({
  pdf,
  numero,
  largeur,
  rotation,
}: {
  pdf: PDFDocumentProxy;
  numero: number;
  largeur: number;
  rotation: number;
}) {
  const toile = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let actif = true;
    let arreter: (() => void) | undefined;
    void (async () => {
      const page = await pdf.getPage(numero);
      const c = toile.current;
      if (!actif || !c) return;
      const sens = (page.rotate + rotation) % 360;
      const nette = Math.min(window.devicePixelRatio || 1, 2);
      const echelle = largeur / page.getViewport({ scale: 1, rotation: sens }).width;
      const vue = page.getViewport({ scale: echelle * nette, rotation: sens });
      c.width = Math.floor(vue.width);
      c.height = Math.floor(vue.height);
      c.style.width = `${largeur}px`;
      const dessin = page.render({ canvas: c, viewport: vue });
      arreter = () => dessin.cancel();
      await dessin.promise;
      if (actif) c.dataset.dessinee = 'oui';
    })().catch(() => undefined); // un dessin interrompu par le suivant n'est pas une erreur
    return () => {
      actif = false;
      arreter?.();
    };
  }, [pdf, numero, largeur, rotation]);
  return (
    <canvas
      ref={toile}
      role="img"
      aria-label={`Page ${numero}`}
      data-testid="page-pdf"
      className="mx-auto mb-3 block bg-white shadow"
    />
  );
}

const estImage = (o: Uint8Array): string => {
  const debut = String.fromCharCode(...o.subarray(0, 12));
  if (debut.startsWith('\x89PNG')) return 'image/png';
  if (debut.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (debut.startsWith('GIF8')) return 'image/gif';
  if (debut.startsWith('RIFF') && debut.endsWith('WEBP')) return 'image/webp';
  return '';
};

/**
 * Le document, dans la page : un PDF dessiné sur place (aucun cadre, aucun
 * module extérieur) ou une photo. Une facture électronique (XML) arrive déjà
 * mise en page en PDF ; un autre XML s'affiche en texte.
 */
export function Visionneuse({
  adresse,
  nom,
  vide,
}: {
  /** Adresse du fichier sur le site ; vide s'il n'y en a pas. */
  adresse: string;
  nom: string;
  /** Ce qui s'affiche quand il n'y a pas de document. */
  vide: ReactNode;
}) {
  const [contenu, setContenu] = useState<Contenu>({ etat: 'lecture' });
  const [octets, setOctets] = useState<Blob | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState(0);
  const [pages, setPages] = useState(PAGES);
  const [largeur, setLargeur] = useState(0);
  const cadre = useRef<HTMLDivElement>(null);
  const plein = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!adresse) return;
    let actif = true;
    let fermer: (() => void) | undefined;
    const annulation = new AbortController();
    void (async () => {
      const r = await fetch(adresse, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: annulation.signal,
      });
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      const o = new Uint8Array(await blob.arrayBuffer());
      if (!actif) return;
      setOctets(blob);
      const image = estImage(o);
      if (image) {
        const url = URL.createObjectURL(new Blob([o], { type: image }));
        fermer = () => URL.revokeObjectURL(url);
        setContenu({ etat: 'image', adresse: url });
      } else if (new TextDecoder('latin1').decode(o.subarray(0, 1024)).includes('%PDF-')) {
        const { pdf, detruire } = await ouvrirPdf(o);
        fermer = detruire;
        if (actif) setContenu({ etat: 'pdf', pdf });
        else detruire();
      } else {
        const texte = new TextDecoder().decode(o.subarray(0, 200_000));
        setContenu(/^\uFEFF?\s*</.test(texte) ? { etat: 'texte', texte } : { etat: 'impossible' });
      }
    })().catch(() => actif && setContenu({ etat: 'impossible' }));
    return () => {
      actif = false;
      annulation.abort();
      fermer?.();
    };
  }, [adresse]);

  useEffect(() => {
    const c = cadre.current;
    if (!c) return;
    const mesurer = (): void => setLargeur(Math.max(200, c.clientWidth - 24));
    mesurer();
    const veille = new ResizeObserver(mesurer);
    veille.observe(c);
    return () => veille.disconnect();
  }, []);

  if (!adresse) {
    return (
      <div className="border-border text-muted-foreground grid min-h-[220px] place-content-center border-2 border-dashed p-6 text-center text-sm">
        {vide}
      </div>
    );
  }

  const cran = (sens: 1 | -1): void => {
    const i = ZOOMS.findIndex((z) => z === zoom);
    setZoom(ZOOMS[Math.min(Math.max(i + sens, 0), ZOOMS.length - 1)] ?? 1);
  };
  const visuel = contenu.etat === 'pdf' || contenu.etat === 'image';
  const total = contenu.etat === 'pdf' ? contenu.pdf.numPages : 0;
  // une facture électronique montrée en version lisible : le fichier reçu reste à portée
  const origine = contenu.etat === 'pdf' ? adresseOrigine(adresse) : '';

  return (
    <div
      ref={plein}
      data-testid="visionneuse"
      className="border-border bg-muted flex flex-col border"
    >
      <div className="border-border bg-background flex flex-wrap items-center gap-1 border-b p-1.5">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Réduire"
          disabled={!visuel || zoom === ZOOMS[0]}
          onClick={() => cran(-1)}
        >
          <Minus aria-hidden="true" className="size-4" />
        </Button>
        <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)} %</span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Agrandir"
          disabled={!visuel || zoom === ZOOMS.at(-1)}
          onClick={() => cran(1)}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Tourner"
          disabled={!visuel}
          onClick={() => setRotation((r) => (r + 90) % 360)}
        >
          <RotateCw aria-hidden="true" className="size-4" />
        </Button>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="sm"
          aria-label="Télécharger le document"
          disabled={!octets}
          onClick={() =>
            octets && enregistrerSous(origine ? nom.replace(/\.xml$/i, '') + '.pdf' : nom, octets)
          }
        >
          <Download aria-hidden="true" className="size-4" />
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <a
            href={adresse}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Ouvrir pour imprimer"
            title="Ouvrir pour imprimer"
          >
            <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Plein écran"
          onClick={() => void plein.current?.requestFullscreen?.().catch(() => undefined)}
        >
          <Maximize aria-hidden="true" className="size-4" />
        </Button>
      </div>
      {origine && (
        <p className="border-border bg-background text-muted-foreground m-0 border-b px-3 py-2 text-[13px]">
          Facture électronique, affichée en version lisible (PDF).{' '}
          <a href={origine} download={nom}>
            Télécharger le fichier d&apos;origine (XML)
          </a>
        </p>
      )}
      <div
        ref={cadre}
        className="h-[min(78vh,1000px)] flex-1 overflow-auto p-3 max-[1100px]:h-[60vh]"
      >
        {contenu.etat === 'lecture' && <p className="aide m-0">Lecture du document…</p>}
        {contenu.etat === 'impossible' && (
          <p className="aide m-0">
            Ce document ne peut pas s&apos;afficher ici : utilise le bouton « Ouvrir » ou «
            Télécharger ».
          </p>
        )}
        {contenu.etat === 'texte' && (
          <pre className="m-0 text-xs break-words whitespace-pre-wrap">{contenu.texte}</pre>
        )}
        {contenu.etat === 'image' && (
          // eslint-disable-next-line @next/next/no-img-element -- fichier privé, déjà en mémoire
          <img
            src={contenu.adresse}
            alt={nom}
            className="mx-auto block"
            style={{ width: largeur * zoom, maxWidth: 'none', rotate: `${rotation}deg` }}
          />
        )}
        {contenu.etat === 'pdf' && largeur > 0 && (
          <>
            {Array.from({ length: Math.min(total, pages) }, (_, i) => (
              <PagePdf
                key={i}
                pdf={contenu.pdf}
                numero={i + 1}
                largeur={Math.round(largeur * zoom)}
                rotation={rotation}
              />
            ))}
            {total > pages && (
              <Button variant="outline" size="sm" onClick={() => setPages((n) => n + PAGES)}>
                Voir la suite ({total - pages} page{total - pages > 1 ? 's' : ''})
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
