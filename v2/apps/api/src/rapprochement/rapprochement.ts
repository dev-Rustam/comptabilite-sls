import {
  type Dossier,
  type LigneBanque,
  type Modification,
  type Piece,
  payeParPersonne,
} from '@compta/engine';

/**
 * Rapprochement automatique fait par le serveur : il fait concorder les
 * factures déposées et les paiements de la banque. Port de `reconcile` de
 * `server.js` (v1), mêmes notes et mêmes seuils.
 *
 * Seule différence : la v1 parcourait les fiches dans l'ordre où elles
 * avaient été créées, la v2 dans l'ordre de leurs identifiants. Cela ne joue
 * que si deux paiements obtiennent exactement la même note.
 */

const keyOf = (s: unknown): string =>
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  String(s || '')
    .toLowerCase()
    .replace(/\d+/g, ' ')
    .replace(/[^a-zà-ÿ]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 1)
    .slice(0, 3)
    .join(' ');

const days = (a: unknown, b: unknown): number =>
  Math.round((new Date(a as string).getTime() - new Date(b as string).getTime()) / 864e5);

/** Mots d'un libellé de banque qui ne désignent aucun fournisseur. */
const GENERIC = new Set([
  'adeo',
  'sas',
  'sarl',
  'sa',
  'france',
  'paiement',
  'carte',
  'prlv',
  'sepa',
  'vir',
  'virement',
  'recu',
  'emis',
  'the',
  'les',
  'des',
  'pour',
  'services',
  'service',
  'eur',
  'www',
  'com',
  'cb',
]);

/**
 * Note d'un paiement pour une facture, ou `null` s'ils ne vont pas ensemble.
 * 100 : même montant ; 60 : le montant figure sur la facture ; 45 : montant
 * cohérent avec la TVA lue ; +40 si le fournisseur est reconnu ; jusqu'à +20
 * selon l'écart de dates (paiement de 7 jours avant à 60 jours après).
 */
export function scoreBank(p: Piece, b: LigneBanque): number | null {
  const amt = Math.round(-Number(b.montant) * 100) / 100;
  const tx = (p.texte || '') + ' ' + String(p.fournisseur || '').toLowerCase();
  let s = 0;
  if (p.ttc && Math.abs(amt - (p.ttc as number)) < 0.011) s += 100;
  else if ((p.montants || []).some((v) => Math.abs(v - amt) < 0.011)) s += 60;
  else if (
    Number(p.tva) > 0 &&
    [0.2, 0.1, 0.055].some((r) => Math.abs((amt * r) / (1 + r) - Number(p.tva)) < 0.03)
  )
    s += 45;
  else return null;
  const txs = tx.replace(/\s+/g, '');
  if (
    keyOf(b.libelle)
      .split(' ')
      .filter((w) => w.length > 3 && !GENERIC.has(w))
      .some((w) => tx.includes(w) || txs.includes(w))
  )
    s += 40;
  if (p.date) {
    const d = days(b.date, p.date);
    if (d < -7 || d > 60) return null;
    s += 20 - Math.min(20, Math.abs(d) / 2);
  }
  return s;
}

/**
 * Rattache chaque facture sans paiement au paiement qui lui correspond, s'il
 * n'y a pas de doute : note de 100 au moins, et pas d'autre paiement à moins
 * de 5 points (sauf montant exact).
 */
export function rapprocher(d: Dossier): { modifications: Modification[]; rattachees: number } {
  const B = new Map(d.banque.map((b) => [b.id, b]));
  const used = new Set(d.pieces.filter((p) => p.bankId).map((p) => p.bankId as string));
  const modifications: Modification[] = [];
  let n = 0;
  for (const p of d.pieces) {
    // ajouté par la v2 : payé par quelqu'un avec son argent, il n'est dans aucun relevé
    if (payeParPersonne(p)) continue;
    if (p.bankId || p.sens === 'vente' || !(p.status === 'lue' || p.status === 'a_saisir'))
      continue;
    const C: { bid: string; sc: number }[] = [];
    for (const b of d.banque) {
      if (!(Number(b.montant) < 0) || used.has(b.id) || b.justif) continue;
      // ajouté par la v2 : un paiement décoché à la main ne revient pas tout seul
      if (p.ecartes?.includes(b.id)) continue;
      const sc = scoreBank(p, b);
      if (sc != null) C.push({ bid: b.id, sc });
    }
    C.sort((x, y) => y.sc - x.sc);
    const best = C[0];
    if (!best || best.sc < 100) continue;
    const b = B.get(best.bid) as LigneBanque;
    const exact = !!p.ttc && Math.abs(-Number(b.montant) - (p.ttc as number)) < 0.011;
    const second = C[1];
    if (second && second.sc >= best.sc - 5 && !exact) continue;
    const amt = Math.round(-Number(b.montant) * 100) / 100;
    const piece: Partial<Piece> = { bankId: best.bid };
    if (!exact) {
      piece.ttc = amt;
      piece.ht = Math.round((amt - Number(p.tva || 0)) * 100) / 100;
      piece.status = 'lue';
      piece.err = '';
    }
    if (!p.date) piece.date = b.date;
    modifications.push(
      { op: 'modifier', collection: 'pieces', id: p.id, donnees: piece },
      {
        op: 'modifier',
        collection: 'banque',
        id: b.id,
        donnees: { justif: { id: p.fileId, name: p.name, pieceId: p.id } },
      },
    );
    used.add(best.bid);
    n++;
  }
  return { modifications, rattachees: n };
}
