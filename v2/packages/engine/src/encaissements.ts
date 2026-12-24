/**
 * Encaissements : relie tout seul chaque facture de vente à son virement
 * (`08-listes-ventes` de la v1).
 */
import { addDays, frDate, inYear } from './dates';
import { num, r2 } from './nombres';
import type { Etiquette } from './social';
import { cmp, eur, normTxt } from './texte';
import { invT } from './totaux';
import type { Dossier, Facture, LigneBanque, Lien } from './types';

/** Une facture (ou plusieurs du même client) et le ou les virements qui la paient. */
export interface Encaissement {
  f: Facture;
  /** Les factures payées par un seul virement, s'il y en a plusieurs. */
  fs?: Facture[];
  bs: LigneBanque[];
  /** Les virements qui en payaient déjà une partie (v2). */
  avant?: LigneBanque[];
}

/** Mots d'une raison sociale qui ne désignent pas le client. */
const MOTS_SOCIETE = ['sas', 'sarl', 'sasu', 'eurl', 'france', 'societe', 'ets'];

/** Écart accepté entre une facture et son encaissement (règle de la v1) : 0,2 %, 1 € au plus. */
export const toleranceEncaissement = (ttc: number): number =>
  Math.max(0.011, Math.min(1, ttc * 0.002));

/** Un encaissement que le rapprochement automatique peut prendre : à classer, ou classé en vente. */
export const encaissementLibre = (b: LigneBanque): boolean =>
  num(b.montant) > 0 &&
  // une opération ventilée à la main n'est jamais reclassée toute seule
  (b.ventilation?.length ?? 0) < 2 &&
  (!b.lien || (b.lien.type === 'other' && (b.lien.id === 'ventes' || b.lien.id === 'autre')));

/**
 * Le virement tombe entre 4 mois avant et 6 mois après la facture, et tu ne
 * l'as pas déjà retiré de cette facture (v2).
 */
export const memeEpoque = (b: LigneBanque, f: Facture): boolean =>
  !f.ecartes?.includes(b.id) &&
  (b.date as string) >= addDays(f.date as string, -120) &&
  (b.date as string) <= addDays(f.date as string, 180);

/** Le nom du client se lit dans le libellé (règle de la v1). */
export const porteLeNom = (b: LigneBanque, f: Facture): boolean =>
  normTxt(f.client)
    .split(' ')
    .filter((w) => w.length > 2 && !MOTS_SOCIETE.includes(w))
    .some((w) => normTxt(b.libelle).includes(w));

export const joursEntre = (b: LigneBanque, f: Facture): number =>
  Math.abs((Date.parse(b.date as string) - Date.parse(f.date as string)) / 864e5);

/**
 * Retrouve les encaissements des factures de vente pas encore reliées :
 * 1. un virement = une facture (même TTC, à l'arrondi près) ;
 * 2. une facture payée en plusieurs virements (acomptes) du même client ;
 * 3. un virement qui paie plusieurs factures du même client.
 *
 * Le virement doit tomber entre 4 mois avant et 6 mois après la facture. Les
 * encaissements déjà classés en vente sont réutilisés : une vente n'est
 * jamais comptée deux fois.
 */
export function salesMatches(d: Dossier): Encaissement[] {
  const linkB = d.banque.filter((b) => b.lien && b.lien.type === 'inv');
  const usedB = new Set(linkB.map((b) => b.id));
  const linked = new Set(
    linkB.flatMap((b) => [(b.lien as Lien).id, ...((b.lien as Lien).ids || [])]),
  );
  const out: Encaissement[] = [];
  const free = (b: LigneBanque): boolean => !usedB.has(b.id) && encaissementLibre(b);
  const inWin = memeEpoque;
  const nameSc = (b: LigneBanque, f: Facture): number => (porteLeNom(b, f) ? 1 : 0);
  const dist = joursEntre;
  const open = d.factures
    .filter((f) => !linked.has(f.id) && invT(f).ttc > 0)
    .sort((a, b) => cmp(String(a.date), String(b.date)));
  const done = new Set<string>();
  // 1. un virement = une facture (montant TTC, à l'arrondi près)
  open.forEach((f) => {
    const t = invT(f).ttc;
    const C = d.banque.filter(
      (b) =>
        free(b) &&
        !usedB.has(b.id) &&
        inWin(b, f) &&
        Math.abs(num(b.montant) - t) <= toleranceEncaissement(t),
    );
    if (!C.length) return;
    C.sort((a, b) => nameSc(b, f) - nameSc(a, f) || dist(a, f) - dist(b, f));
    const b = C[0] as LigneBanque;
    usedB.add(b.id);
    done.add(f.id);
    out.push({ f, bs: [b] });
  });
  // 2. une facture payée en plusieurs virements (acomptes), même client dans le libellé
  open
    .filter((f) => !done.has(f.id))
    .forEach((f) => {
      const t = invT(f).ttc;
      const C = d.banque
        .filter(
          (b) => free(b) && !usedB.has(b.id) && inWin(b, f) && nameSc(b, f) && num(b.montant) < t,
        )
        .slice(0, 12);
      const find = (
        k: number,
        start: number,
        sum: number,
        acc: LigneBanque[],
      ): LigneBanque[] | null => {
        if (acc.length >= 2 && Math.abs(sum - t) <= 0.011) return acc;
        if (acc.length >= k) return null;
        for (let i = start; i < C.length; i++) {
          const c = C[i] as LigneBanque;
          const r = find(k, i + 1, r2(sum + num(c.montant)), [...acc, c]);
          if (r) return r;
        }
        return null;
      };
      const r = find(4, 0, 0, []);
      if (r) {
        r.forEach((b) => usedB.add(b.id));
        done.add(f.id);
        out.push({ f, bs: r });
      }
    });
  // 3. un virement qui paie plusieurs factures du même client
  d.banque
    .filter((b) => free(b) && !usedB.has(b.id))
    .forEach((b) => {
      const F = open.filter((f) => !done.has(f.id) && inWin(b, f) && nameSc(b, f)).slice(0, 10);
      const t = num(b.montant);
      const find = (start: number, sum: number, acc: Facture[]): Facture[] | null => {
        if (acc.length >= 2 && Math.abs(sum - t) <= 0.011) return acc;
        if (acc.length >= 5) return null;
        for (let i = start; i < F.length; i++) {
          const f = F[i] as Facture;
          const r = find(i + 1, r2(sum + invT(f).ttc), [...acc, f]);
          if (r) return r;
        }
        return null;
      };
      const r = find(0, 0, []);
      if (r) {
        usedB.add(b.id);
        r.forEach((f) => done.add(f.id));
        out.push({ f: r[0] as Facture, fs: r, bs: [b] });
      }
    });
  return out;
}

