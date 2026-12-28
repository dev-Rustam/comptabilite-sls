/**
 * « Ce qui ne concorde pas », élément par élément : ce qui ne va pas, ce qu'il
 * faut faire, et la liste à corriger (ajouté par la v2 ; les contrôles et leurs
 * nombres sont ceux de `controlesDetailles`).
 */
import { frDate } from './dates';
import { ecartDepot, phraseDepot } from './depot-lien';
import { payT } from './ecritures';
import { encaissementsFacture, reglementVente } from './reglements-ventes';
import { supprimer, type Collection, type ResultatSaisie } from './modifications';
import { num } from './nombres';
import { classementBanque } from './plan-comptable';
import type { CleControle, ControleDetaille } from './rapprochement';
import { cmp, eur } from './texte';
import { buyT, invT } from './totaux';
import type { Dossier, LigneBanque } from './types';

/** Ce qui ne va pas, et ce qu'il faut faire. */
export const EXPLICATIONS: Readonly<Record<CleControle, { probleme: string; faire: string }>> = {
  'sans-facture': {
    probleme:
      "Ces dépenses sont sorties de ta banque, mais leur facture n'est pas dans le logiciel. Sans facture, leur TVA n'est pas récupérée.",
    faire:
      "Joins la facture sur la bonne ligne (PDF ou photo). Si la dépense n'a pas besoin de facture (salaire, impôt, virement entre tes comptes), change son compte avec « Classer ».",
  },
  'non-classees': {
    probleme:
      "Ces opérations n'ont pas encore de compte : elles ne sont comptées ni dans tes charges, ni dans tes ventes.",
    faire: 'Clique sur « Classer » : le logiciel propose un compte, tu confirmes ou tu en changes.',
  },
  'sans-paiement': {
    probleme:
      "Ces documents sont bien lus, mais aucun paiement du même montant n'a été trouvé dans ta banque.",
    faire:
      "Pour un avoir, relie-le à l'argent que le fournisseur a rendu, ou à la facture qu'il annule. Pour une facture, cherche son paiement ; si un salarié, le gérant ou un associé l'a payée de sa poche, crée une note de frais. Pas encore payée ? Il n'y a rien à faire.",
  },
  'a-saisir': {
    probleme: "Le logiciel n'a pas réussi à lire le montant de ces documents.",
    faire: 'Ouvre le document et tape le montant TTC : le paiement est ensuite cherché tout seul.',
  },
  'achats-impayes': {
    probleme:
      'Ces achats sont enregistrés depuis plus de 30 jours, mais aucun paiement en banque ne leur est relié.',
    faire:
      "Cherche le ou les paiements et relie-les. S'il manque quelques centimes, le logiciel te montre l'écart.",
  },
  'ventes-sans-encaissement': {
    probleme:
      "Ces factures sont marquées payées, mais l'argent n'a pas été retrouvé dans ta banque.",
    faire:
      "Cherche l'encaissement et relie-le. Si le client a payé en espèces ou sur un autre compte, il n'y a rien à faire.",
  },
  retards: {
    probleme: "L'échéance de ces factures est passée et elles ne sont pas payées.",
    faire:
      "Si l'argent est arrivé, relie l'encaissement. Sinon, relance ton client : le message est déjà prêt.",
  },
  'paiements-doubles': {
    probleme:
      'Ces opérations ont la même date, le même montant et le même libellé : la même opération a peut-être été importée deux fois.',
    faire:
      "Vérifie sur ton relevé. Si c'est la même opération, supprime celle en trop. Si ce sont deux vrais paiements, il n'y a rien à faire.",
  },
  'frais-a-valider': {
    probleme:
      'Quelqu’un a payé ces dépenses avec son argent et a envoyé le justificatif par un lien.',
    faire:
      'Vérifie le ticket et le montant, puis valide : la note de frais est créée et la somme est due à cette personne.',
  },
  'pieces-doubles': {
    probleme:
      'Ces factures ont le même fournisseur et le même numéro : elle a été déposée deux fois.',
    faire: 'Garde celle qui est reliée à son paiement et retire les autres.',
  },
  tva: {
    probleme:
      'La TVA de ces achats dépasse 20 % du montant HT : il y a sûrement une faute de frappe.',
    faire: "Ouvre l'achat et corrige le montant HT ou la TVA d'après la facture.",
  },
  'achats-sans-justificatif': {
    probleme: 'Ces achats ont été saisis à la main, sans leur facture.',
    faire: "Ouvre l'achat et joins la facture (PDF ou photo).",
  },
  salaires: {
    probleme:
      "Ces bulletins sont faits, mais le virement du salaire n'a pas été retrouvé dans ta banque.",
    faire: 'Cherche le virement par son montant ou par le nom du salarié, puis relie-le.',
  },
};

