/**
 * Relier à la main un ou plusieurs paiements de la banque à un achat, ou des
 * encaissements à une facture de vente : ce qui est proposé, puis ce qui est
 * enregistré. Ajouté par la v2 ; le lien posé sur la ligne est celui de la v1.
 */
import { addDays } from './dates';
import { toleranceEncaissement } from './encaissements';
import { modifier, type Modification, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { ecartPaiements, paye, presque, type PaiementPropose } from './paiements';
import { sansVentilation } from './plan-comptable';
import { cmp, eur, normTxt } from './texte';
import { buyT, invT } from './totaux';
import type { Achat, Dossier, Facture, LigneBanque } from './types';

/** Mots d'un nom qui ne désignent personne. */
const COMMUNS = new Set(['sas', 'sarl', 'sasu', 'eurl', 'sci', 'ltd', 'the', 'les', 'des', 'and']);

const mots = (t: unknown): string[] =>
  normTxt(t)
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length > 2 && !COMMUNS.has(m));

/** Du plus récent au plus ancien. */
const recents = (L: LigneBanque[]): LigneBanque[] =>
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
  },
): PaiementPropose[] {
  const noms = mots(o.nom);
  const debut = o.date ? addDays(o.date, -120) : '';
  const fin = o.date ? addDays(o.date, 180) : '9999';
  return lignes
    .filter((b) => String(b.date) >= debut && String(b.date) <= fin)
    .flatMap((b): PaiementPropose[] => {
      const m = o.montant(b);
      const libelle = mots(b.libelle);
      const nomme = noms.some((n) => libelle.includes(n));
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

/** Les dépenses qu'on peut relier à cet achat : celles qui ne paient pas déjà autre chose. */
export const paiementsPossiblesAchat = (d: Dossier, a: Pick<Achat, 'id'>): LigneBanque[] =>
  recents(
    d.banque.filter(
      (b) =>
        num(b.montant) < 0 &&
        (!b.lien || b.lien.type === 'other' || (b.lien.type === 'buy' && b.lien.id === a.id)),
    ),
  );

export const proposerPaiementsAchat = (d: Dossier, a: Achat): PaiementPropose[] =>
  noterPaiements(paiementsPossiblesAchat(d, a), {
    du: buyT(a).paye,
    nom: a.fournisseur,
    date: a.date,
    montant: paye,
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
  const E = ecartPaiements(buyT(a).paye, choisis);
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

// ───────────── Factures de vente ─────────────

/** Les factures qu'un encaissement paie (la v1 en met plusieurs dans `ids`). */
const facturesPayees = (b: LigneBanque): string[] =>
  b.lien?.type === 'inv' ? [...new Set([b.lien.id, ...(b.lien.ids ?? [])])] : [];

export const encaissementsFacture = (d: Dossier, f: Pick<Facture, 'id'>): LigneBanque[] =>
  d.banque.filter((b) => facturesPayees(b).includes(f.id));

/** Les encaissements qu'on peut relier à cette facture : ceux qui n'en paient pas déjà une autre. */
export const encaissementsPossibles = (d: Dossier, f: Pick<Facture, 'id'>): LigneBanque[] =>
  recents(
    d.banque.filter((b) => {
      const F = facturesPayees(b);
      return num(b.montant) > 0 && b.lien?.type !== 'buy' && (!F.length || F.includes(f.id));
    }),
  );

/** Le montant reçu par une ligne d'encaissement. */
export const recu = (b: LigneBanque): number => r2(num(b.montant));

export const proposerEncaissements = (d: Dossier, f: Facture): PaiementPropose[] =>
  noterPaiements(encaissementsPossibles(d, f), {
    du: invT(f).ttc,
    nom: f.client,
    date: f.date,
    montant: recu,
    raisonNom: 'nom du client',
  });

/**
 * Relie ces encaissements à la facture. Elle devient payée à la date du
 * dernier, sauf s'il manque plus que l'écart accepté par la v1 : un acompte ne
 * la solde pas.
 */
export function relierEncaissements(
  d: Dossier,
  f: Facture,
  ids: readonly string[],
): ResultatSaisie {
  const possibles = encaissementsPossibles(d, f);
  if (ids.some((id) => !possibles.some((b) => b.id === id)))
    return { ok: false, message: 'Un de ces encaissements paie déjà une autre facture' };
  const avant = encaissementsFacture(d, f);
  const choisis = possibles.filter((b) => ids.includes(b.id));
  const du = invT(f).ttc;
  const E = ecartPaiements(du, choisis, recu);
  const soldee = choisis.length > 0 && E.ecart <= toleranceEncaissement(du);
  const retires = avant.filter((b) => !ids.includes(b.id));
  // un virement retiré qui payait aussi d'autres factures continue de payer les autres
  const delier = (b: LigneBanque): Modification => {
    const reste = facturesPayees(b).filter((id) => id !== f.id);
    return modifier('banque', b.id, {
      lien: reste[0] ? { type: 'inv', id: reste[0], ids: reste } : null,
      ...sansVentilation(b),
    });
  };
  const derniere = choisis
    .map((b) => String(b.date))
    .sort(cmp)
    .at(-1);
  return {
    ok: true,
    modifications: [
      ...retires.map(delier),
      ...choisis
        .filter((b) => !avant.includes(b))
        .map((b) =>
          modifier('banque', b.id, { lien: { type: 'inv', id: f.id }, ...sansVentilation(b) }),
        ),
      modifier('factures', f.id, {
        payee: soldee,
        datePaiement: soldee ? derniere : '',
      }),
    ],
    message: !choisis.length
      ? 'Lien retiré : la facture redevient à encaisser'
      : (choisis.length > 1 ? 'Encaissements reliés' : 'Encaissement relié') +
        ' à la facture' +
        (E.ecart ? ' · ' + E.etiquette.texte.toLowerCase() : '') +
        (soldee ? '' : ', elle reste à encaisser'),
  };
}
