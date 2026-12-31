import type { Dossier, Modification } from '../src';

/** Applique les réglages rendus par le moteur, comme le fait l'API. */
export function appliquer(d: Dossier, M: readonly Modification[]): Dossier {
  const n = { ...d };
  for (const m of M) {
    if (m.op === 'regler') {
      const cle = (
        {
          societe: 'cfg',
          ouverture: 'ouv',
          fiscal: 'fiscal',
          modeles: 'modeles',
          situation: 'situation',
        } as const
      )[m.reglage as 'societe' | 'ouverture' | 'fiscal' | 'modeles' | 'situation'];
      (n as Record<string, unknown>)[cle] = m.donnees;
    } else if (m.op === 'ajouter') {
      (n as unknown as Record<string, unknown[]>)[m.collection] = [
        ...n[m.collection],
        { id: 'n' + n[m.collection].length, ...m.donnees },
      ];
    } else if (m.op === 'remplacer') {
      const L: readonly { id: string }[] = n[m.collection];
      const fiche = { id: m.id, ...m.donnees };
      (n as unknown as Record<string, unknown[]>)[m.collection] = L.some((x) => x.id === m.id)
        ? L.map((x) => (x.id === m.id ? fiche : x))
        : [...L, fiche];
    } else if (m.op === 'modifier') {
      (n as unknown as Record<string, unknown[]>)[m.collection] = n[m.collection].map((x) =>
        x.id === m.id ? { ...x, ...m.donnees } : x,
      );
    } else {
      (n as unknown as Record<string, unknown[]>)[m.collection] = n[m.collection].filter(
        (x) => x.id !== m.id,
      );
    }
  }
  return n;
}
