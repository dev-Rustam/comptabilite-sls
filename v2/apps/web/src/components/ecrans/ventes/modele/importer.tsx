'use client';

import type { Cadre, CleMention, ModeleEnregistre } from '@compta/engine';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/input';
import { ChampCase } from '@/components/ui/label';
import {
  type FactureImportee,
  lireFactureImportee,
  MESSAGE_ILLISIBLE,
} from '@/lib/client/facture-importee';
import { decouper } from '@/lib/client/images';
import { cn } from '@/lib/utils';

/** Ce que l'import apporte au modèle. */
export interface StyleRepris {
  style: ModeleEnregistre;
  logo: Uint8Array | null;
  mentions: CleMention[];
  couleurs: string[];
}

const PAGE = 210;
const MINI = 6;

/** Garde le cadre dans la page, et assez grand pour être attrapé. */
const borner = (c: Cadre, hauteur: number): Cadre => {
  const l = Math.min(PAGE, Math.max(MINI, c.l));
  const h = Math.min(hauteur, Math.max(MINI, c.h));
  return {
    l,
    h,
    x: Math.min(PAGE - l, Math.max(0, c.x)),
    y: Math.min(hauteur - h, Math.max(0, c.y)),
  };
};

/** La facture importée, avec un cadre à poser sur le logo (à la souris, au doigt ou au clavier). */
function CadreLogo({
  lue,
  cadre,
  changer,
}: {
  lue: FactureImportee;
  cadre: Cadre | null;
  changer: (c: Cadre) => void;
}) {
  const toile = useRef<HTMLCanvasElement>(null);
  const prise = useRef<{ x: number; y: number; cadre: Cadre; coin: boolean } | null>(null);
  const hauteur = lue.image.height / lue.echelle;

  useEffect(() => {
    const c = toile.current;
    if (!c) return;
    // une image deux fois plus petite suffit à l'écran
    c.width = Math.round(lue.image.width / 2);
    c.height = Math.round(lue.image.height / 2);
    const x = c.getContext('2d');
    if (x) x.imageSmoothingQuality = 'high';
    x?.drawImage(lue.image, 0, 0, c.width, c.height);
  }, [lue]);

  /** Millimètres de papier pour un point de l'écran. */
  const mm = (): number => PAGE / (toile.current?.clientWidth || PAGE);
  const prendre = (e: PointerEvent<HTMLElement>, coin: boolean): void => {
    if (!cadre) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    prise.current = { x: e.clientX, y: e.clientY, cadre, coin };
  };
  const bouger = (e: PointerEvent<HTMLElement>): void => {
    const p = prise.current;
    if (!p) return;
    const [dx, dy] = [(e.clientX - p.x) * mm(), (e.clientY - p.y) * mm()];
    changer(
      borner(
        p.coin
          ? { ...p.cadre, l: p.cadre.l + dx, h: p.cadre.h + dy }
          : { ...p.cadre, x: p.cadre.x + dx, y: p.cadre.y + dy },
        hauteur,
      ),
    );
  };
  const lacher = (): void => {
    prise.current = null;
  };
  const touche = (e: KeyboardEvent): void => {
    const pas = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[
      e.key
    ];
    if (!pas || !cadre) return;
    e.preventDefault();
    const [dx = 0, dy = 0] = pas;
    changer(
      borner(
        e.shiftKey
          ? { ...cadre, l: cadre.l + dx, h: cadre.h + dy }
          : { ...cadre, x: cadre.x + dx, y: cadre.y + dy },
        hauteur,
      ),
    );
  };

  return (
    <div className="border-border relative border bg-white select-none">
      <canvas ref={toile} role="img" aria-label="Ta facture" className="block w-full" />
      {cadre && (
        <div
          role="group"
          tabIndex={0}
          aria-label="Cadre du logo : les flèches le déplacent, Majuscule et une flèche l’agrandissent"
          data-testid="cadre-logo"
          onKeyDown={touche}
          onPointerDown={(e) => prendre(e, false)}
          onPointerMove={bouger}
          onPointerUp={lacher}
          onPointerCancel={lacher}
          className="absolute cursor-move touch-none border-[3px] border-neutral-900 bg-neutral-900/10 outline-offset-2 outline-neutral-900 focus-visible:outline-[3px]"
          style={{
            left: `${(cadre.x / PAGE) * 100}%`,
            top: `${(cadre.y / hauteur) * 100}%`,
            width: `${(cadre.l / PAGE) * 100}%`,
            height: `${(cadre.h / hauteur) * 100}%`,
          }}
        >
          <span
            aria-hidden="true"
            data-testid="coin-logo"
            onPointerDown={(e) => prendre(e, true)}
            className="absolute -right-3 -bottom-3 size-6 cursor-nwse-resize rounded-full border-[3px] border-white bg-neutral-900"
          />
        </div>
      )}
    </div>
  );
}

