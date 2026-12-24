import { posix } from 'node:path';
import {
  type Dossier,
  ERREUR_LECTURE,
  type Modification,
  autreMonnaie,
  modifier,
  regler,
  remplacer,
} from '@compta/engine';

/**
 * Synchronisation Qonto : le calcul, repris ligne à ligne de la v1
 * (`qontoSync` dans `server.js`), sans réseau ni base.
 *
 * La v1 lisait Qonto et changeait ses données au fil de l'eau. Ici, tout ce
 * que Qonto a répondu est lu d'abord ; ce fichier dit ensuite ce qu'il faut
 * changer dans le dossier. Même ordre, mêmes règles, mêmes messages. Un seul
 * écart voulu : les factures fournisseurs qui ne sont pas en euros.
 */

// ───────────── ce que Qonto envoie (seuls les champs utilisés) ─────────────

export interface CompteQonto {
  id?: string;
  status?: string;
  is_external_account?: boolean;
  balance?: number | string | null;
  name?: string;
  iban?: string;
}

export interface OperationQonto {
  id: string;
  side?: string;
  amount?: number | string;
  settled_at?: string | null;
  emitted_at?: string | null;
  clean_counterparty_name?: string | null;
  label?: string | null;
  reference?: string | null;
  vat_rate?: number | null;
  vat_amount?: number | string | null;
  operation_type?: string | null;
  note?: string | null;
  attachment_ids?: string[] | null;
}

/** Un montant Qonto : un nombre, ou `{ value, currency }` (« 22.10 », « EUR »). */
type MontantQonto =
  number | string | { value?: number | string; currency?: string | null } | null | undefined;

export interface FactureQonto {
  id: string;
  status?: string;
  is_attachment_non_financial?: boolean;
  attachment_id?: string | null;
  display_attachment_id?: string | null;
  total_amount?: MontantQonto;
  total_tax_amount?: MontantQonto;
  total_amount_excluding_taxes?: MontantQonto;
  supplier_name?: string | null;
  issuer_name?: string | null;
  invoice_number?: string | null;
  issue_date?: string | null;
  due_date?: string | null;
  is_credit_note?: boolean;
  is_einvoice?: boolean;
  matched_transactions?: { transaction_id?: string }[] | null;
}

export interface PieceJointeQonto {
  url?: string;
  file_name?: string;
  file_content_type?: string;
}

/** Une lecture de Qonto qui a échoué. */
export interface EchecQonto {
  message: string;
  status?: number;
}

/** Tout ce que Qonto a répondu pendant un passage. */
export interface DonneesQonto {
  /** Tous les comptes (`/v2/bank_accounts`). */
  comptes: CompteQonto[];
  /** Les opérations de chaque compte actif, dans l'ordre des comptes (ceux qui ont pu être lus). */
  operations: OperationQonto[][];
  /** La lecture s'est arrêtée là : ce qui a été lu avant est gardé, comme en v1. */
  echec?: EchecQonto;
  /** Les factures fournisseurs, ou la raison pour laquelle elles n'ont pas pu être lues. */
  factures?: FactureQonto[];
  erreurFactures?: EchecQonto;
}

// ───────────── ce que le passage rend ─────────────

/** Un fichier téléchargé depuis Qonto et rangé chez nous. */
export interface FichierQonto {
  fileId: string;
  name: string;
  mime: string;
}

export type Telechargement = { ok: true; fichier: FichierQonto } | { ok: false; message: string };

/** Le bilan d'un passage (mêmes noms qu'en v1). */
export interface BilanQonto {
  nouvelles: number;
  misesAJour: number;
  justificatifs: number;
  factures: number;
  erreurs: string[];
}

/** Un compte tel qu'il est gardé et montré : IBAN masqué. */
export interface CompteVu {
  nom?: string;
  iban: string;
  solde: number | null;
}

export interface ResultatQonto {
  modifications: Modification[];
  bilan: BilanQonto;
  /** Les comptes actifs, pour l'état montré à l'écran. */
  comptes: CompteVu[];
  /** Le passage a échoué en route : ce message est gardé, et ce qui a été fait avant aussi. */
  echec: string | null;
  /** Les pièces jointes dont le fichier sert à un justificatif créé pendant ce passage. */
  utilisees: Set<string>;
  /** Factures que Qonto dit payées par plusieurs opérations. */
  groupes: { pieceId: string; lignes: string[] }[];
}

