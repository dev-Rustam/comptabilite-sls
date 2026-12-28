/**
 * Les écrans simples d'un client : sa TVA, ce qu'on lui doit, les tickets qui manquent et ses
 * bulletins de paie. L'API les prépare sur le dossier complet, puis n'envoie que ces lignes : le
 * client voit des chiffres justes sans recevoir le détail de la comptabilité.
 */
import { accueil } from './accueil';
import { MOIS } from './dates';
import { phraseDepot } from './depot-lien';
import { type Droits, permet } from './droits';
import { num, r2 } from './nombres';
import { checks } from './rapprochement';
import { resteAPayer } from './reglements-ventes';
import { cmp } from './texte';
import type { Dossier, Piece } from './types';

/** Un paiement de la banque dont la facture ou le ticket manque. */
export interface TicketManquant {
  /** L'opération de banque. */
  id: string;
  date: string;
  libelle: string;
  /** Ce qui a été payé. */
  montant: number;
}

/** Où en est un document déposé, en mots simples. */
export type EtatDepot = 'range' | 'recu' | 'verifier';
export const TEXTES_DEPOT: Readonly<Record<EtatDepot, string>> = {
  range: 'Rangé',
  recu: 'Reçu',
  verifier: 'À vérifier par ton comptable',
};

export interface DocumentDepose {
  id: string;
  nom: string;
  /** Le fichier à ouvrir. */
  fichier: string;
  /** Le jour du dépôt, AAAA-MM-JJ. */
  le: string;
  fournisseur: string;
  montant: number | null;
  etat: EtatDepot;
  /** Qui l'a envoyé, quand c'est par un lien de 24 h. */
  depot: string;
}

export interface BulletinClient {
  id: string;
  /** « Novembre 2026 ». */
  mois: string;
  annee: number;
  salarie: string;
  net: number;
}

export interface EspaceClient {
  /** La TVA de la période : le même montant que sur l'accueil du comptable. */
  tva?: { titre: string; montant: number; echeance: string };
  /** Les factures pas encore payées par les clients. */
  encaisser?: { nombre: number; montant: number; retard: number };
  tickets?: { manquants: TicketManquant[]; deposes: DocumentDepose[] };
  bulletins?: BulletinClient[];
}

const etatDepot = (p: Piece): EtatDepot =>
  p.bankId || p.achatId
    ? 'range'
    : p.status === 'a_saisir' || p.status === 'erreur'
      ? 'verifier'
      : 'recu';

const majuscule = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * @param q trimestre (1 à 4), ou 0 pour l'année entière
 */
export function espaceClient(
  d: Dossier,
  droits: Droits | null,
  y: number,
  q: number,
  aujourdhui: string,
): EspaceClient {
  const E: EspaceClient = {};
  if (permet(droits, 'accueil', 'voir')) {
    const A = accueil(d, y, q, aujourdhui);
    E.tva = { titre: A.titre, montant: A.tva, echeance: A.echeance };
  }
  if (permet(droits, 'ventes', 'voir')) {
    const reste = resteAPayer(d);
    const L = d.factures.filter((f) => !f.payee);
    E.encaisser = {
      nombre: L.length,
      montant: r2(L.reduce((s, f) => s + reste(f), 0)),
      retard: L.filter((f) => f.echeance && f.echeance < aujourdhui).length,
    };
  }
  if (permet(droits, 'justificatifs', 'voir')) {
    E.tickets = {
      manquants: checks(d, y, aujourdhui)
        .miss.map((b) => ({
          id: b.id,
          date: b.date ?? '',
          libelle: b.libelle ?? '',
          montant: -num(b.montant),
        }))
        .sort((a, b) => cmp(b.date, a.date)),
      deposes: d.pieces
        .filter((p) => p.sens !== 'vente')
        .map((p): DocumentDepose => ({
          id: p.id,
          nom: p.name ?? '',
          fichier: p.fileId ?? '',
          le: (p.ajoute ?? '').slice(0, 10),
          fournisseur: p.fournisseur ?? '',
          montant: p.ttc == null || p.ttc === '' ? null : num(p.ttc),
          etat: etatDepot(p),
          depot: phraseDepot(p),
        }))
        .sort((a, b) => cmp(b.le, a.le)),
    };
  }
  if (permet(droits, 'bulletins', 'voir')) {
    E.bulletins = d.paie
      // un bulletin recopié à la main n'a pas de feuille à télécharger
      .filter((x) => x.mois && x.detail && x.variables)
      .sort(
        (a, b) => cmp(String(b.mois), String(a.mois)) || cmp(String(a.salarie), String(b.salarie)),
      )
      .map((x) => {
        const [annee = '', mois = ''] = String(x.mois).split('-');
        return {
          id: x.id,
          mois: `${majuscule(MOIS[+mois - 1] ?? '')} ${annee}`,
          annee: Number(annee),
          salarie: x.salarie ?? '',
          net: num(x.net),
        };
      });
  }
  return E;
}
