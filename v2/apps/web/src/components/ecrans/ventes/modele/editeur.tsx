'use client';

import {
  type CleMention,
  type Devis,
  type Facture,
  type GenreClient,
  type LogoPdf,
  MENTIONS,
  type ModeleFacture,
  type ZoneFacture,
  aEnregistrer,
  documentApercu,
  dessinerFacture,
  enregistrerModele,
  lireLogo,
  refusModele,
} from '@compta/engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BarreTitre } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { enPng, ouvrirImage } from '@/lib/client/images';
import { rangerFichier } from '@/lib/client/lecture';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ApercuFacture } from './apercu';
import { Mentions } from './mentions';
import {
  type Groupe,
  ReglagesBlocs,
  ReglagesExemple,
  ReglagesLogo,
  ReglagesSociete,
  ReglagesStyle,
  ReglagesTableau,
  Volet,
} from './reglages';

/** Ce qu'on est en train de régler. */
export interface Brouillon {
  m: ModeleFacture;
  /** Le logo choisi, pas encore envoyé ; il ne part qu'avec l'enregistrement. */
  logoNouveau: Uint8Array | null;
  aRepondre: CleMention[];
  /** Phrases lues sur la facture importée. */
  trouvees: CleMention[];
  couleurs: string[];
  modifie: boolean;
}

const COULEURS = ['#0b0b0b', '#1f4e79', '#0f766e', '#7a1f2b', '#b45309', '#b8f5d0'];

const GROUPE_DE: Readonly<Record<ZoneFacture, Groupe>> = {
  logo: 'logo',
  societe: 'societe',
  titre: 'blocs',
  client: 'blocs',
  tableau: 'tableau',
  totaux: 'style',
  reglement: 'textes',
  message: 'textes',
  mentions: 'textes',
};

const LOGO_REFUSE =
  'Cette image ne s’ouvre pas. Choisis un logo en PNG ou en JPG, par exemple une capture d’écran.';

const pluriel = (n: number): string => `${n} question${n > 1 ? 's' : ''}`;

