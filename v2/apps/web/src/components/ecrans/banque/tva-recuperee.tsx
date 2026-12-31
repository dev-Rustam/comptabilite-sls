'use client';

import {
  type LigneBanque,
  bankTva,
  deduireTva,
  recuperationBanque,
  reglerTvaCarburant,
  utilitaires,
} from '@compta/engine';
import { EncartTva } from '@/components/tva-recuperee';
import { Card, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useDossier } from '@/lib/client/dossier';

/**
 * Pourquoi la TVA d'une opération n'est pas déduite en entier. Rien si elle a plusieurs comptes : la TVA
 * de chacun y est tapée.
 */
export function TvaRecuperee({ b }: { b: LigneBanque }) {
  const { d } = useDossier();
  const R = recuperationBanque(d, b);
  if (R.recup === 'oui' || (b.ventilation?.length ?? 0) > 1) return null;
  return (
    <EncartTva R={{ ...R, deduite: bankTva(d, b) }} deduire={(tva) => deduireTva(d, b, tva)} />
  );
}

/** Voitures ou utilitaires : la part de TVA récupérée sur chaque plein. */
export function ReglageCarburant() {
  const { d, moi, droits, valider } = useDossier();
  return (
    <Card className="mt-6">
      <CardTitle className="mt-0">TVA du carburant</CardTitle>
      <p className="aide">
        Elle se récupère à 80 % pour une voiture, en entier pour un utilitaire. Ce choix vaut pour
        tous les pleins : ceux de Banque, les achats et les notes de frais, trimestres passés
        compris. Pour un véhicule à part, ouvre l&apos;opération ou l&apos;achat : tu y changes sa
        TVA.
      </p>
      <Champ libelle="Les véhicules de la société" className="max-w-[320px]">
        <Select
          value={utilitaires(d.cfg) ? '100' : '80'}
          disabled={moi.lecture}
          onChange={(e) =>
            void valider(reglerTvaCarburant(d, e.target.value === '100' ? 100 : 80, droits))
          }
        >
          <option value="80">Des voitures : 80 %</option>
          <option value="100">Des utilitaires : 100 %</option>
        </Select>
      </Champ>
    </Card>
  );
}
