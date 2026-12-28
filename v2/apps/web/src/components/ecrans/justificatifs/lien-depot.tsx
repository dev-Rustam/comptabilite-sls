'use client';

import { LIEN_HEURES, clePersonne, personnesEntreprise } from '@compta/engine';
import { useEffect, useState } from 'react';
import { BoutonSupprimer } from '@/components/outils';
import { QrCode } from '@/components/qr-code';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, cheminSociete } from '@/lib/client/api';
import { adresseDuLien } from '@/lib/client/depot';
import { useDossier } from '@/lib/client/dossier';

interface Lien {
  id: string;
  nom: string;
  creeLe: string;
  expireLe: string;
  depots: number;
}

const quand = (iso: string): string =>
  new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Le lien qu'on vient de créer. Il n'est montré qu'ici : le serveur n'en garde que l'empreinte. */
function LienNeuf({ lien }: { lien: Lien & { jeton: string } }) {
  const dire = useMessage();
  const adresse = adresseDuLien(lien.jeton);
  const partage = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <div className="border-border mb-5 border p-4" data-testid="lien-neuf">
      <p className="mt-0 mb-3">
        <b>Lien prêt{lien.nom && ` pour ${lien.nom}`}.</b> Il marche jusqu’au {quand(lien.expireLe)}
        . Copie-le maintenant : il ne sera plus affiché ensuite.
      </p>
      <div className="flex flex-wrap items-start gap-4">
        <QrCode texte={adresse} taille={148} libelle="Code à scanner pour ouvrir le lien" />
        <div className="min-w-[220px] flex-1">
          <Input
            readOnly
            aria-label="Adresse du lien"
            value={adresse}
            onFocus={(e) => e.target.select()}
          />
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            <Button
              onClick={() => {
                navigator.clipboard.writeText(adresse).then(
                  () => dire('Lien copié'),
                  () => dire('Copie impossible : sélectionne l’adresse et copie-la'),
                );
              }}
            >
              Copier le lien
            </Button>
            {partage && (
              <Button
                variant="outline"
                onClick={() => {
                  navigator
                    .share({ title: 'Envoyer un justificatif', url: adresse })
                    .catch(() => undefined);
                }}
              >
                Partager
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Crée un lien de 24 heures pour un salarié en déplacement, et montre ceux qui sont ouverts. */
export function FenetreLienDepot({ fermer }: { fermer: () => void }) {
  const { societeId, d } = useDossier();
  const dire = useMessage();
  const [qui, setQui] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [neuf, setNeuf] = useState<(Lien & { jeton: string }) | null>(null);
  const [liens, setLiens] = useState<Lien[]>([]);
  const chemin = cheminSociete(societeId, '/liens-depot');

  useEffect(() => {
    // sans réponse, la fenêtre permet quand même de créer un lien
    appel<Lien[]>(chemin).then(setLiens, () => undefined);
  }, [chemin]);

  const faire = async (action: () => Promise<void>, echec: string): Promise<void> => {
    setEnvoi(true);
    try {
      await action();
      setLiens(await appel<Lien[]>(chemin));
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : echec);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre="Lien pour un salarié" ouverte fermer={fermer}>
      <p className="aide mt-0">
        Un salarié en déplacement envoie ses tickets depuis son téléphone, sans compte. Le lien
        marche {LIEN_HEURES} heures et ne montre rien de ta comptabilité.
      </p>
      {neuf && <LienNeuf key={neuf.id} lien={neuf} />}
      <Champ libelle="Pour qui ?">
        <Select value={qui} onChange={(e) => setQui(e.target.value)}>
          <option value="">Plusieurs personnes : chacune écrit son nom</option>
          {personnesEntreprise(d).map((g) => (
            <optgroup key={g.titre} label={g.titre}>
              {g.personnes.map((p) => (
                <option key={clePersonne(p)} value={clePersonne(p)}>
                  {p.nom}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Champ>
      {liens.length > 0 && (
        <>
          <h3>Liens ouverts</h3>
          <ul className="border-border mt-0 mb-4 list-none border p-0" data-testid="liens-ouverts">
            {liens.map((l) => (
              <li
                key={l.id}
                className="border-border flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-3.5 py-2.5 last:border-b-0"
              >
                <span className="min-w-[180px] flex-1">
                  <b>{l.nom || 'Plusieurs personnes'}</b>
                  <span className="text-muted-foreground block text-[13px]">
                    Jusqu’au {quand(l.expireLe)} ·{' '}
                    {l.depots
                      ? `${l.depots} justificatif${l.depots > 1 ? 's' : ''} reçu${l.depots > 1 ? 's' : ''}`
                      : 'rien reçu pour l’instant'}
                  </span>
                </span>
                <BoutonSupprimer
                  petit
                  texte="Arrêter"
                  confirmer="Confirmer"
                  supprimer={() =>
                    faire(async () => {
                      await appel(`${chemin}/${l.id}`, { methode: 'DELETE' });
                      if (neuf?.id === l.id) setNeuf(null);
                      dire('Lien arrêté');
                    }, 'Arrêt impossible')
                  }
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <BoutonsFenetre>
        <Button
          disabled={envoi}
          variant={neuf ? 'outline' : 'default'}
          onClick={() =>
            void faire(async () => {
              setNeuf(await appel(chemin, { corps: { personne: qui } }));
            }, 'Création impossible')
          }
        >
          {neuf ? 'Créer un autre lien' : 'Créer le lien'}
        </Button>
        <Button variant="outline" onClick={fermer}>
          Fermer
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}
