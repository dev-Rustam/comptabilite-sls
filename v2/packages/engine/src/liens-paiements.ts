/**
 * Relier à la main un ou plusieurs paiements de la banque à un achat : ce qui
 * est proposé, puis ce qui est enregistré. Ajouté par la v2 ; le lien posé sur
 * la ligne est celui de la v1. Les ventes sont dans `reglements-ventes.ts`.
 */
import { addDays } from './dates';
import { modifier, type ResultatSaisie } from './modifications';
import { r2 } from './nombres';
import { ecartPaiements, paye, presque, recu, type PaiementPropose } from './paiements';
import { sansVentilation } from './plan-comptable';
import { cmp, eur, normTxt } from './texte';
import { buyT } from './totaux';
import type { Achat, Dossier, LigneBanque } from './types';

/** Mots d'un nom qui ne désignent personne. */
const COMMUNS = new Set(['sas', 'sarl', 'sasu', 'eurl', 'sci', 'ltd', 'the', 'les', 'des', 'and']);

export const motsDuNom = (t: unknown): string[] =>
  normTxt(t)
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length > 2 && !COMMUNS.has(m));

/** Les mots de chaque opération, gardés : la même liste est relue pour chaque facture. */
const MOTS_LUS = new WeakMap<LigneBanque, ReadonlySet<string>>();
function motsDe(b: LigneBanque): ReadonlySet<string> {
  let M = MOTS_LUS.get(b);
  if (!M) {
    M = new Set([...motsDuNom(b.libelle), ...motsDuNom(b.tiers)]);
    MOTS_LUS.set(b, M);
  }
  return M;
}

/** Du plus récent au plus ancien. */
export const recents = (L: LigneBanque[]): LigneBanque[] =>
  L.sort((a, b) => cmp(String(b.date), String(a.date)));

/**
 * Note des paiements d'après leur montant et leur libellé, dans une fenêtre de
 * dates. Un paiement plus petit que le montant dû n'est proposé que si le nom
 * s'y trouve : ce peut être un acompte ou une partie du règlement.
 */
export function noterPaiements(
  lignes: readonly LigneBanque[],
  o: {
    du: number;
    nom: unknown;
    date: string | undefined;
    montant: (b: LigneBanque) => number;
    raisonNom: string;
    /** Vrai : le même montant au même nom est aussi proposé longtemps après. */
    enRetard?: boolean;
  },
): PaiementPropose[] {
  const noms = motsDuNom(o.nom);
  const debut = o.date ? addDays(o.date, -120) : '';
  const fin = o.date ? addDays(o.date, 180) : '9999';
  return lignes
    .filter((b) => String(b.date) >= debut && (o.enRetard || String(b.date) <= fin))
    .flatMap((b): PaiementPropose[] => {
      const m = o.montant(b);
      const nomme = noms.some((n) => motsDe(b).has(n));
      if (String(b.date) > fin && !(nomme && Math.abs(m - o.du) < 0.011)) return [];
      let note = 0;
      const raisons: string[] = [];
      if (Math.abs(m - o.du) < 0.011) {
        note += 100;
        raisons.push('même montant');
      } else if (presque(o.du, m)) {
        note += 50;
        raisons.push('à ' + eur(r2(Math.abs(m - o.du))) + ' près');
      } else if (!nomme || m > o.du) return [];
      if (nomme) {
        note += 60;
        raisons.push(o.raisonNom);
      }
      // un paiement déjà classé dans un compte peut être le bon, mais passe après
      if (b.lien) note -= 10;
      return [{ b, note, raisons }];
    })
    .sort((a, b) => b.note - a.note || cmp(String(b.b.date), String(a.b.date)))
    .slice(0, 12);
}

// ───────────── Achats ─────────────

/** Les paiements reliés à un achat. */
export const paiementsAchat = (d: Dossier, a: Pick<Achat, 'id'>): LigneBanque[] =>
  d.banque.filter((b) => b.lien?.type === 'buy' && b.lien.id === a.id);

/** Ce qu'une ligne de banque règle d'un achat : une dépense, ou l'argent rendu pour un avoir. */
const regle = (a: Pick<Achat, 'avoir'>): ((b: LigneBanque) => number) => (a.avoir ? recu : paye);

/** Les avoirs qui réduisent cet achat sans avoir été remboursés à part (v2). */
export const avoirsDeduits = (d: Dossier, a: Pick<Achat, 'id'>): number =>
  r2(
    d.achats
      .filter((x) => x.avoir && x.avoirDe === a.id && !paiementsAchat(d, x).length)
      .reduce((s, x) => s - buyT(x).paye, 0),
  );

/**
 * Ce qui est à payer pour un achat, ses avoirs déduits. Pour un avoir, ce que
 * le fournisseur doit rendre. Une facture déjà payée en entier reste payée en
 * entier : c'est alors son avoir qui attend un remboursement.
 */
