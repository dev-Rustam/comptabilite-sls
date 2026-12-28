/**
 * Le rapprochement automatique des ventes en v2 : les paires sûres d'abord,
 * puis la règle de la v1 (`salesMatches`, inchangée), puis ce qu'elle ne sait
 * pas faire : le solde d'une facture payée en partie, et un virement déjà rangé
 * au nom du client.
 */
import { addDays } from './dates';
import {
  encaissementLibre,
  enregistrerEncaissements,
  joursEntre,
  memeEpoque,
  porteLeNom,
  salesMatches,
  toleranceEncaissement,
  type Encaissement,
  type EncaissementsAuto,
} from './encaissements';
import { modifier, supprimer, type Modification } from './modifications';
import { recu } from './paiements';
import { sansVentilation } from './plan-comptable';
import {
  auNomDuClient,
  avecLiens,
  citeLaFacture,
  clientsAuDepart,
  encaissementsFacture,
  facturesPayees,
  lienVers,
  reglementVente,
  repartirEncaissements,
} from './reglements-ventes';
import { cleTiers, cmp } from './texte';
import { invT } from './totaux';
import type { Dossier, Facture, LigneBanque } from './types';

const parDate = (L: readonly Facture[]): Facture[] =>
  [...L].sort((a, b) => cmp(String(a.date), String(b.date)));

const exact = (b: LigneBanque, montant: number): boolean => Math.abs(recu(b) - montant) < 0.011;

/** Le dossier une fois ces virements reliés. */
const apres = (d: Dossier, M: readonly Encaissement[]): Dossier =>
  avecLiens(
    d,
    new Map(
      M.flatMap((m) => {
        const ids = (m.fs ?? [m.f]).map((f) => f.id);
        return m.bs.map(
          (b) => [b.id, { type: 'inv' as const, id: ids[0] as string, ids }] as const,
        );
      }),
    ),
  );

/**
 * Même montant au centime, et le numéro de la facture ou le nom du client dans
 * le libellé. Ces paires passent avant la règle de la v1, qui sert les factures
 * dans l'ordre des dates : sans cela, deux factures du même montant pouvaient
 * échanger leurs virements.
 */
function pairesSures(d: Dossier): Encaissement[] {
  const liees = new Set(d.banque.flatMap(facturesPayees));
  const ouvertes = parDate(d.factures).filter((f) => !liees.has(f.id) && invT(f).ttc > 0);
  const pris = new Set<string>();
  const servies = new Set<string>();
  const M: Encaissement[] = [];
  for (const preuve of [citeLaFacture, porteLeNom])
    for (const f of ouvertes) {
      if (servies.has(f.id)) continue;
      const ttc = invT(f).ttc;
      const [b] = d.banque
        .filter(
          (x) =>
            !pris.has(x.id) &&
            encaissementLibre(x) &&
            exact(x, ttc) &&
            memeEpoque(x, f) &&
            preuve(x, f),
        )
        .sort((x, y) => joursEntre(x, f) - joursEntre(y, f));
      if (!b) continue;
      pris.add(b.id);
      servies.add(f.id);
      M.push({ f, bs: [b] });
    }
  return M;
}

/** Ce que la règle de la v1 laisse de côté, quand le montant tombe juste et que le client est sûr. */
function complements(d: Dossier): Encaissement[] {
  const R = repartirEncaissements(d);
  const depart = clientsAuDepart(d);
  const pris = new Set<string>();
  const M: Encaissement[] = [];
  for (const f of parDate(d.factures)) {
    const { lignes, du, ecart } = reglementVente(d, f, R);
    if (du <= 0 || ecart <= toleranceEncaissement(du)) continue;
    const client = cleTiers(f.client);
    const sien = (b: LigneBanque): boolean =>
      b.tiers ? cleTiers(b.tiers) === client : porteLeNom(b, f) || citeLaFacture(b, f);
    const [b] = d.banque
      .filter(
        (x) =>
          !pris.has(x.id) &&
          recu(x) > 0 &&
          exact(x, ecart) &&
          sien(x) &&
          (lignes.length
            ? // le solde peut arriver longtemps après l'acompte
              !f.ecartes?.includes(x.id) && String(x.date) >= addDays(f.date as string, -120)
            : memeEpoque(x, f)) &&
          ((lignes.length > 0 && encaissementLibre(x)) ||
            // rangé au nom du client : sauf s'il réglait ce qu'il devait au départ
            (auNomDuClient(x) && x.tiers !== '' && !depart.has(client))),
      )
      .sort((x, y) => joursEntre(x, f) - joursEntre(y, f));
    if (!b) continue;
    pris.add(b.id);
    M.push({ f, bs: [b], avant: lignes.map((l) => l.b) });
  }
  return M;
}