export const MESSAGES_QONTO = {
  nonConnecte: "Qonto n'est pas connecté : ajoute sa clé dans Société › Connexions.",
  enCours: 'Synchronisation déjà en cours',
  cleRefusee: 'Clé Qonto refusée : vérifie QONTO_LOGIN et QONTO_SECRET_KEY',
  /** La même chose, pour une clé saisie dans le logiciel. */
  cleSocieteRefusee: 'Clé Qonto refusée : remets-la dans Société › Connexions',
  cleIllisible:
    "La clé Qonto enregistrée n'est plus lisible (le secret du serveur a changé) : remets-la dans Société › Connexions",
  sansLien: 'pièce jointe sans lien',
  telechargement: (statut: number): string => 'téléchargement ' + statut,
  justificatif: (id: string, message: string): string => 'Justificatif ' + id + ' : ' + message,
  facture: (numero: string, message: string): string => 'Facture ' + numero + ' : ' + message,
  facturesInterdites: "Factures fournisseurs : la clé API n'y a pas accès",
  factures: (message: string): string => 'Factures fournisseurs : ' + message,
  montantAbsent: 'Montant absent dans Qonto',
  // ajoutés en v2 : les fichiers venus de Qonto passent les mêmes contrôles que ceux déposés à la main
  typeRefuse: 'type de fichier non accepté',
  tropLourd: 'pièce jointe trop lourde',
  // la v1 montrait ici le message technique du serveur, en anglais
  injoignable: 'Qonto ne répond pas, réessaie plus tard',
  longue:
    'La synchronisation prend du temps : elle continue toute seule, reviens dans quelques minutes',
} as const;

// ───────────── petites fonctions de la v1 ─────────────

const r2 = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;

/** Le jour, à Paris, d'un instant donné (`AAAA-MM-JJ`). */
export function parisDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? String(iso).slice(0, 10)
    : new Intl.DateTimeFormat('fr-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
}

const amt = (v: MontantQonto): number | null =>
  v == null ? null : r2(typeof v === 'object' ? v.value : v);

/** La monnaie d'une facture fournisseur, si ce n'est pas l'euro (vide : euros, ou non précisée). */
const monnaieDe = (s: FactureQonto): string =>
  autreMonnaie(
    [s.total_amount, s.total_amount_excluding_taxes, s.total_tax_amount]
      .map((v) => (typeof v === 'object' ? v?.currency : null))
      .find(Boolean),
  );

/** Type annoncé par Qonto → extension du fichier gardé. */
const EXT: Readonly<Record<string, string>> = {
  'application/xml': '.xml',
  'text/xml': '.xml',
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
};

/** L'extension sous laquelle la v1 rangeait une pièce jointe. */
export function extensionQonto(a: PieceJointeQonto): string {
  return (
    EXT[(a.file_content_type || '').toLowerCase()] ||
    (/^\.[a-z0-9]{1,5}$/.exec(posix.extname(a.file_name || '').toLowerCase()) || ['.pdf'])[0]
  );
}

/** Le nom et le type gardés sur le justificatif. */
export const fichierQonto = (a: PieceJointeQonto, fileId: string, ext: string): FichierQonto => ({
  fileId,
  name: a.file_name || 'justificatif' + ext,
  mime: a.file_content_type || '',
});

/** Les comptes suivis : ni fermés, ni externes. */
export const comptesActifs = (comptes: CompteQonto[]): CompteQonto[] =>
  comptes.filter((a) => a.status !== 'closed' && !a.is_external_account);

/** Un compte tel qu'on le montre : l'IBAN est masqué. */
export const compteVu = (a: CompteQonto): CompteVu => ({
  ...(a.name === undefined ? {} : { nom: a.name }),
  iban: a.iban ? String(a.iban).slice(0, 4) + '…' + String(a.iban).slice(-4) : '',
  solde: a.balance != null ? Number(a.balance) : null,
});

/** Depuis quand relire : trois jours avant la dernière synchronisation réussie (rien pour tout relire). */
export const depuis = (lastSync: string | null | undefined, full: boolean): string | null =>
  !full && lastSync ? new Date(new Date(lastSync).getTime() - 3 * 864e5).toISOString() : null;

/** Le début de l'historique lu la première fois : le 1er janvier de l'année précédente. */
export const debutHistorique = (maintenant: Date): string =>
  new Date(maintenant.getFullYear() - 1, 0, 1).toISOString();