/** Reprend le style d'une facture existante : on vérifie le logo et la couleur, puis on ajuste. */
export function ImporterStyle({
  fichier,
  annuler,
  reprendre,
}: {
  fichier: File;
  annuler: () => void;
  reprendre: (r: StyleRepris) => void;
}) {
  const [lue, setLue] = useState<FactureImportee | null>(null);
  const [erreur, setErreur] = useState(false);
  const [cadre, setCadre] = useState<Cadre | null>(null);
  const [avecLogo, setAvecLogo] = useState(true);
  const [couleur, setCouleur] = useState('');

  useEffect(() => {
    let actif = true;
    lireFactureImportee(fichier).then(
      (r) => {
        if (!actif) return;
        setLue(r);
        setCadre(r.proposition.logo ?? { x: 12, y: 10, l: 50, h: 25 });
        setAvecLogo(!!r.proposition.logo);
        setCouleur(r.proposition.modele.couleur ?? '');
      },
      () => actif && setErreur(true),
    );
    return () => {
      actif = false;
    };
  }, [fichier]);

  if (erreur || !lue) {
    return (
      <div>
        <BarreTitre titre="Importer une facture">
          <Button variant="outline" onClick={annuler}>
            Retour
          </Button>
        </BarreTitre>
        <p className={erreur ? 'alerte' : 'aide'} role={erreur ? 'alert' : 'status'}>
          {erreur ? MESSAGE_ILLISIBLE : 'Lecture de ta facture…'}
        </p>
      </div>
    );
  }

  const { modele, trouve, mentions } = lue.proposition;
  const couleurs = [...new Set([modele.couleur ?? '', ...lue.couleurs])].filter(Boolean);
  const continuer = async (): Promise<void> => {
    let logo: Uint8Array | null = null;
    const style: ModeleEnregistre = { ...modele, couleur: couleur || modele.couleur };
    if (avecLogo && cadre) {
      const k = lue.echelle;
      const r = await decouper(lue.image, {
        x: cadre.x * k,
        y: cadre.y * k,
        l: cadre.l * k,
        h: cadre.h * k,
      });
      logo = r.png;
      const x = cadre.x + cadre.l / 2;
      style.logoPlace = x < 80 ? 'gauche' : x > 130 ? 'droite' : 'centre';
      style.logoLargeur = Math.round(Math.min(80, Math.max(15, cadre.l)));
      // un logo pris sur un bandeau de couleur garde ce fond : pas de cadre blanc autour
      style.logoFond = /^#[ef]/.test(r.fond);
    }
    reprendre({ style, logo, mentions, couleurs });
  };

  return (
    <div>
      <BarreTitre titre="Importer une facture" sousTitre={fichier.name}>
        <Button variant="outline" onClick={annuler}>
          Retour
        </Button>
        <Button onClick={() => void continuer()}>Reprendre ce style</Button>
      </BarreTitre>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-6 max-[1000px]:grid-cols-1">
        <div>
          <h3>Ce qui a été reconnu</h3>
          {trouve.length ? (
            <ul className="mt-0 mb-4 list-disc pl-5 text-sm" data-testid="style-trouve">
              {trouve.map((t) => (
                <li key={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</li>
              ))}
            </ul>
          ) : (
            <p className="aide">Rien de sûr : tu pourras tout régler à l’étape suivante.</p>
          )}
          <h3>Le logo</h3>
          <ChampCase>
            <Checkbox checked={avecLogo} onChange={(e) => setAvecLogo(e.target.checked)} />
            Reprendre le logo
          </ChampCase>
          {avecLogo && (
            <p className="aide">
              Déplace le cadre sur ton logo, et tire le rond en bas à droite pour l’agrandir.
            </p>
          )}
          {couleurs.length > 0 && (
            <>
              <h3>La couleur principale</h3>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Couleur principale">
                {couleurs.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Couleur ${c}`}
                    aria-pressed={c === couleur}
                    onClick={() => setCouleur(c)}
                    style={{ background: c }}
                    className={cn(
                      'focus-visible:outline-ring size-10 rounded-md border-[1.5px] outline-offset-2',
                      c === couleur
                        ? 'border-foreground outline-foreground outline-2'
                        : 'border-border',
                    )}
                  />
                ))}
              </div>
            </>
          )}
          <p className="aide mt-4">
            Ta facture est lue ici, dans ton navigateur : elle n’est ni envoyée ni gardée.
          </p>
        </div>
        <CadreLogo lue={lue} cadre={avecLogo ? cadre : null} changer={setCadre} />
      </div>
    </div>
  );
}
