/**
 * La feuille de note de frais d'une personne (nouveau, absent de la v1) : ses
 * dépenses rangées en quatre tableaux, prêtes à imprimer et à signer. Rien
 * n'est recalculé : le total est la somme de ses notes enregistrées.
 */
import { MOIS } from './dates';
import type { CompteFrais, LigneNote } from './notes-frais';
import { num, r2 } from './nombres';
import { cmp } from './texte';
import { dernierTrajet, estTrajet } from './trajets';
import type { Achat, Dossier, RubriqueFrais } from './types';
import { ventilationAchat } from './ventilation';

export const RUBRIQUES_FRAIS: readonly (readonly [RubriqueFrais, string])[] = [
  ['deplacement', 'Déplacement'],
  ['repas', 'Repas'],
  ['hebergement', 'Hébergement'],
  ['autres', 'Autres'],
];

/** Vrai si cette dépense est une nuit d'hôtel, d'après ce qui est écrit. */
export const estHebergement = (texte: string): boolean =>
  /h[oô]tel|nuit[ée]e|h[ée]bergement/i.test(texte);
const REPAS =
  /repas|restau|brasserie|d[ée]jeuner|d[îi]ner|petit[- ]d[ée]j|pizz|traiteur|boulangerie|sandwich/i;

/**
 * Le tableau où va une note : un trajet, le choix fait à la main, sinon ce que
 * disent le fournisseur, le libellé ou le compte.
 */
export function rubriqueFrais(a: Achat): RubriqueFrais {
  if (estTrajet(a)) return 'deplacement';
  const choix = a.detailFrais?.rubrique;
  if (choix && choix !== 'deplacement') return choix;
  const texte = `${a.fournisseur ?? ''} ${a.libelle ?? ''}`;
  if (estHebergement(texte)) return 'hebergement';
  if (REPAS.test(texte)) return 'repas';
  return ventilationAchat(a).some((l) => /^625[67]/.test(l.compte)) ? 'repas' : 'autres';
}

/** Une ligne d'un tableau. */
export interface LigneFeuille {
  id: string;
  date: string;
  texte: string;
  /** Kilomètres d'un trajet, sinon nombre de repas, de nuits… */
  quantite: number;
  /** Indemnité par kilomètre ou prix unitaire ; `null` si le partage ne tombe pas juste. */
  unite: number | null;
  total: number;
}

export interface TableauFeuille {
  cle: RubriqueFrais;
  titre: string;
  lignes: LigneFeuille[];
  total: number;
}

/** Le cadre du haut. Un champ vide n'est pas imprimé. */
export interface EnteteFeuille {
  poste: string;
  objet: string;
  /** AAAA-MM-JJ, ou AAAA-MM-JJTHH:MM. */
  depart: string;
  retour: string;
  vehicule: string;
}

export interface FeuilleFrais {
  nom: string;
  entete: EnteteFeuille;
  tableaux: TableauFeuille[];
  total: number;
  /** Ce que la société a déjà remboursé sur ces notes. */
  rembourse: number;
  /** Date imprimée en bas, à côté de la signature. */
  jour: string;
}

function ligne({ a, ttc }: LigneNote): LigneFeuille {
  const base = { id: a.id, date: a.date ?? '', total: ttc };
  if (estTrajet(a))
    return {
      ...base,
      texte: a.libelle ?? '',
      quantite: num(a.detailFrais?.km),
      unite: num(a.detailFrais?.taux),
    };
  const quantite = Math.max(1, Math.round(num(a.detailFrais?.quantite)));
  const unite = r2(ttc / quantite);
  return {
    ...base,
    texte: [a.fournisseur, a.libelle].filter(Boolean).join(' · '),
    quantite,
    unite: r2(unite * quantite) === ttc ? unite : null,
  };
}

/** Un choix de notes tout fait : celles à rembourser, ou celles d'un mois. */
export interface ChoixNotes {
  cle: string;
  texte: string;
  ids: string[];
}

/** Les choix proposés, le plus utile d'abord. */
export function choixNotes(c: CompteFrais): ChoixNotes[] {
  const mois = new Map<string, string[]>();
  for (const { a } of c.notes) {
    const m = (a.date ?? '').slice(0, 7);
    if (m) mois.set(m, [...(mois.get(m) ?? []), a.id]);
  }
  const ouvertes = c.notes.filter((n) => n.reste > 0).map((n) => n.a.id);
  return [
    ...(ouvertes.length ? [{ cle: 'ouvertes', texte: 'À rembourser', ids: ouvertes }] : []),
    ...[...mois]
      .sort(([a], [b]) => cmp(b, a))
      .map(([m, ids]) => {
        const nom = MOIS[+m.slice(5) - 1] ?? '';
        return {
          cle: m,
          texte: `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${m.slice(0, 4)}`,
          ids,
        };
      }),
    { cle: 'toutes', texte: 'Toutes ses notes', ids: c.notes.map((n) => n.a.id) },
  ];
}

/** Ce qu'on sait déjà de la personne : son poste et sa dernière voiture. */
export function enteteFeuille(d: Dossier, c: CompteFrais): EnteteFeuille {
  const { genre, id } = c.personne;
  const poste =
    genre === 'salarie'
      ? (d.salaries.find((s) => s.id === id)?.emploi ?? '')
      : genre === 'dirigeant'
        ? (String(d.cfg.dirigeant ?? '').split(',')[1] ?? '').trim() || c.role
        : genre === 'associe'
          ? c.role
          : '';
  return {
    poste: poste.trim(),
    objet: '',
    depart: '',
    retour: '',
    vehicule: dernierTrajet(c.notes.map((n) => n.a))?.detailFrais?.vehicule ?? '',
  };
}

/** La feuille de ces notes, de la plus ancienne à la plus récente. */
export function feuilleFrais(
  c: CompteFrais,
  ids: readonly string[],
  entete: EnteteFeuille,
  jour: string,
): FeuilleFrais {
  const notes = c.notes
    .filter((n) => ids.includes(n.a.id))
    .sort((x, y) => cmp(x.a.date ?? '', y.a.date ?? ''));
  const somme = (L: readonly number[]): number => r2(L.reduce((s, x) => s + x, 0));
  return {
    nom: c.personne.nom,
    entete,
    tableaux: RUBRIQUES_FRAIS.map(([cle, titre]): TableauFeuille => {
      const lignes = notes.filter((n) => rubriqueFrais(n.a) === cle).map(ligne);
      return { cle, titre, lignes, total: somme(lignes.map((l) => l.total)) };
    }).filter((t) => t.lignes.length),
    total: somme(notes.map((n) => n.ttc)),
    rembourse: somme(notes.map((n) => n.ttc - n.reste)),
    jour,
  };
}