/** La demande des opérations d'un compte. */
export const cheminOperations = (compteId: string, since: string | null, from: string): string =>
  '/v2/transactions?bank_account_id=' +
  encodeURIComponent(compteId) +
  '&status[]=completed&includes[]=vat_details' +
  (since
    ? '&updated_at_from=' + encodeURIComponent(since)
    : '&settled_at_from=' + encodeURIComponent(from)) +
  '&sort_by=settled_at:asc';

/** La demande des factures fournisseurs. */
export const cheminFactures = (since: string | null): string =>
  '/v2/supplier_invoices' + (since ? '?filter[updated_at_from]=' + encodeURIComponent(since) : '');

// ───────────── le passage ─────────────

type Fiche = Record<string, unknown> & { id: string };

export interface OutilsQonto {
  /** Le fichier d'une pièce jointe (téléchargé avant, ou en échec). */
  fichier: (attId: string) => Telechargement;
  /** Un nouvel identifiant de justificatif (`pq` + 16 caractères hexadécimaux). */
  idPiece: () => string;
  /** Aujourd'hui à Paris (`AAAA-MM-JJ`). */
  aujourdhui: string;
}

const egal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Ce qui a changé entre les fiches du dossier et celles du passage. */
function ecarts(
  collection: 'banque' | 'pieces',
  avant: readonly { id: string }[],
  apres: Map<string, Fiche>,
): Modification[] {
  const anciennes = new Map(avant.map((f) => [f.id, f as Fiche]));
  const liste: Modification[] = [];
  for (const [id, fiche] of apres) {
    const ancienne = anciennes.get(id);
    const donnees = Object.fromEntries(Object.entries(fiche).filter(([k]) => k !== 'id'));
    if (!ancienne) {
      liste.push(remplacer(collection, id, donnees));
      continue;
    }
    // la v1 fusionnait : seuls les champs changés sont écrits
    const change = Object.fromEntries(
      Object.entries(donnees).filter(([k, v]) => !egal(ancienne[k], v)),
    );
    if (Object.keys(change).length) liste.push(modifier(collection, id, change));
  }
  return liste;
}

/**
 * Applique au dossier ce que Qonto a répondu.
 *
 * @param d le dossier de la société principale
 * @param q ce que Qonto a répondu
 */
