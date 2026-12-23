'use client';

import { lireModele, matricule, modeleMatricule, regler } from '@compta/engine';
import { useState } from 'react';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';

/** Le modèle des matricules des salariés : un préfixe et un numéro, ou le numéro seul. */
export function Matricules() {
  const { d, enregistrer } = useDossier();
  const dire = useMessage();
  const depart = lireModele(d.cfg.matricule);
  const [forme, setForme] = useState(depart.prefixe ? 'prefixe' : 'numero');
  const [prefixe, setPrefixe] = useState(depart.prefixe || 'EMP');
  const [chiffres, setChiffres] = useState(String(depart.chiffres));
  const [envoi, setEnvoi] = useState(false);
  const modele = modeleMatricule(forme === 'prefixe' ? prefixe : '', Number(chiffres));

  return (
    <form
      className="mt-9 max-w-[760px]"
      aria-label="Matricules des salariés"
      onSubmit={(e) => {
        e.preventDefault();
        setEnvoi(true);
        void enregistrer([regler('societe', { ...d.cfg, matricule: modele })])
          .then((ok) => {
            if (ok) dire('Modèle de matricule enregistré');
          })
          .finally(() => setEnvoi(false));
      }}
    >
      <h2>Matricules des salariés</h2>
      <p className="aide">
        Le matricule est proposé à la création d&apos;un salarié et imprimé sur ses bulletins. Ceux
        déjà donnés ne changent pas.
      </p>
      <Grille colonnes={3}>
        <Champ libelle="Forme du matricule">
          <Select value={forme} onChange={(e) => setForme(e.target.value)}>
            <option value="prefixe">Un préfixe et un numéro</option>
            <option value="numero">Le numéro seul</option>
          </Select>
        </Champ>
        {forme === 'prefixe' && (
          <Champ libelle="Préfixe">
            <Input
              required
              maxLength={10}
              pattern="[A-Za-zÀ-ÿ0-9 _.\/\-]*[^0-9 ]"
              title="Des lettres, des chiffres ou - _ . / ; il ne finit pas par un chiffre"
              value={prefixe}
              onChange={(e) => setPrefixe(e.target.value)}
            />
          </Champ>
        )}
        <Champ libelle="Nombre de chiffres">
          <Select value={chiffres} onChange={(e) => setChiffres(e.target.value)}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </Champ>
      </Grille>
      <p className="aide" data-testid="exemple-matricule">
        Exemple : {matricule(modele, 1)}, {matricule(modele, 2)}, {matricule(modele, 3)}…
      </p>
      <Button type="submit" disabled={envoi}>
        Enregistrer le modèle
      </Button>
    </form>
  );
}
