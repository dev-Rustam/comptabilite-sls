'use client';

import type { FabriquePdf, FactureDessinee, PlaceZone, ZoneFacture } from '@compta/engine';
import { useEffect, useRef, useState } from 'react';
import { feuillePdf } from '@/lib/client/feuille';
import { type LecteurPdf, lecteurPdf } from '@/lib/client/pdf';
import { cn } from '@/lib/utils';

/** Une page A4, en millimètres. */
const PAGE = { l: 210, h: 297 };
/** Pages montrées au plus : le modèle se juge sur les premières. */
const PAGES = 3;
/** Largeur de l'image de chaque page, en points : nette, même agrandie. */
const FINESSE = 1300;

const NOMS_ZONES: Readonly<Record<ZoneFacture, string>> = {
  logo: 'le logo',
  societe: 'ta société',
  titre: 'le titre',
  client: 'le client',
  tableau: 'le tableau',
  totaux: 'les totaux',
  reglement: 'le règlement',
  message: 'le message de fin',
  mentions: 'les mentions',
};

interface Vue {
  toiles: HTMLCanvasElement[];
  zones: PlaceZone[];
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

/**
 * L'aperçu de la facture : le vrai PDF, redessiné à chaque réglage. Un clic sur
 * une partie de la page ouvre le réglage qui la commande.
 */
export function ApercuFacture({
  dessiner,
  choisir,
}: {
  dessiner: (nouveau: FabriquePdf) => FactureDessinee;
  choisir: (zone: ZoneFacture) => void;
}) {
  const [vue, setVue] = useState<Vue | null>(null);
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
          setVue((v) => ({ toiles, zones: r.zones, numero: (v?.numero ?? 0) + 1 }));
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
    <div data-testid="apercu-modele" data-dessin={vue?.numero ?? 0}>
      {erreur && (
        <p className="alerte" role="alert">
          L’aperçu ne s’affiche pas. Recharge la page pour réessayer.
        </p>
      )}
      {!vue && !erreur && <p className="aide">Préparation de l’aperçu…</p>}
      {vue?.toiles.map((toile, i) => (
        <div key={i} className="border-border relative mb-3 border bg-white">
          <Page toile={toile} numero={i + 1} total={vue.toiles.length} />
          {vue.zones
            .filter((z) => z.page === i + 1)
            .map((z, k) => (
              <button
                key={k}
                type="button"
                aria-label={`Régler ${NOMS_ZONES[z.zone]}`}
                title={`Régler ${NOMS_ZONES[z.zone]}`}
                data-testid={`zone-${z.zone}`}
                onClick={() => choisir(z.zone)}
                className={cn(
                  'absolute rounded-sm border-2 border-transparent bg-transparent outline-none',
                  // la page est toujours blanche, même dans le thème sombre
                  'hover:border-neutral-900 hover:bg-neutral-900/5 focus-visible:border-neutral-900',
                )}
                style={{
                  left: `${(z.x / PAGE.l) * 100}%`,
                  top: `${(z.y / PAGE.h) * 100}%`,
                  width: `${(z.l / PAGE.l) * 100}%`,
                  height: `${(z.h / PAGE.h) * 100}%`,
                }}
              />
            ))}
        </div>
      ))}
    </div>
  );
}