export function passageQonto(d: Dossier, q: DonneesQonto, outils: OutilsQonto): ResultatQonto {
  const res: BilanQonto = {
    nouvelles: 0,
    misesAJour: 0,
    justificatifs: 0,
    factures: 0,
    erreurs: [],
  };
  // les fiches telles que la v1 les tenait en mémoire : dans l'ordre du dossier, les nouvelles à la suite
  const banque = new Map<string, Fiche>(d.banque.map((b) => [b.id, { ...b }]));
  const pieces = new Map<string, Fiche>(d.pieces.map((p) => [p.id, { ...p }]));
  const utilisees = new Set<string>();
  const groupes: ResultatQonto['groupes'] = [];
  let cfg: Record<string, unknown> | null = null;
  let echec: string | null = null;
  const act = comptesActifs(q.comptes);

  const ligne = (id: string): Fiche => banque.get(id) as Fiche;
  /** Ce que la banque a payé pour ce justificatif, toujours en euros (`null` : rien de relié). */
  const montantPaye = (p: Fiche): number | null => {
    const b = p.bankId ? banque.get(p.bankId as string) : undefined;
    return b ? Math.abs(r2(b.montant)) : null;
  };

  /**
   * Les montants d'une facture qui n'est pas en euros. Ceux de Qonto ne sont pas
   * gardés et aucun taux de change n'est deviné : ils restent à taper en euros.
   * Écart voulu avec la v1, qui les prenait pour des euros.
   *
   * Une synchronisation repasse sur les mêmes factures : les montants déjà en
   * euros (tapés à la main, ou venus du paiement) ne sont pas touchés, mais
   * restent à vérifier la première fois que l'autre monnaie est repérée.
   */
  const enAutreMonnaie = (monnaie: string, ttc: number | null, p?: Fiche): Partial<Fiche> => {
    const dejaVue = !!p && !!autreMonnaie(p.devise as string);
    const enEuros =
      p?.status === 'lue' &&
      (dejaVue ||
        !p.qontoInvoiceId ||
        montantPaye(p) === r2(p.ttc) ||
        // ce n'est plus le total de Qonto : il a été corrigé à la main
        r2(p.ttc) !== ttc);
    return {
      devise: monnaie,
      ...(enEuros
        ? dejaVue
          ? {}
          : {
              fiable: false,
              // le total dans l'autre monnaie ne doit pas la relier à un paiement en euros
              montants: ((p.montants as number[] | undefined) ?? []).filter((v) => v !== ttc),
            }
        : {
            ttc: null,
            tva: null,
            ht: null,
            fiable: false,
            status: 'a_saisir',
            err: ERREUR_LECTURE.monnaie(monnaie, ttc || null),
            montants: [],
          }),
    };
  };

  try {
    // index des lignes déjà présentes (import CSV) pour ne pas créer de doublons
    const byQ = new Map<string, string>();
    const loose = new Map<string, string[]>();
    for (const [id, b] of banque) {
      if (b.qontoId) byQ.set(b.qontoId as string, id);
      else {
        const k = String(b.date) + '|' + r2(b.montant);
        loose.set(k, [...(loose.get(k) ?? []), id]);
      }
    }

    for (const txs of q.operations) {
      for (const t of txs) {
        const montant = r2((t.side === 'debit' ? -1 : 1) * Math.abs(Number(t.amount)));
        const date = parisDate(t.settled_at || t.emitted_at);
        const libelle = String(
          t.clean_counterparty_name || t.label || t.reference || 'Opération Qonto',
        ).slice(0, 140);
        const tva =
          t.vat_rate !== -1 && Number(t.vat_amount) ? r2(Math.abs(Number(t.vat_amount))) : 0;
        let id = byQ.get(t.id);
        if (!id) {
          const L = loose.get(date + '|' + montant);
          if (L?.length) id = L.shift();
        }
        const fields = {
          date,
          montant,
          libelle,
          qontoId: t.id,
          tva,
          operation: t.operation_type || '',
          note: t.note || '',
        };
        if (id) {
          banque.set(id, { ...ligne(id), ...fields });
          res.misesAJour++;
        } else {
          id =
            'q' +
            String(t.id)
              .replace(/[^A-Za-z0-9-]/g, '')
              .slice(0, 60);
          banque.set(id, { id, lien: null, ...fields });
          res.nouvelles++;
        }
        byQ.set(t.id, id);
        // justificatifs déjà joints dans Qonto
        for (const attId of t.attachment_ids || []) {
          if ([...pieces.values()].some((p) => p.qontoAttachmentId === attId)) continue;
          const telecharge = outils.fichier(attId);
          if (!telecharge.ok) {
            res.erreurs.push(MESSAGES_QONTO.justificatif(attId, telecharge.message));
            continue;
          }
          const f = telecharge.fichier;
          const pid = outils.idPiece();
          const ttc = Math.abs(montant);
          pieces.set(pid, {
            id: pid,
            ...f,
            ajoute: outils.aujourdhui,
            status: 'lue',
            err: '',
            sens: montant < 0 ? 'achat' : 'vente',
            fournisseur: libelle,
            numero: '',
            date,
            ttc,
            tva,
            ht: r2(ttc - tva),
            fiable: true,
            par: 'Qonto',
            bankId: id,
            qontoAttachmentId: attId,
            texte: '',
            montants: [ttc],
          });
          utilisees.add(attId);
          if (!ligne(id).justif)
            banque.set(id, { ...ligne(id), justif: { id: f.fileId, name: f.name, pieceId: pid } });
          res.justificatifs++;
        }
      }
    }
    // la lecture des comptes ou des opérations s'est arrêtée en route
    if (q.echec) throw Object.assign(new Error(q.echec.message), { status: q.echec.status });

    // factures fournisseurs (dont factures électroniques reçues dans Qonto)
    try {
      if (q.erreurFactures)
        throw Object.assign(new Error(q.erreurFactures.message), {
          status: q.erreurFactures.status,
        });
      for (const s of q.factures ?? []) {
        if (['discarded', 'rejected'].includes(s.status as string) || s.is_attachment_non_financial)
          continue;
        const existing = [...pieces.entries()].find(
          ([, p]) =>
            p.qontoInvoiceId === s.id ||
            (s.attachment_id && p.qontoAttachmentId === s.attachment_id),
        );
        const ttc = amt(s.total_amount);
        const tva = amt(s.total_tax_amount);
        const ht = amt(s.total_amount_excluding_taxes);
        const monnaie = monnaieDe(s);
        const info = {
          qontoInvoiceId: s.id,
          fournisseur: String(s.supplier_name || s.issuer_name || '').slice(0, 80),
          numero: String(s.invoice_number || '').slice(0, 40),
          date: s.issue_date || '',
          echeance: s.due_date || '',
          sens: s.is_credit_note ? 'avoir' : 'achat',
          par: s.is_einvoice ? 'facture électronique (Qonto)' : 'Qonto',
          ...(monnaie
            ? enAutreMonnaie(monnaie, ttc, existing?.[1])
            : {
                ttc,
                tva: tva || 0,
                ht: ht != null ? ht : ttc != null ? r2(ttc - (tva || 0)) : null,
                fiable: ttc != null,
                status: ttc != null ? 'lue' : 'a_saisir',
                err: ttc != null ? '' : MESSAGES_QONTO.montantAbsent,
                // la monnaie a été corrigée dans Qonto : c'étaient des euros
                ...(existing?.[1].devise ? { devise: '', montants: ttc != null ? [ttc] : [] } : {}),
              }),
        };
        let pid: string;
        if (existing) {
          pid = existing[0];
          pieces.set(pid, { ...existing[1], ...info });
        } else {
          const att = s.attachment_id || s.display_attachment_id;
          if (!att) continue;
          const telecharge = outils.fichier(att);
          if (!telecharge.ok) {
            res.erreurs.push(
              MESSAGES_QONTO.facture(String(s.invoice_number || s.id), telecharge.message),
            );
            continue;
          }
          pid = outils.idPiece();
          pieces.set(pid, {
            id: pid,
            ...telecharge.fichier,
            ajoute: outils.aujourdhui,
            bankId: null,
            qontoAttachmentId: att,
            texte: (info.fournisseur + ' ' + info.numero).toLowerCase(),
            montants: ttc != null ? [ttc] : [],
            ...info,
          });
          utilisees.add(att);
          res.factures++;
        }
        // plusieurs paiements rapprochés dans Qonto : reliés après le passage (la v1 n'en gardait qu'un)
        const lignes = (s.matched_transactions || []).flatMap(
          (m) => byQ.get(m.transaction_id as string) ?? [],
        );
        if (new Set(lignes).size > 1) groupes.push({ pieceId: pid, lignes });
        const p = pieces.get(pid) as Fiche;
        if (!p.bankId) {
          for (const m of s.matched_transactions || []) {
            const bid = byQ.get(m.transaction_id as string);
            if (bid && !ligne(bid).justif) {
              pieces.set(pid, { ...p, bankId: bid });
              banque.set(bid, {
                ...ligne(bid),
                justif: { id: p.fileId, name: p.name, pieceId: pid },
              });
              break;
            }
          }
        }
        // pas en euros, mais payée par cette seule opération, qui ne paie qu'elle : le montant payé,
        // lui, est en euros
        const f = pieces.get(pid) as Fiche;
        const paye = montantPaye(f);
        if (
          monnaie &&
          f.status === 'a_saisir' &&
          paye != null &&
          (s.matched_transactions || []).every(
            (m) => byQ.get(m.transaction_id as string) === f.bankId,
          ) &&
          !(q.factures ?? []).some(
            (autre) =>
              autre.id !== s.id &&
              (autre.matched_transactions || []).some(
                (m) => byQ.get(m.transaction_id as string) === f.bankId,
              ),
          )
        ) {
          const tvaPayee = r2(ligne(f.bankId as string).tva);
          pieces.set(pid, {
            ...f,
            ttc: paye,
            tva: tvaPayee,
            ht: r2(paye - tvaPayee),
            status: 'lue',
            err: '',
          });
        }
      }
    } catch (e) {
      const erreur = e as { status?: number; message?: string };
      res.erreurs.push(
        erreur.status === 403
          ? MESSAGES_QONTO.facturesInterdites
          : MESSAGES_QONTO.factures(String(erreur.message)),
      );
    }

    // solde du compte pour la trésorerie
    const bal = act.filter((a) => a.balance != null).reduce((s, a) => s + Number(a.balance), 0);
    if (act.some((a) => a.balance != null))
      cfg = { ...d.cfg, soldeBanque: r2(bal), soldeDate: outils.aujourdhui };
  } catch (e) {
    const erreur = e as { status?: number; message?: string };
    echec = erreur.status === 401 ? MESSAGES_QONTO.cleRefusee : String(erreur.message);
  }

  const modifications = [
    ...ecarts('banque', d.banque, banque),
    ...ecarts('pieces', d.pieces, pieces),
  ];
  if (cfg && !egal(cfg, d.cfg)) modifications.push(regler('societe', cfg));
  return {
    modifications,
    bilan: res,
    comptes: act.map(compteVu),
    echec,
    utilisees,
    groupes,
  };
}