/** Les réglages à gauche, la vraie facture à droite. */
export function EditeurModele({
  brouillon: b,
  changer,
  logoEnregistre,
  importer,
  quitter,
}: {
  brouillon: Brouillon;
  changer: (b: Brouillon) => void;
  /** Le logo déjà rangé, relu pour l'aperçu. */
  logoEnregistre: LogoPdf | null;
  importer: (f: File) => void;
  /** Abandonne ce qui n'est pas enregistré. */
  quitter: () => void;
}) {
  const { societeId, d, aujourdhui, valider } = useDossier();
  const dire = useMessage();
  const [groupe, setGroupe] = useState<Groupe | ''>(b.aRepondre.length ? 'textes' : 'exemple');
  const [vue, setVue] = useState<'reglages' | 'apercu'>('reglages');
  const [genre, setGenre] = useState<'facture' | 'devis'>('facture');
  const [client, setClient] = useState<GenreClient>('pro');
  const [refusLogo, setRefusLogo] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const reglages = useRef<HTMLDivElement>(null);
  const { m } = b;

  const poser = (suite: Partial<ModeleFacture>): void =>
    changer({ ...b, m: { ...m, ...suite }, modifie: true });

  // quitter le site avec des réglages non enregistrés : le navigateur demande confirmation
  useEffect(() => {
    if (!b.modifie) return;
    const retenir = (e: BeforeUnloadEvent): void => e.preventDefault();
    window.addEventListener('beforeunload', retenir);
    return () => window.removeEventListener('beforeunload', retenir);
  }, [b.modifie]);

  const { logoNouveau } = b;
  const dessiner = useCallback(
    (nouveau: Parameters<typeof dessinerFacture>[0]) => {
      const isDev = genre === 'devis';
      const f: Facture | Devis = { ...documentApercu(d, isDev, aujourdhui), clientGenre: client };
      const logo = logoNouveau ? lireLogo(logoNouveau) : m.logo ? logoEnregistre : null;
      return dessinerFacture(nouveau, {
        cfg: d.cfg,
        modele: logo ? { ...m, logo: m.logo ?? { id: 'nouveau' } } : m,
        f,
        isDev,
        logo,
      });
    },
    [d, aujourdhui, genre, client, m, logoNouveau, logoEnregistre],
  );

  const ouvrir = (g: Groupe): void => {
    setGroupe(g);
    setVue('reglages');
    // le volet s'ouvre d'abord, puis on y va
    requestAnimationFrame(() => {
      const volet = reglages.current?.querySelector<HTMLElement>(`[data-groupe="${g}"]`);
      volet?.scrollIntoView({ block: 'nearest' });
      volet?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
  };

  const choisirLogo = async (fichier: File): Promise<void> => {
    try {
      const { image, largeur, hauteur } = await ouvrirImage(fichier);
      const png = await enPng(image, largeur, hauteur);
      if (!lireLogo(png)) throw new Error('logo refusé');
      setRefusLogo('');
      changer({ ...b, logoNouveau: png, modifie: true });
    } catch {
      setRefusLogo(LOGO_REFUSE);
    }
  };

  const enregistrer = async (): Promise<void> => {
    if (b.aRepondre.length) {
      dire(
        `Réponds d’abord à ${b.aRepondre.length > 1 ? `ces ${pluriel(b.aRepondre.length)}` : 'cette question'}`,
      );
      ouvrir('textes');
      return;
    }
    const refus = refusModele(aEnregistrer(m, null));
    if (refus) {
      dire(refus);
      return;
    }
    setEnvoi(true);
    try {
      const logo = b.logoNouveau
        ? await rangerFichier(
            societeId,
            new File([new Uint8Array(b.logoNouveau)], 'logo.png', { type: 'image/png' }),
          )
        : m.logo;
      if (await valider(enregistrerModele(d, aEnregistrer(m, logo)))) quitter();
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Le logo n’a pas pu être envoyé');
    } finally {
      setEnvoi(false);
    }
  };

  const reste = b.aRepondre.length;
  const volet = (g: Groupe) => ({
    ouvert: groupe === g,
    basculer: () => setGroupe((avant) => (avant === g ? '' : g)),
  });
  const manque = [d.cfg.nom, d.cfg.siret].some((v) => !v);

  return (
    <div data-testid="editeur-modele">
      <BarreTitre
        titre="Modèle de facture"
        sousTitre={
          b.modifie
            ? 'Modifications non enregistrées'
            : 'Tes prochaines factures et tes prochains devis suivent ce modèle.'
        }
      >
        {b.modifie && (
          <Button variant="outline" onClick={quitter} disabled={envoi}>
            Annuler
          </Button>
        )}
        <Button onClick={() => void enregistrer()} disabled={envoi || !b.modifie}>
          {envoi ? 'Enregistrement…' : 'Enregistrer le modèle'}
        </Button>
      </BarreTitre>
      <Segments
        libelle="Partie affichée"
        className="min-[1001px]:hidden"
        choix={[
          ['reglages', 'Réglages'],
          ['apercu', 'Aperçu'],
        ]}
        valeur={vue}
        choisir={setVue}
      />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-start gap-6 max-[1000px]:grid-cols-1">
        <div
          ref={reglages}
          data-testid="reglages-modele"
          className={cn('border-border border-t', vue !== 'reglages' && 'max-[1000px]:hidden')}
        >
          <div data-groupe="exemple">
            <Volet nom="Point de départ" {...volet('exemple')}>
              <ReglagesExemple m={m} poser={poser} importer={importer} />
            </Volet>
          </div>
          <div data-groupe="logo">
            <Volet nom="Logo" {...volet('logo')}>
              <ReglagesLogo
                m={m}
                changer={poser}
                avecLogo={!!b.logoNouveau || !!m.logo}
                choisir={(f) => void choisirLogo(f)}
                enlever={() =>
                  changer({ ...b, m: { ...m, logo: null }, logoNouveau: null, modifie: true })
                }
                refus={refusLogo}
              />
            </Volet>
          </div>
          <div data-groupe="style">
            <Volet nom="Couleur et police" {...volet('style')}>
              <ReglagesStyle
                m={m}
                changer={poser}
                couleurs={[...new Set([...b.couleurs, ...COULEURS])].slice(0, 10)}
              />
            </Volet>
          </div>
          <div data-groupe="blocs">
            <Volet nom="Place des blocs" {...volet('blocs')}>
              <ReglagesBlocs m={m} changer={poser} />
            </Volet>
          </div>
          <div data-groupe="tableau">
            <Volet nom="Tableau" {...volet('tableau')}>
              <ReglagesTableau m={m} changer={poser} />
            </Volet>
          </div>
          <div data-groupe="textes">
            <Volet
              nom="Conditions et textes"
              signal={reste ? pluriel(reste) : undefined}
              {...volet('textes')}
            >
              <Mentions
                m={m}
                cfg={d.cfg}
                aRepondre={b.aRepondre}
                trouvees={b.trouvees}
                changer={(cle, mention) => poser({ [cle]: { ...m[cle], ...mention } })}
                repondre={(cle, actif) =>
                  changer({
                    ...b,
                    m: { ...m, [cle]: { ...m[cle], actif } },
                    aRepondre: b.aRepondre.filter((c) => c !== cle),
                    modifie: true,
                  })
                }
              />
            </Volet>
          </div>
          <div data-groupe="societe">
            <Volet
              nom="Ta société"
              signal={manque ? 'à compléter' : undefined}
              {...volet('societe')}
            >
              <ReglagesSociete cfg={d.cfg} adresse={adressePage(societeId, 'societe')} />
            </Volet>
          </div>
        </div>
        <div className={cn('min-w-0', vue !== 'apercu' && 'max-[1000px]:hidden')}>
          <div className="flex flex-wrap gap-x-5">
            <Segments
              libelle="Document montré"
              choix={[
                ['facture', 'Facture'],
                ['devis', 'Devis'],
              ]}
              valeur={genre}
              choisir={setGenre}
            />
            <Segments
              libelle="Client de l’aperçu"
              choix={[
                ['pro', 'Pour un professionnel'],
                ['particulier', 'Pour un particulier'],
              ]}
              valeur={client}
              choisir={setClient}
            />
          </div>
          <p className="aide mt-0">Clique sur une partie de la facture pour la régler.</p>
          <ApercuFacture dessiner={dessiner} choisir={(z) => ouvrir(GROUPE_DE[z])} />
        </div>
      </div>
    </div>
  );
}

/** Toutes les questions, dans l'ordre : elles sont posées à la création d'un modèle. */
export const QUESTIONS: readonly CleMention[] = MENTIONS.map((x) => x.cle);
