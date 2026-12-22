'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';

/** « Ajouter une société » (super administrateurs) : elle s'ouvre dans un nouvel onglet du navigateur. */
export function NouvelleSociete({ ouverte, fermer }: { ouverte: boolean; fermer: () => void }) {
  const dire = useMessage();
  const [nom, setNom] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const creer = async (): Promise<void> => {
    // l'onglet est ouvert tout de suite, pendant le clic : sinon le navigateur le bloquerait
    const onglet = window.open('about:blank', '_blank');
    setEnvoi(true);
    try {
      const { id } = await appel<{ id: string }>('/societes', { corps: { nom: nom.trim() } });
      setNom('');
      fermer();
      if (onglet) onglet.location.href = `/s/${id}/societe`;
      else window.location.assign(`/s/${id}/societe`);
    } catch (e) {
      onglet?.close();
      dire(e instanceof ErreurApi ? e.message : 'Création impossible');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre="Ajouter une société" ouverte={ouverte} fermer={fermer}>
      <p className="aide">
        Elle aura sa propre comptabilité, ses factures, sa banque et sa paie. Elle s&apos;ouvre dans
        un nouvel onglet : complète ensuite l&apos;onglet Société avec son SIRET.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void creer();
        }}
      >
        <Champ libelle="Nom de la société">
          <Input value={nom} onChange={(e) => setNom(e.target.value)} required maxLength={120} />
        </Champ>
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            Créer et ouvrir
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}
