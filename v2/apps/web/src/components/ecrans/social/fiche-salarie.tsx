'use client';

import {
  type ChampFiche,
  type Salarie,
  enregistrerFiche,
  ficheComplete,
  messagesPaie,
  supprimer,
} from '@compta/engine';
import { useState } from 'react';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { estAdministrateur } from '@/lib/types';

/** Fiche d'un salarié : les champs de la v1 et ceux du bulletin de la v2, par groupe. */
export function FicheSalarie({ salarie, fermer }: { salarie: Salarie | null; fermer: () => void }) {
  const { d, moi, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const superAdmin = estAdministrateur(moi);
  const [fiche] = useState(() => ficheComplete(d, salarie));
  const [saisie, setSaisie] = useState<Record<string, string>>(() =>
    Object.fromEntries(fiche.groupes.flatMap((g) => g.champs.map((c) => [c.cle, c.valeur]))),
  );
  /** Un administrateur corrige une faute de frappe dans un champ définitif. */
  const [corrige, setCorrige] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const verrous = fiche.groupes.some((g) => g.champs.some((c) => c.verrouille));

  const champ = (c: ChampFiche) => {
    const valeur = saisie[c.cle] ?? '';
    const changer = (e: { target: { value: string } }): void =>
      setSaisie((s) => ({ ...s, [c.cle]: e.target.value }));
    const ferme = c.verrouille && !corrige;
    return (
      <Champ key={c.cle} libelle={ferme ? `${c.libelle} (définitif)` : c.libelle}>
        {c.options ? (
          <Select value={valeur} onChange={changer} disabled={ferme}>
            {c.options.map(([v, l]) => (
              <option key={v} value={v}>
                {l || '—'}
              </option>
            ))}
          </Select>
        ) : (
          <Input
            type={c.type === 'date' ? 'date' : 'text'}
            inputMode={c.type === 'nombre' ? 'decimal' : undefined}
            required={c.requis}
            disabled={ferme}
            value={valeur}
            onChange={changer}
          />
        )}
      </Champ>
    );
  };

  return (
    <Fenetre titre={fiche.titre} ouverte fermer={fermer} large>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          void valider(enregistrerFiche(d, salarie, saisie, superAdmin))
            .then((ok) => {
              if (ok) fermer();
            })
            .finally(() => setEnvoi(false));
        }}
      >
        <p className="aide">
          Le matricule, la date d&apos;entrée, la date de naissance et le n° de Sécurité sociale
          deviennent définitifs une fois enregistrés.
          {verrous &&
            (superAdmin ? (
              !corrige && (
                <>
                  {' '}
                  <button type="button" className="underline" onClick={() => setCorrige(true)}>
                    Corriger une faute de frappe
                  </button>
                </>
              )
            ) : (
              <> Un administrateur peut corriger une faute de frappe.</>
            ))}
        </p>
        {fiche.groupes.map((g) => (
          <section key={g.titre} aria-label={g.titre}>
            <h3 className="mt-4 mb-2">{g.titre}</h3>
            {g.aide && <p className="aide">{g.aide}</p>}
            <Grille colonnes={2}>{g.champs.map(champ)}</Grille>
          </section>
        ))}
        <BoutonsFenetre
          droite={
            salarie && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('salaries', salarie.id)])) {
                    dire(messagesPaie.salarieSupprime);
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            {fiche.bouton}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}
