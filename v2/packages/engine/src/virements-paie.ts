/** Le ou les virements d'un salaire : retrouvés tout seuls, ou choisis à la main (ajouté par la v2). */
import { addDays, endOfMonth, frDate } from './dates';
import { payT } from './ecritures';
import { modifier, type ResultatSaisie } from './modifications';
import { num } from './nombres';
import { ecartPaiements, paye, presque, type PaiementPropose } from './paiements';
import type { Etiquette } from './social';
import { cmp, eur, normTxt } from './texte';
import type { Bulletin, Dossier, LigneBanque } from './types';

/** Les virements choisis à la main pour d'autres bulletins : ils ne servent qu'une fois. */
const pris = (d: Dossier, x: Pick<Bulletin, 'id'>): Set<string> =>
  new Set(d.paie.flatMap((p) => (p.id === x.id ? [] : (p.virements ?? []))));

export interface VirementsBulletin {
  lignes: LigneBanque[];
  /** Vrai s'ils ont été choisis à la main. */
  choisis: boolean;
  etat: Etiquette;
}

/**
 * Les virements d'un bulletin : ceux choisis à la main, sinon celui que la v1
 * retrouve (même montant net à un centime près, entre le début du mois payé et
 * 20 jours après la fin du mois).
 */
export function virementsBulletin(d: Dossier, x: Bulletin): VirementsBulletin {
  const net = payT(x).net;
  const choisis = (x.virements ?? []).flatMap((id) => d.banque.find((b) => b.id === id) ?? []);
  if (choisis.length) {
    const E = ecartPaiements(net, choisis);
    const texte =
      choisis.length > 1 ? `${choisis.length} virements` : 'Relié le ' + frDate(choisis[0]?.date);
    return {
      lignes: choisis,
      choisis: true,
      etat: E.ecart
        ? { niveau: 'alerte', texte: texte + ' · ' + E.etiquette.texte.toLowerCase() }
        : { niveau: 'ok', texte },
    };
  }
  const mois = x.mois;
  const ailleurs = pris(d, x);
  const auto = mois
    ? d.banque.find(
        (b) =>
          num(b.montant) < 0 &&
          !ailleurs.has(b.id) &&
          Math.abs(-num(b.montant) - net) < 0.011 &&
          String(b.date).slice(0, 7) >= mois &&
          String(b.date) <= addDays(endOfMonth(mois), 20),
      )
    : undefined;
  return {
    lignes: auto ? [auto] : [],
    choisis: false,
    etat: auto
      ? { niveau: 'ok', texte: 'Trouvé le ' + frDate(auto.date) }
      : { niveau: 'neutre', texte: 'Pas trouvé' },
  };
}

/** Les paiements qu'on peut encore relier à ce bulletin, du plus récent au plus ancien. */
export function virementsPossibles(d: Dossier, x: Bulletin): LigneBanque[] {
  const ailleurs = pris(d, x);
  return d.banque
    .filter((b) => num(b.montant) < 0 && !ailleurs.has(b.id))
    .sort((a, b) => cmp(String(b.date), String(a.date)));
}

/**
 * Propose les virements qui peuvent payer ce salaire : même montant ou presque,
 * nom du salarié dans le libellé, paiement déjà classé en salaire. Seulement du
 * début du mois payé à trois mois après sa fin.
 */
export function proposerVirements(d: Dossier, x: Bulletin): PaiementPropose[] {
  const mois = x.mois;
  if (!mois) return [];
  const net = payT(x).net;
  const mots = (t: unknown): string[] => normTxt(t).split(/[^a-z0-9]+/);
  const noms = mots(x.salarie).filter((m) => m.length > 2);
  const fin = addDays(endOfMonth(mois), 92);
  return virementsPossibles(d, x)
    .filter((b) => String(b.date) >= mois + '-01' && String(b.date) <= fin)
    .flatMap((b): PaiementPropose[] => {
      let note = 0;
      const raisons: string[] = [];
      const m = paye(b);
      if (Math.abs(m - net) < 0.011) {
        note += 100;
        raisons.push('même montant');
      } else if (presque(net, m)) {
        note += 50;
        raisons.push('à ' + eur(Math.abs(m - net)) + ' près');
      }
      const libelle = mots(b.libelle);
      if (noms.some((n) => libelle.includes(n))) {
        note += 60;
        raisons.push('nom du salarié');
      }
      if (b.lien?.type === 'other' && b.lien.id === 'salaire') {
        note += 30;
        raisons.push('classé en salaire');
      }
      return note ? [{ b, note, raisons }] : [];
    })
    .sort((a, b) => b.note - a.note || cmp(String(a.b.date), String(b.b.date)))
    .slice(0, 10);
}

/**
 * Relie des virements à un bulletin (aucun : le lien est retiré). Ceux qui
 * n'étaient pas classés en banque le sont en « Salaires » (compte 421).
 */
export function relierVirements(d: Dossier, x: Bulletin, ids: readonly string[]): ResultatSaisie {
  const libres = new Set(virementsPossibles(d, x).map((b) => b.id));
  if (ids.some((id) => !libres.has(id))) {
    return { ok: false, message: 'Un de ces paiements est déjà relié à un autre bulletin' };
  }
  const aClasser = d.banque.filter((b) => ids.includes(b.id) && !b.lien);
  return {
    ok: true,
    modifications: [
      modifier('paie', x.id, { virements: [...ids] }),
      ...aClasser.map((b) => modifier('banque', b.id, { lien: { type: 'other', id: 'salaire' } })),
    ],
    message: ids.length
      ? ids.length > 1
        ? 'Virements reliés au bulletin'
        : 'Virement relié au bulletin'
      : 'Lien retiré',
  };
}