/** Tout ce que le rapprochement automatique peut relier dans les ventes ; `null` s'il n'y a rien. */
export function rapprocherVentes(d: Dossier): EncaissementsAuto | null {
  const sures = pairesSures(d);
  const d1 = apres(d, sures);
  const v1 = salesMatches(d1);
  const plus = complements(apres(d1, v1));
  return enregistrerEncaissements([...sures, ...v1, ...plus]);
}

// ───────────── Liens vers une facture ou un achat supprimé ─────────────

/**
 * Les opérations restées reliées à une facture ou à un achat qui n'existe plus
 * (« Facture supprimée ») : elles redeviennent à classer, ou ne gardent que les
 * factures qui existent encore.
 */
export function liensPerdus(d: Dossier): { modifications: Modification[]; message: string } | null {
  const factures = new Set(d.factures.map((f) => f.id));
  const achats = new Set(d.achats.map((a) => a.id));
  const liens = new Map<string, LigneBanque['lien']>();
  for (const b of d.banque) {
    if (b.lien?.type === 'buy' && !achats.has(b.lien.id)) liens.set(b.id, null);
    const F = facturesPayees(b);
    const reste = F.filter((id) => factures.has(id));
    if (reste.length < F.length) liens.set(b.id, lienVers(reste));
  }
  if (!liens.size) return null;
  const n = [...liens.values()].filter((l) => !l).length;
  const s = n > 1 ? 's' : '';
  return {
    modifications: d.banque
      .filter((b) => liens.has(b.id))
      .map((b) => modifier('banque', b.id, { lien: liens.get(b.id), ...sansVentilation(b) })),
    message: n
      ? `${n} opération${s} à reclasser : ${s ? 'leur facture a été supprimée' : 'sa facture a été supprimée'}`
      : '',
  };
}

// ───────────── Supprimer une facture de vente ─────────────

const numeroSerre = (n: unknown): string => cleTiers(n).replace(/ /g, '');

/** Ce qui part avec une facture de vente. */
export interface SuiteSuppression {
  /** Les virements qui la payaient : ils restent en banque. */
  virements: LigneBanque[];
  /** Ses justificatifs. */
  pieces: Dossier['pieces'];
}

export function suiteSuppression(d: Dossier, f: Facture): SuiteSuppression {
  const virements = encaissementsFacture(d, f);
  const numero = numeroSerre(f.numero);
  const seuls = new Set(virements.filter((b) => facturesPayees(b).length === 1).map((b) => b.id));
  const joints = new Set(
    virements.flatMap((b) => (seuls.has(b.id) && b.justif?.pieceId ? [b.justif.pieceId] : [])),
  );
  const pieces = d.pieces.filter((p) => {
    if (p.fileId && p.fileId === f.fichier?.id) return true;
    const sien = numeroSerre(p.numero);
    if (sien && numero && sien !== numero) return false;
    if (joints.has(p.id) || (p.bankId && seuls.has(p.bankId))) return true;
    return p.sens === 'vente' && !!numero && sien === numero;
  });
  return { virements, pieces };
}

/**
 * Supprime une facture de vente partout : son justificatif s'en va, et son
 * virement reste en banque mais redevient à classer (ou continue de payer ses
 * autres factures). Le devis dont elle vient peut de nouveau être facturé.
 */
export function supprimerFacture(
  d: Dossier,
  f: Facture,
): { modifications: Modification[]; message: string } {
  const { virements, pieces } = suiteSuppression(d, f);
  const partis = new Set(pieces.map((p) => p.id));
  const existe = new Set(d.factures.map((x) => x.id));
  const liens = new Map(
    virements.map((b) => {
      const reste = facturesPayees(b).filter((id) => id !== f.id && existe.has(id));
      return [b.id, lienVers(reste)] as const;
    }),
  );
  const devis = f.devisNum
    ? d.devis.find((x) => x.numero === f.devisNum && x.factureNum === f.numero)
    : undefined;
  return {
    modifications: [
      ...d.banque
        .filter((b) => liens.has(b.id) || partis.has(b.justif?.pieceId ?? ''))
        .map((b) =>
          modifier('banque', b.id, {
            ...(liens.has(b.id) ? { lien: liens.get(b.id), ...sansVentilation(b) } : {}),
            ...(partis.has(b.justif?.pieceId ?? '') ? { justif: null } : {}),
          }),
        ),
      ...pieces.map((p) => supprimer('pieces', p.id)),
      ...(devis ? [modifier('devis', devis.id, { statut: 'accepte', factureNum: '' })] : []),
      supprimer('factures', f.id),
    ],
    message: [
      'Facture supprimée',
      ...(pieces.length
        ? [pieces.length > 1 ? 'ses justificatifs aussi' : 'son justificatif aussi']
        : []),
      ...(virements.length
        ? [virements.length > 1 ? 'ses virements sont à reclasser' : 'son virement est à reclasser']
        : []),
    ].join(' · '),
  };
}