/** Un élément à corriger, prêt à afficher. */
export interface ElementControle {
  id: string;
  collection: Extract<Collection, 'banque' | 'pieces' | 'achats' | 'factures' | 'paie'>;
  date: string;
  titre: string;
  detail: string;
  montant: string;
  /** Les éléments d'un même doublon portent le même groupe (vide ailleurs). */
  groupe: string;
}

const COLLECTIONS: Readonly<Record<CleControle, ElementControle['collection']>> = {
  'sans-facture': 'banque',
  'non-classees': 'banque',
  'sans-paiement': 'pieces',
  'frais-a-valider': 'pieces',
  'a-saisir': 'pieces',
  'achats-impayes': 'achats',
  'ventes-sans-encaissement': 'factures',
  retards: 'factures',
  'paiements-doubles': 'banque',
  'pieces-doubles': 'pieces',
  tva: 'achats',
  'achats-sans-justificatif': 'achats',
  salaires: 'paie',
};

const phrase = (...morceaux: (string | undefined | false)[]): string =>
  morceaux.filter(Boolean).join(' · ');

/** Les éléments d'un contrôle, dans l'ordre où les corriger. */
export function elementsControle(
  d: Dossier,
  c: ControleDetaille,
  aujourdhui: string,
): ElementControle[] {
  const collection = COLLECTIONS[c.cle];
  type Ligne = ElementControle & { tri: string; poids: number };
  const un = (id: string): Ligne | null => {
    const base = { id, collection, groupe: '', poids: 0 };
    if (collection === 'banque') {
      const b = d.banque.find((x) => x.id === id);
      return (
        (b && {
          ...base,
          date: frDate(b.date),
          tri: b.date ?? '',
          poids: Math.abs(num(b.montant)),
          titre: b.libelle ?? '',
          detail: phrase(
            classementBanque(d, b),
            c.cle === 'paiements-doubles' && (b.qontoId ? 'vient de Qonto' : 'vient d’un relevé'),
          ),
          montant: eur(num(b.montant)),
          groupe:
            c.cle === 'paiements-doubles' ? `${b.date}|${String(b.montant)}|${b.libelle}` : '',
        }) ||
        null
      );
    }
    if (collection === 'pieces') {
      const p = d.pieces.find((x) => x.id === id);
      if (!p) return null;
      const b = p.bankId ? d.banque.find((x) => x.id === p.bankId) : undefined;
      return {
        ...base,
        date: frDate(p.date),
        tri: p.date || p.ajoute || '',
        titre: p.fournisseur || p.name || 'Document',
        detail: phrase(
          p.numero ? 'n° ' + p.numero : '',
          p.fournisseur ? p.name : '',
          c.cle === 'a-saisir' && (p.err || 'montant à compléter'),
          c.cle === 'frais-a-valider' && phraseDepot(p),
          c.cle === 'frais-a-valider' && ecartDepot(p),
          c.cle === 'pieces-doubles' &&
            (b ? 'reliée au paiement du ' + frDate(b.date) : 'sans paiement'),
        ),
        montant: p.ttc == null ? '' : eur(p.ttc),
        groupe: c.cle === 'pieces-doubles' ? `${String(p.fournisseur)}|${p.numero}` : '',
      };
    }
    if (collection === 'achats') {
      const a = d.achats.find((x) => x.id === id);
      if (!a) return null;
      const t = buyT(a);
      return {
        ...base,
        date: frDate(a.date),
        tri: a.date ?? '',
        titre: a.fournisseur || 'Achat sans fournisseur',
        detail: phrase(a.libelle, c.cle === 'tva' && `${eur(t.tva)} de TVA pour ${eur(t.ht)} HT`),
        montant: eur(t.paye),
      };
    }
    if (collection === 'factures') {
      const f = d.factures.find((x) => x.id === id);
      if (!f) return null;
      // la v1 compte aussi ici les factures payées ensemble par un seul virement : elles sont en règle
      const groupe = encaissementsFacture(d, f)[0];
      const jours = Math.round((Date.parse(aujourdhui) - Date.parse(f.echeance ?? '')) / 864e5);
      return {
        ...base,
        date: frDate(f.date),
        tri: f.date ?? '',
        poids: c.cle === 'retards' ? jours : 0,
        titre: f.client || 'Client à compléter',
        detail: phrase(
          'Facture ' + (f.numero || 'sans numéro'),
          c.cle === 'retards' &&
            `échéance ${frDate(f.echeance)}, ${jours} jour${jours > 1 ? 's' : ''} de retard`,
          c.cle === 'ventes-sans-encaissement' &&
            (groupe
              ? 'déjà payée par le virement du ' + frDate(groupe.date)
              : f.datePaiement && 'marquée payée le ' + frDate(f.datePaiement)),
        ),
        montant: eur(c.cle === 'retards' ? reglementVente(d, f).reste : invT(f).ttc),
      };
    }
    const x = d.paie.find((b) => b.id === id);
    return x
      ? {
          ...base,
          date: String(x.mois).split('-').reverse().join('/'),
          tri: x.mois ?? '',
          titre: x.salarie || 'Salarié',
          detail: 'Net du bulletin',
          montant: eur(payT(x).net),
        }
      : null;
  };
  const parPoids = c.cle === 'sans-facture' || c.cle === 'retards';
  return c.ids
    .flatMap((id) => un(id) ?? [])
    .sort((a, b) =>
      parPoids
        ? b.poids - a.poids
        : a.groupe || b.groupe
          ? 0 // les doublons restent côte à côte
          : cmp(b.tri, a.tri),
    )
    .map(({ tri: _tri, poids: _poids, ...e }) => e);
}

