'use client';

import { eur } from '@compta/engine';
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from 'recharts';

export interface MoisBarres {
  nom: string;
  /** Petite ligne sous le nom du mois (« net 120,00 € »). */
  note?: string;
  a: number;
  b: number;
}

interface Graduation {
  x?: number | string;
  y?: number | string;
  payload?: { index?: number; value?: unknown };
}

const montant = (v: unknown): string => eur(typeof v === 'number' ? v : Number(v) || 0);

/**
 * Deux barres par mois, comme en v1 : la première pleine (encre), la seconde
 * pâle (encre à 28 %), avec le montant au bout de chaque barre.
 *
 * Les mêmes chiffres sont aussi donnés dans un tableau invisible à l'écran,
 * pour les lecteurs d'écran.
 */
export function BarresMois({
  mois,
  noms,
  fines = false,
}: {
  mois: MoisBarres[];
  /** Légende des deux barres. */
  noms: readonly [string, string];
  /** Barres plus fines (écran Résultat). */
  fines?: boolean;
}) {
  const max = Math.max(1, ...mois.map((m) => Math.max(m.a, m.b)));
  const epaisseur = fines ? 8 : 12;
  const avecNote = mois.some((m) => m.note);
  const hauteurLigne = fines ? 40 : 56;

  const etiquette = ({ x = 0, y = 0, payload }: Graduation) => {
    const m = mois[payload?.index ?? -1];
    return (
      <text x={Number(x) - 84} y={Number(y)} fontSize={15} fill="var(--foreground)">
        <tspan fontWeight={700} dy={avecNote ? -3 : 5}>
          {m?.nom}
        </tspan>
        {m?.note && (
          <tspan x={Number(x) - 84} dy={17} fontSize={13} fill="var(--muted-foreground)">
            {m.note}
          </tspan>
        )}
      </text>
    );
  };

  return (
    <div>
      <div className="text-muted-foreground mb-2 flex flex-wrap gap-4 text-[13px]">
        <span>
          <b className="bg-foreground mr-1.5 inline-block size-2.5" />
          {noms[0]}
        </span>
        <span>
          <b className="bg-encre-pale mr-1.5 inline-block size-2.5" />
          {noms[1]}
        </span>
      </div>
      <div aria-hidden="true" style={{ height: mois.length * hauteurLigne }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            layout="vertical"
            data={mois}
            margin={{ top: 0, right: 104, bottom: 0, left: 0 }}
            barGap={4}
            accessibilityLayer={false}
          >
            <XAxis type="number" hide domain={[0, max]} allowDataOverflow />
            <YAxis
              type="category"
              dataKey="nom"
              width={92}
              tickLine={false}
              axisLine={false}
              interval={0}
              tick={etiquette}
            />
            <Bar
              dataKey="a"
              fill="var(--foreground)"
              barSize={epaisseur}
              minPointSize={2}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="a"
                position="right"
                formatter={montant}
                fontSize={13}
                fill="var(--foreground)"
              />
            </Bar>
            <Bar
              dataKey="b"
              fill="var(--encre-pale)"
              barSize={epaisseur}
              minPointSize={2}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="b"
                position="right"
                formatter={montant}
                fontSize={13}
                fill="var(--foreground)"
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* un tableau ne se réduit pas à 1 px : c'est son enveloppe qui le cache, sans élargir la page */}
      <div className="sr-only">
        <table>
          <caption>
            {noms[0]} et {noms[1]}, mois par mois
          </caption>
          <thead>
            <tr>
              <th>Mois</th>
              <th>{noms[0]}</th>
              <th>{noms[1]}</th>
            </tr>
          </thead>
          <tbody>
            {mois.map((m) => (
              <tr key={m.nom}>
                <th scope="row">
                  {m.nom}
                  {m.note ? ` (${m.note})` : ''}
                </th>
                <td>{eur(m.a)}</td>
                <td>{eur(m.b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
