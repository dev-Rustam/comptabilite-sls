'use client';

import { LIEN_HEURES, clePersonne, personnesEntreprise } from '@compta/engine';
import { useEffect, useState } from 'react';
import { LienPret, LiensOuverts, quand } from '@/components/liens';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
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
      {neuf && (
        <LienPret
          key={neuf.id}
          adresse={adresseDuLien(neuf.jeton)}
          partage="Envoyer un justificatif"
        >
          <b>Lien prêt{neuf.nom && ` pour ${neuf.nom}`}.</b> Il marche jusqu’au{' '}
          {quand(neuf.expireLe)}. Copie-le maintenant : il ne sera plus affiché ensuite.
        </LienPret>
      )}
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
          <LiensOuverts
            liens={liens.map((l) => ({
              id: l.id,
              nom: l.nom || 'Plusieurs personnes',
              detail:
                `Jusqu’au ${quand(l.expireLe)} · ` +
                (l.depots
                  ? `${l.depots} justificatif${l.depots > 1 ? 's' : ''} reçu${l.depots > 1 ? 's' : ''}`
                  : 'rien reçu pour l’instant'),
            }))}
            arreter={(id) =>
              faire(async () => {
                await appel(`${chemin}/${id}`, { methode: 'DELETE' });
                if (neuf?.id === id) setNeuf(null);
                dire('Lien arrêté');
              }, 'Arrêt impossible')
            }
          />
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