export function duAchat(d: Dossier, a: Achat): number {
  const total = buyT(a).paye;
  if (a.avoir) return r2(-total);
  const deduits = avoirsDeduits(d, a);
  if (!deduits) return total;
  const deja = paiementsAchat(d, a).reduce((s, b) => s + paye(b), 0);
  return r2(Math.max(Math.min(deja, total), total - deduits, 0));
}

/** Ce que paient des lignes de banque, comparé à ce qui est dû pour un achat. */
export const ecartAchat = (d: Dossier, a: Achat, lignes: readonly LigneBanque[]) =>
  ecartPaiements(duAchat(d, a), lignes, regle(a));

/**
 * Où en est un avoir : « deduit » d'une facture pas encore payée, « rembourse »,
 * ou « attendu » si le fournisseur doit encore rendre l'argent.
 */
export function suiteAvoir(d: Dossier, a: Achat): 'deduit' | 'rembourse' | 'attendu' {
  if (paiementsAchat(d, a).length) return 'rembourse';
  const f = a.avoirDe ? d.achats.find((x) => x.id === a.avoirDe && !x.avoir) : undefined;
  if (!f || f.avance) return 'attendu';
  const verse = paiementsAchat(d, f).reduce((s, b) => s + paye(b), 0);
  return verse + avoirsDeduits(d, f) > buyT(f).paye + 0.011 ? 'attendu' : 'deduit';
}

/** Vrai si aucun paiement n'est à chercher : une note de frais, un avoir déduit, une facture annulée. */
export const achatSansPaiement = (d: Dossier, a: Achat): boolean =>
  a.avoir ? suiteAvoir(d, a) === 'deduit' : !!a.avance || (!!avoirsDeduits(d, a) && !duAchat(d, a));

/** Les lignes qu'on peut relier à cet achat : celles qui ne règlent pas déjà autre chose. */
export const paiementsPossiblesAchat = (
  d: Dossier,
  a: Pick<Achat, 'id' | 'avoir'>,
): LigneBanque[] =>
  recents(
    d.banque.filter(
      (b) =>
        regle(a)(b) > 0 &&
        (!b.lien || b.lien.type === 'other' || (b.lien.type === 'buy' && b.lien.id === a.id)),
    ),
  );

export const proposerPaiementsAchat = (d: Dossier, a: Achat): PaiementPropose[] =>
  noterPaiements(paiementsPossiblesAchat(d, a), {
    du: duAchat(d, a),
    nom: a.fournisseur,
    date: a.date,
    montant: regle(a),
    raisonNom: 'nom du fournisseur',
  });

/**
 * Retient les paiements que tu décoches (et oublie ceux que tu recoches), pour
 * que le rapprochement automatique ne les remette pas. `{}` si rien ne change.
 */
export function ecarter(
  x: Pick<Achat, 'ecartes'>,
  avant: readonly LigneBanque[],
  ids: readonly string[],
): Pick<Achat, 'ecartes'> {
  const deja = x.ecartes ?? [];
  const ecartes = [...new Set([...deja, ...avant.map((b) => b.id)])].filter(
    (id) => !ids.includes(id),
  );
  return ecartes.join() === deja.join() ? {} : { ecartes };
}

/** Relie ces paiements, et seulement eux, à l'achat (aucun : le lien est retiré). */
export function relierPaiementsAchat(d: Dossier, a: Achat, ids: readonly string[]): ResultatSaisie {
  const possibles = paiementsPossiblesAchat(d, a);
  if (ids.some((id) => !possibles.some((b) => b.id === id)))
    return { ok: false, message: 'Un de ces paiements paie déjà autre chose' };
  const avant = paiementsAchat(d, a);
  const choisis = possibles.filter((b) => ids.includes(b.id));
  const E = ecartAchat(d, a, choisis);
  const retenu = ecarter(a, avant, ids);
  return {
    ok: true,
    modifications: [
      ...(retenu.ecartes ? [modifier('achats', a.id, retenu)] : []),
      ...avant
        .filter((b) => !ids.includes(b.id))
        .map((b) => modifier('banque', b.id, { lien: null, ...sansVentilation(b) })),
      ...choisis
        .filter((b) => !avant.includes(b))
        .map((b) =>
          modifier('banque', b.id, { lien: { type: 'buy', id: a.id }, ...sansVentilation(b) }),
        ),
    ],
    message: !choisis.length
      ? 'Lien retiré'
      : (choisis.length > 1 ? 'Paiements reliés' : 'Paiement relié') +
        " à l'achat" +
        (E.ecart ? ' · ' + E.etiquette.texte.toLowerCase() : ''),
  };
}
