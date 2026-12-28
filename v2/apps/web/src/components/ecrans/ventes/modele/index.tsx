'use client';

import {
  CLASSIQUE,
  EXEMPLES_MODELE,
  type ExempleModele,
  type LogoPdf,
  completerModele,
  garderClassique,
  lireLogo,
  modeleActif,
} from '@compta/engine';
import { useEffect, useMemo, useState } from 'react';
import { BarreTitre, BoutonFichiers } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { type Brouillon, EditeurModele, QUESTIONS } from './editeur';
import { ImporterStyle, type StyleRepris } from './importer';

const ACCEPTE_FACTURE = 'application/pdf,image/png,image/jpeg,image/webp';

/**
 * Les réglages en cours de chaque société, gardés si on change de page (pour
 * remplir son IBAN, par exemple). Ils disparaissent quand on ferme le site.
 */
const brouillons = new Map<string, Brouillon>();

/** Trois façons de commencer, dont celle de ne rien changer. */
function Choix({
  garde,
  importer,
  creer,
  garder,
  reprendre,
}: {
  /** La société a déjà choisi la présentation d'origine. */
  garde: boolean;
  importer: (f: File) => void;
  creer: (e: ExempleModele) => void;
  garder: () => void;
  /** Remet le modèle qui servait avant, s'il y en a eu un. */
  reprendre?: () => void;
}) {
  const [simple] = EXEMPLES_MODELE;
  return (
    <div data-testid="choix-modele">
      <BarreTitre
        titre="Modèle de facture"
        sousTitre="Choisis l’allure de tes factures et de tes devis. Une fois enregistré, le modèle sert à tous les suivants."
      />
      <div className="grid grid-cols-2 gap-4 max-[800px]:grid-cols-1">
        <section className="border-border flex flex-col items-start border p-5">
          <h3 className="mt-0">Importer une facture</h3>
          <p className="aide mt-0 flex-1">
            Tu as déjà une facture que tu aimes, en PDF ou en photo ? Son logo, ses couleurs et sa
            disposition sont repris, puis tu ajustes.
          </p>
          <BoutonFichiers
            accept={ACCEPTE_FACTURE}
            variante="default"
            choisir={([f]) => f && importer(f)}
            nom="import-modele"
          >
            Choisir ma facture
          </BoutonFichiers>
        </section>
        <section className="border-border flex flex-col items-start border p-5">
          <h3 className="mt-0">Créer mon modèle</h3>
          <p className="aide mt-0 flex-1">
            Pars d’une page simple et règle tout : logo, couleur, police, place des blocs, colonnes
            et textes. La facture change sous tes yeux.
          </p>
          <Button onClick={() => simple && creer(simple)}>Créer mon modèle</Button>
        </section>
      </div>
      <p className="mt-5 mb-0 flex flex-wrap items-center gap-3 text-sm">
        {garde ? (
          <>
            Pour l’instant, tes factures gardent la présentation de départ.
            {reprendre && (
              <Button variant="outline" size="sm" onClick={reprendre}>
                Reprendre mon modèle
              </Button>
            )}
          </>
        ) : (
          <>
            Tu ne veux rien changer ?
            <Button variant="outline" size="sm" onClick={garder}>
              Garder la présentation actuelle
            </Button>
          </>
        )}
      </p>
    </div>
  );
}

/** Ventes › Modèle de facture. */
export function ModeleDeFacture() {
  const { societeId, d, valider } = useDossier();
  const actif = useMemo(() => modeleActif(d), [d]);
  const [b, setB] = useState<Brouillon | null>(() => brouillons.get(societeId) ?? null);
  const [aLire, setALire] = useState<File | null>(null);
  const [logo, setLogo] = useState<{ id: string; image: LogoPdf | null } | null>(null);

  const changer = (suite: Brouillon | null): void => {
    if (suite?.modifie) brouillons.set(societeId, suite);
    else brouillons.delete(societeId);
    setB(suite);
  };

  const enCours: Brouillon | null =
    b ??
    (actif && {
      m: actif,
      logoNouveau: null,
      aRepondre: [],
      trouvees: [],
      couleurs: [actif.couleur],
      modifie: false,
    });

  const idLogo = enCours?.m.logo?.id ?? '';
  useEffect(() => {
    if (!idLogo) return;
    let voulu = true;
    void fetch(adresseFichier(idLogo), { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? lireLogo(new Uint8Array(await r.arrayBuffer())) : null))
      .catch(() => null)
      .then((image) => voulu && setLogo({ id: idLogo, image }));
    return () => {
      voulu = false;
    };
  }, [idLogo]);

  if (aLire) {
    const reprendre = (r: StyleRepris): void => {
      const avant = enCours;
      changer({
        // sans modèle, tout part de la facture ; sinon les textes déjà réglés restent
        m: completerModele(
          avant
            ? {
                ...avant.m,
                ...r.style,
                ...Object.fromEntries(
                  QUESTIONS.filter((c) => !avant.aRepondre.includes(c)).map((c) => [c, avant.m[c]]),
                ),
              }
            : r.style,
        ),
        logoNouveau: r.logo ?? avant?.logoNouveau ?? null,
        aRepondre: avant ? avant.aRepondre : [...QUESTIONS],
        trouvees: r.mentions,
        couleurs: r.couleurs,
        modifie: true,
      });
      setALire(null);
    };
    return (
      <ImporterStyle
        key={aLire.name + aLire.lastModified}
        fichier={aLire}
        annuler={() => setALire(null)}
        reprendre={reprendre}
      />
    );
  }

  if (!enCours) {
    const ancien = d.modeles.versions?.at(-1);
    return (
      <Choix
        garde={d.modeles.actif === CLASSIQUE}
        importer={setALire}
        creer={(e) =>
          changer({
            m: completerModele(e.style),
            logoNouveau: null,
            aRepondre: [...QUESTIONS],
            trouvees: [],
            couleurs: [],
            modifie: true,
          })
        }
        garder={() => void valider(garderClassique(d))}
        reprendre={
          ancien &&
          (() =>
            changer({
              m: completerModele(ancien),
              logoNouveau: null,
              aRepondre: [],
              trouvees: [],
              couleurs: [],
              modifie: true,
            }))
        }
      />
    );
  }

  return (
    <>
      <EditeurModele
        brouillon={enCours}
        changer={changer}
        logoEnregistre={logo?.id === idLogo ? logo.image : null}
        importer={setALire}
        quitter={() => changer(null)}
      />
      {actif && !enCours.modifie && (
        <p className="aide mt-6">
          Les factures déjà faites gardent leur présentation.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => void valider(garderClassique(d))}
          >
            Revenir à la présentation de départ
          </button>{' '}
          pour les prochaines.
        </p>
      )}
    </>
  );
}
