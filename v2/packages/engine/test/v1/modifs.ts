import type { Modification } from '../../src';
import type { Ecriture, V1 } from './charger';
import { copieJson } from './jeux';

const REGLAGES = {
  societe: 'config/societe',
  taux: 'config/taux',
  ouverture: 'config/ouverture',
  social: 'config/social',
  // réglage de la v2 : jamais utilisé dans une comparaison avec la v1
  fiscal: 'config/fiscal',
  modeles: 'config/modeles',
  situation: 'config/situation',
} as const;

/** Les modifications demandées par le moteur, écrites comme la v1 les envoie à sa base. */
export function enV1(modifs: readonly Modification[]): Ecriture[] {
  return copieJson(
    modifs.map((m): Ecriture => {
      switch (m.op) {
        case 'ajouter':
          return ['add', m.collection, m.donnees];
        case 'remplacer':
          return ['set', m.collection + '/' + m.id, m.donnees];
        case 'modifier':
          return ['update', m.collection + '/' + m.id, m.donnees];
        case 'supprimer':
          return ['delete', m.collection + '/' + m.id];
        case 'regler':
          return ['set', REGLAGES[m.reglage], m.donnees];
      }
    }),
  );
}

/**
 * Note tous les messages que la v1 affiche (à l'écran, le dernier remplace
 * les précédents). La fonction rendue donne les messages depuis son dernier appel.
 */
export function suivreMessages(v1: V1): () => string[] {
  v1.executer(`(() => {
    const bandeau = document.querySelector('#toast');
    const texte = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    globalThis.__messages = [];
    Object.defineProperty(bandeau, 'textContent', {
      configurable: true,
      get() { return texte.get.call(this); },
      set(v) { if (v !== '') globalThis.__messages.push(String(v)); texte.set.call(this, v); },
    });
  })()`);
  return () =>
    JSON.parse(v1.executer('JSON.stringify(__messages.splice(0))') as string) as string[];
}

/** Laisse la v1 finir ses enregistrements en cours. */
export const laisserFinir = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Le texte de chaque case d'un tableau de la v1 (une liste par ligne). */
export function casesV1(v1: V1, selecteur: string): string[][] {
  return JSON.parse(
    v1.executer(
      `JSON.stringify([...document.querySelectorAll(${JSON.stringify(selecteur + ' tbody tr')})].map((tr) => [...tr.cells].map((td) => td.textContent)))`,
    ) as string,
  ) as string[][];
}
