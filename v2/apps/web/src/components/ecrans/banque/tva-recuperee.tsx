'use client';

import {
  type LigneBanque,
  bankTva,
  deduireTva,
  eur,
  recuperationBanque,
  reglerTvaCarburant,
  utilitaires,
} from '@compta/engine';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useDossier } from '@/lib/client/dossier';

/**
 * Un billet de train, une nuit d'hôtel ou un plein : pourquoi la TVA n'est pas déduite en entier, et
 * de quoi en décider autrement. Rien pour les autres dépenses, ni quand l'opération est répartie sur
 * plusieurs comptes : la TVA de chacun y est tapée.
 */
export function TvaRecuperee({ b }: { b: LigneBanque }) {
  const { d, moi, valider } = useDossier();
  const [envoi, setEnvoi] = useState(false);
  const { lue, permise, recup, note } = recuperationBanque(d, b);
  if (recup === 'oui' || (b.ventilation?.length ?? 0) > 1) return null;
  const deduite = bankTva(d, b);
  const choisie = deduite !== permise;
  const cible = choisie ? permise : lue;
  return (
    <section
      aria-label="TVA récupérée"
      data-testid="tva-recuperee"
      className="border-border mt-4 border p-3 text-sm"
    >
      <p className="m-0">
        TVA de la facture : {eur(lue)} · <b>déduite : {eur(deduite)}</b>
      </p>
      <p className="aide mt-1 mb-0">
        {choisie && 'Tu as choisi ce montant. '}
        {note.charAt(0).toUpperCase() + note.slice(1)}.
      </p>
      {!moi.lecture && (
        <Button
          variant="outline"
          size="sm"
          className="mt-2"
          disabled={envoi}
          onClick={() => {
            setEnvoi(true);
            void valider(deduireTva(d, b, cible)).finally(() => setEnvoi(false));
          }}
        >
          {choisie ? `Suivre la règle (${eur(cible)})` : `Tout récupérer (${eur(cible)})`}
        </Button>
      )}
    </section>
  );
}

/** Voitures ou utilitaires : la part de TVA récupérée sur chaque plein. */
export function ReglageCarburant() {
  const { d, moi, valider } = useDossier();
  return (
    <Card className="mt-6">
      <CardTitle className="mt-0">TVA du carburant</CardTitle>
      <p className="aide">
        Elle se récupère à 80 % pour une voiture, en entier pour un utilitaire. Ce choix vaut pour
        tous les pleins, trimestres passés compris. Pour un véhicule à part, ouvre l&apos;opération
        : tu y changes sa TVA.
      </p>
      <Champ libelle="Les véhicules de la société" className="max-w-[320px]">
        <Select
          value={utilitaires(d.cfg) ? '100' : '80'}
          disabled={moi.lecture}
          onChange={(e) =>
            void valider(reglerTvaCarburant(d.cfg, e.target.value === '100' ? 100 : 80))
          }
        >
          <option value="80">Des voitures : 80 %</option>
          <option value="100">Des utilitaires : 100 %</option>
        </Select>
      </Champ>
    </Card>
  );
}
