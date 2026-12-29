'use client';

import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';

export interface Tranche {
  cle: string;
  valeur: number;
  /** Part du cercle, en %. */
  pct: number;
  /** Couleurs de la tranche et du texte posé dessus. */
  fond: string;
  encre: string;
}

/** Sous cette part, le pourcentage ne tient plus dans la tranche : la légende le donne. */
const LISIBLE = 8;

interface Repere {
  cx?: number;
  cy?: number;
  midAngle?: number;
  outerRadius?: number;
  index?: number;
}

/**
 * Un camembert, le pourcentage dans chaque tranche. Il est décoratif pour un lecteur d'écran : la
 * légende à côté donne les noms et les montants, qui ne passent donc jamais par la couleur seule.
 */
export function Camembert({ tranches }: { tranches: readonly Tranche[] }) {
  const etiquette = ({ cx = 0, cy = 0, midAngle = 0, outerRadius = 0, index = -1 }: Repere) => {
    const t = tranches[index];
    if (!t || t.pct < LISIBLE) return null;
    const seule = tranches.length === 1;
    const angle = (-midAngle * Math.PI) / 180;
    const r = seule ? 0 : outerRadius * 0.64;
    return (
      <text
        x={cx + r * Math.cos(angle)}
        y={cy + r * Math.sin(angle)}
        fill={t.encre}
        fontSize={17}
        fontWeight={700}
        textAnchor="middle"
        dominantBaseline="central"
      >
        {t.pct} %
      </text>
    );
  };
  return (
    <div aria-hidden="true" className="aspect-square w-full" data-testid="camembert">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie
            data={[...tranches]}
            dataKey="valeur"
            nameKey="cle"
            // du haut, dans le sens des aiguilles d'une montre
            startAngle={90}
            endAngle={-270}
            outerRadius="100%"
            stroke="var(--background)"
            strokeWidth={tranches.length > 1 ? 2 : 0}
            isAnimationActive={false}
            labelLine={false}
            label={etiquette}
          >
            {tranches.map((t) => (
              <Cell key={t.cle} fill={t.fond} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
