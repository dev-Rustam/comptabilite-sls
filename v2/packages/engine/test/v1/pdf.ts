import { jsPDF } from 'jspdf';
import type { FabriquePdf, ResultatPdf } from '../../src/pdf/surface';
import type { V1 } from './charger';

/**
 * Comparaison des PDF : la v1 et la v2 dessinent chacune avec le vrai jsPDF,
 * et chaque appel de dessin (texte, trait, couleur, police…) est noté. Deux
 * journaux identiques donnent deux PDF identiques.
 */

const noter = (valeur: unknown): string =>
  JSON.stringify(valeur, (_cle, v: unknown) =>
    v === undefined
      ? '∅'
      : typeof v === 'number' && !Number.isFinite(v)
        ? String(v)
        : Object.is(v, -0)
          ? '-0'
          : v,
  );

function surveiller(pdf: jsPDF, journal: string[]): jsPDF {
  return new Proxy(pdf, {
    get(cible, nom): unknown {
      const valeur = Reflect.get(cible, nom, cible) as unknown;
      if (typeof valeur !== 'function' || typeof nom !== 'string') return valeur;
      return (...args: unknown[]): unknown => {
        // le contenu du fichier final n'est pas noté : il porte la date de création
        journal.push(noter([nom, args]));
        return (valeur as (...a: unknown[]) => unknown).apply(cible, args);
      };
    },
  });
}

/** Une fabrique de PDF qui note tous les appels de dessin dans `journal`. */
export function fabrique(journal: string[]): FabriquePdf {
  return (options) => surveiller(new jsPDF(options), journal);
}

export interface PdfDessine {
  /** Nom du fichier proposé, ou `null` si rien n'a été créé. */
  nom: string | null;
  /** Message affiché à la place du PDF. */
  message: string;
  /** Tous les appels de dessin, dans l'ordre. */
  journal: string[];
}

/** Fait dessiner un PDF par la v1 (par exemple `comptesPdf()`). */
export function pdfV1(v1: V1, appel: string): PdfDessine {
  const journal: string[] = [];
  v1.fenetre.jspdf = {
    jsPDF: function (options: ConstructorParameters<typeof jsPDF>[0]) {
      return surveiller(new jsPDF(options), journal);
    },
  };
  v1.message();
  v1.telechargements();
  v1.executer(appel);
  const fichiers = v1.telechargements();
  return { nom: fichiers[0]?.filename ?? null, message: v1.message(), journal };
}

/** Fait dessiner un PDF par la v2. */
export function pdfV2(dessiner: (nouveau: FabriquePdf) => ResultatPdf): PdfDessine {
  const journal: string[] = [];
  const r = dessiner(fabrique(journal));
  if (!r.ok) return { nom: null, message: r.erreur, journal };
  r.pdf.output('arraybuffer');
  return { nom: r.nom, message: '', journal };
}