/** Ce qu'il faut enregistrer pour relier les encaissements retrouvés. */
export interface EncaissementsAuto {
  /** Lignes de banque à relier, dans l'ordre. */
  banque: { id: string; lien: Lien }[];
  /** Factures à marquer payées, dans l'ordre. */
  factures: { id: string; payee: true; datePaiement: string | undefined }[];
  /** Les enregistrements, dans l'ordre exact de la v1. */
  ecritures: (
    | { collection: 'banque'; id: string; donnees: { lien: Lien } }
    | {
        collection: 'factures';
        id: string;
        donnees: { payee: true; datePaiement: string | undefined };
      }
  )[];
  message: string;
}

/** Relie les encaissements retrouvés par la règle de la v1 ; `null` s'il n'y a rien à relier. */
export const encaissementsAuto = (d: Dossier): EncaissementsAuto | null =>
  enregistrerEncaissements(salesMatches(d));

/**
 * Relie ces encaissements : chaque virement est rattaché à sa ou ses factures,
 * et chaque facture est marquée payée à la date du dernier virement.
 */
export function enregistrerEncaissements(M: readonly Encaissement[]): EncaissementsAuto | null {
  if (!M.length) return null;
  const R: EncaissementsAuto = { banque: [], factures: [], ecritures: [], message: '' };
  for (const m of M) {
    const fs = m.fs || [m.f];
    for (const b of m.bs) {
      const lien: Lien = {
        type: 'inv',
        id: (fs[0] as Facture).id,
        ids: fs.map((f) => f.id),
        auto: true,
      };
      R.banque.push({ id: b.id, lien });
      R.ecritures.push({ collection: 'banque', id: b.id, donnees: { lien } });
    }
    const last = [...(m.avant ?? []), ...m.bs]
      .map((b) => b.date)
      .sort()
      .pop();
    for (const f of fs) {
      R.factures.push({ id: f.id, payee: true, datePaiement: last });
      R.ecritures.push({
        collection: 'factures',
        id: f.id,
        donnees: { payee: true, datePaiement: last },
      });
    }
  }
  const s = M.length > 1 ? 's' : '';
  R.message =
    M.length +
    ' encaissement' +
    s +
    ' relié' +
    s +
    ' à ' +
    (M.length > 1 ? 'leurs factures' : 'sa facture') +
    ' de vente';
  return R;
}

/** Une facture de vente de l'année et son encaissement en banque. */
export interface VenteEncaissee {
  f: Facture;
  ttc: number;
  /** Les virements reliés à la facture. */
  banque: LigneBanque[];
  etat: Etiquette;
}

/**
 * Les factures de vente de l'année (les plus récentes d'abord) avec leur
 * encaissement, et les encaissements en banque qui n'ont pas de facture.
 */
export function ventesEncaissees(
  d: Dossier,
  y: number,
): {
  ventes: VenteEncaissee[];
  /** Encaissements de l'année sans facture de vente. */
  sansFacture: LigneBanque[];
  /** Phrase d'alerte, vide s'il n'y a pas d'encaissement sans facture. */
  alerte: string;
} {
  const L = d.factures
    .filter((f) => inYear(f.date, y))
    .sort((a, b) => cmp(String(b.date), String(a.date)));
  const enc = d.banque.filter(
    (b) =>
      inYear(b.date, y) &&
      num(b.montant) > 0 &&
      (!b.lien || (b.lien.type === 'other' && ['ventes', 'autre'].includes(b.lien.id))),
  );
  const ventes = L.map((f): VenteEncaissee => {
    const BB = d.banque.filter(
      (x) =>
        x.lien &&
        x.lien.type === 'inv' &&
        (x.lien.id === f.id || (x.lien.ids || []).includes(f.id)),
    );
    const etat: Etiquette = BB.length
      ? { niveau: 'ok', texte: 'Reçu le ' + BB.map((x) => frDate(x.date)).join(', ') }
      : f.payee
        ? { niveau: 'neutre', texte: 'Payée, virement pas trouvé' }
        : { niveau: 'alerte', texte: 'Pas encore reçu' };
    return { f, ttc: invT(f).ttc, banque: BB, etat };
  });
  const s = enc.length > 1 ? 's' : '';
  const alerte = enc.length
    ? `${enc.length} encaissement${s} en banque sans facture de vente (${eur(enc.reduce((acc, b) => acc + num(b.montant), 0))}) : ${enc
        .slice(0, 6)
        .map((b) => frDate(b.date) + ' ' + b.libelle + ' ' + eur(num(b.montant)))
        .join(
          ' · ',
        )}${enc.length > 6 ? '…' : ''}. Ajoute la facture dans Ventes : elle se reliera toute seule si le montant TTC est le même.`
    : '';
  return { ventes, sansFacture: enc, alerte };
}
