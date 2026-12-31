import {
  type PartSaisie,
  type RecupBis,
  TVA_POSSIBLE_BIS,
  compteVente,
  estDate,
  num,
  numeroCompte,
  pad,
  r2,
  texteCompte,
  tvaDe,
  tvaEnseigne,
} from '@compta/engine';

/**
 * Une date tapée au clavier, en AAAA-MM-JJ, ou une chaîne vide si elle n'existe pas. Ce qui n'est pas
 * tapé vient de la date d'avant : « 12 » garde le mois, « 12/3 » ou « 1203 » garde l'année.
 */
export function lireDateTapee(texte: string, avant: string): string {
  const t = texte.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return estDate(t) ? t : '';
  const colle = /^(\d{2})(\d{2})(\d{2}|\d{4})?$/.exec(t);
  const [j = '', m = '', a = '', ...trop] = colle ? colle.slice(1) : t.split(/[\s/.-]+/);
  if (trop.length || ![j, m, a].every((x) => /^\d*$/.test(x ?? '')) || !j) return '';
  const annee = !a ? avant.slice(0, 4) : a.length === 2 ? '20' + a : a;
  const date = `${annee}-${pad(m || avant.slice(5, 7))}-${pad(j)}`;
  return estDate(date) ? date : '';
}

/** Un montant tapé : « -45,90 » est une dépense et « +120 » un encaissement, quel que soit le sens choisi. */
export function lireMontantTape(texte: string, depense: boolean): number {
  const t = texte.trim();
  const n = r2(Math.abs(num(t.replace(/^[+-]/, ''))));
  return /^-/.test(t) || (depense && !t.startsWith('+')) ? -n : n;
}

/** Une part de la répartition, telle qu'elle est tapée. */
export interface PartTapee {
  compte: string;
  libelle: string;
  ttc: string;
  taux: number;
  tva: string;
  recup: RecupBis;
}

export const enTexte = (n: number): string => (n ? n.toFixed(2).replace('.', ',') : '');

export const enPart = (p: PartSaisie): PartTapee => ({
  compte: texteCompte(p.compte),
  libelle: p.libelle,
  ttc: enTexte(p.ttc),
  taux: p.taux,
  tva: enTexte(p.tva),
  recup: p.recup,
});

export const lirePart = (p: PartTapee): PartSaisie => ({
  compte: numeroCompte(p.compte),
  libelle: p.libelle,
  ttc: r2(num(p.ttc)),
  taux: p.taux,
  tva: r2(num(p.tva)),
  recup: p.recup,
});

/**
 * Une part après une frappe. La TVA suit le montant, le taux et la récupération ; choisir un compte
 * propose le taux qui va avec ce nom. Une TVA tapée à la main reste telle quelle.
 */
export function changerPart(p: PartTapee, suite: Partial<PartTapee>, nom: string): PartTapee {
  const s = { ...p, ...suite };
  if (suite.compte !== undefined) {
    const compte = numeroCompte(suite.compte);
    if (!compte || compte === numeroCompte(p.compte)) return s;
    if (!TVA_POSSIBLE_BIS.test(compte)) Object.assign(s, { taux: 0, recup: 'oui' });
    else {
      const T = tvaEnseigne(nom, compte);
      Object.assign(s, { taux: T.taux, recup: compteVente(compte) ? 'oui' : T.recup });
    }
  } else if (suite.ttc === undefined && suite.taux === undefined && suite.recup === undefined) {
    return s;
  }
  return { ...s, tva: enTexte(tvaDe(r2(num(s.ttc)), s.taux, s.recup)) };
}