/**
 * Vrai si cette opération en double peut être supprimée. Celles de Qonto ont
 * chacune leur identifiant : deux lignes sont deux vrais paiements. Une ligne
 * qui porte une facture ou un lien est celle à garder.
 */
export const doublonSupprimable = (d: Dossier, b: LigneBanque): boolean =>
  !b.qontoId &&
  !b.justif &&
  b.lien?.type !== 'inv' &&
  b.lien?.type !== 'buy' &&
  !d.pieces.some((p) => p.bankId === b.id) &&
  !d.paie.some((x) => x.virements?.includes(b.id));

/** Supprime l'opération importée une fois de trop. */
export function supprimerDoublon(d: Dossier, b: LigneBanque): ResultatSaisie {
  if (!doublonSupprimable(d, b))
    return {
      ok: false,
      message: "Cette opération est reliée à une facture, ou vient de Qonto : supprime l'autre",
    };
  return {
    ok: true,
    modifications: [supprimer('banque', b.id)],
    message: 'Opération en double supprimée',
  };
}

export const messagesControles = {
  regle: "C'est réglé : il n'y a plus rien à corriger ici.",
  deuxVrais: 'Vient de Qonto : c’est un vrai paiement',
  aGarder: 'À garder : elle est reliée à une facture',
  dejaPayee: 'Déjà reliée : rien à faire',
} as const;
