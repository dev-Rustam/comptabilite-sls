'use client';

import type { FabriquePdf, SurfacePdf } from '@compta/engine';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { feuillePdf } from '@/lib/client/feuille';
import { type LecteurPdf, lecteurPdf } from '@/lib/client/pdf';

/** Pages montrées au plus : un modèle ou une feuille se jugent sur les premières. */
const PAGES = 3;
/** Largeur de l'image de chaque page, en points : nette, même agrandie. */
const FINESSE = 1300;

interface Vue<R> {
  toiles: HTMLCanvasElement[];
  dessin: R;
  /** Compte les dessins : les tests attendent le suivant. */
  numero: number;
}

function Page({
  toile,
  numero,
  total,
}: {
  toile: HTMLCanvasElement;
  numero: number;
  total: number;
}) {
  const visible = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = visible.current;
    if (!c) return;
    c.width = toile.width;
    c.height = toile.height;
    c.getContext('2d')?.drawImage(toile, 0, 0);
  }, [toile]);
  return (
    <canvas
      ref={visible}
      role="img"
      aria-label={total > 1 ? `Aperçu, page ${numero} sur ${total}` : 'Aperçu'}
      className="block w-full"
    />
  );
}

/** Le vrai PDF, redessiné à chaque réglage. */
export function ApercuPdf<R extends { pdf: SurfacePdf }>({
  dessiner,
  dessus,
  testid,
}: {
  dessiner: (nouveau: FabriquePdf) => R;
  /** Ce qu'on pose sur une page (numérotée à partir de 1), par exemple des zones à cliquer. */
  dessus?: (dessin: R, page: number) => ReactNode;
  testid: string;
}) {
  const [vue, setVue] = useState<Vue<R> | null>(null);
  const [erreur, setErreur] = useState(false);
  const lecteur = useRef<Promise<LecteurPdf> | null>(null);

  useEffect(
    () => () => {
      void lecteur.current?.then((l) => l.fermer()).catch(() => undefined);
      lecteur.current = null;
    },
    [],
  );

  useEffect(() => {
    let actif = true;
    // un curseur qu'on fait glisser ne redessine pas à chaque millimètre
    const attente = setTimeout(() => {
      void (async () => {
        const [feuille, l] = await Promise.all([feuillePdf(), (lecteur.current ??= lecteurPdf())]);
        if (!actif) return;
        const r = dessiner(feuille);
        const { pdf, detruire } = await l.ouvrir(new Uint8Array(r.pdf.output('arraybuffer')));
        try {
          const toiles: HTMLCanvasElement[] = [];
          for (let n = 1; n <= Math.min(PAGES, pdf.numPages); n++) {
            const page = await pdf.getPage(n);
            const vuePage = page.getViewport({
              scale: FINESSE / page.getViewport({ scale: 1 }).width,
            });
            const c = document.createElement('canvas');
            c.width = Math.round(vuePage.width);
            c.height = Math.round(vuePage.height);
            await page.render({ canvas: c, viewport: vuePage }).promise;
            if (!actif) return;
            toiles.push(c);
          }
          setVue((v) => ({ toiles, dessin: r, numero: (v?.numero ?? 0) + 1 }));
          setErreur(false);
        } finally {
          await detruire();
        }
      })().catch(() => {
        if (actif) setErreur(true);
      });
    }, 120);
    return () => {
      actif = false;
      clearTimeout(attente);
    };
  }, [dessiner]);

  return (
    <div data-testid={testid} data-dessin={vue?.numero ?? 0}>
      {erreur && (
        <p className="alerte" role="alert">
          L’aperçu ne s’affiche pas. Recharge la page pour réessayer.
        </p>
      )}
      {!vue && !erreur && <p className="aide">Préparation de l’aperçu…</p>}
      {vue?.toiles.map((toile, i) => (
        <div key={i} className="border-border relative mb-3 border bg-white">
          <Page toile={toile} numero={i + 1} total={vue.toiles.length} />
          {dessus?.(vue.dessin, i + 1)}
        </div>
      ))}
    </div>
  );
}
