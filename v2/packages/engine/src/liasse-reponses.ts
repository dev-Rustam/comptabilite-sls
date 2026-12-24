/**
 * Les réponses aux questions de la liasse et les cases corrigées à la main,
 * rangées par année dans le dossier fiscal (v2).
 */
import { type Modification, regler } from './modifications';
import { type Nombre, num } from './nombres';
import type { ConfigFiscale, Dossier, ReponseFiscale } from './types';

/** Ce qui est vrai d'une année à l'autre : la réponse vaut jusqu'à la prochaine. */
const DURABLES = /^(impot|filiales|voiture:.*)$/;

/** La réponse donnée pour cette année (ou, pour ce qui ne change pas, la dernière donnée avant). */
export function reponseFiscale(
  F: Readonly<ConfigFiscale>,
  annee: number,
  cle: string,
): ReponseFiscale | null {
  let trouvee: ReponseFiscale | null = null;
  for (const r of F.reponses ?? []) {
    if (r.cle !== cle) continue;
    const a = num(r.annee);
    if (a === annee) return r;
    if (DURABLES.test(cle) && a < annee && (!trouvee || a > num(trouvee.annee))) trouvee = r;
  }
  return trouvee;
}

/** Le montant d'une réponse : 0 sans réponse, ou si la réponse est « non ». */
export function montantReponse(F: Readonly<ConfigFiscale>, annee: number, cle: string): number {
  const r = reponseFiscale(F, annee, cle);
  return r && r.texte !== 'non' ? num(r.montant) : 0;
}

/** Les cases corrigées à la main pour cette année : `A068` → montant. */
export function casesCorrigees(F: Readonly<ConfigFiscale>, annee: number): Map<string, number> {
  return new Map(
    (F.reponses ?? [])
      .filter((r) => num(r.annee) === annee && r.cle?.startsWith('case:'))
      .map((r) => [(r.cle as string).slice(5), num(r.montant)]),
  );
}

/**
 * Remplace des réponses d'une année.
 *
 * @param effacer clé d'une réponse à retirer, avec ses montants (`immosdepart` et `immosdepart:…`)
 */
export function avecReponses(
  F: Readonly<ConfigFiscale>,
  annee: number,
  effacer: readonly string[],
  nouvelles: readonly { cle: string; montant?: Nombre; texte?: string; source: string }[],
): ConfigFiscale {
  const partie = (cle: string): boolean =>
    effacer.some((e) => cle === e || cle.startsWith(e + ':')) ||
    nouvelles.some((n) => n.cle === cle);
  const reponses: ReponseFiscale[] = [
    ...(F.reponses ?? []).filter((r) => num(r.annee) !== annee || !partie(r.cle ?? '')),
    ...nouvelles.map((n) => ({
      annee,
      cle: n.cle,
      ...(n.montant === undefined ? {} : { montant: n.montant }),
      ...(n.texte === undefined ? {} : { texte: n.texte }),
      source: n.source,
    })),
  ];
  return { ...F, reponses };
}

/** Les lignes à enregistrer pour une réponse : son choix, puis ses montants (clé vide : le sien). */
export const lignesReponse = (
  cle: string,
  choix: string,
  montants: Readonly<Record<string, number>>,
  source: string,
): { cle: string; montant?: number; texte?: string; source: string }[] => [
  { cle, texte: choix, ...('' in montants ? { montant: num(montants['']) } : {}), source },
  ...Object.entries(montants)
    .filter(([m, v]) => m && num(v))
    .map(([m, v]) => ({ cle: `${cle}:${m}`, montant: num(v), source })),
];

/** Corrige une case de la liasse, ou remet le montant calculé (`montant` à `null`). */
export function corrigerCase(
  d: Dossier,
  annee: number,
  cle: string,
  montant: number | null,
): Modification {
  const c = 'case:' + cle;
  return regler(
    'fiscal',
    avecReponses(
      d.fiscal,
      annee,
      [c],
      montant === null ? [] : [{ cle: c, montant, source: 'saisie' }],
    ),
  );
}
