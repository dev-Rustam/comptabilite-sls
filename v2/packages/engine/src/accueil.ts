/**
 * Page d'accueil : TVA de la période, chiffres clés et choses à faire
 * (`render` et `renderHome` de la v1).
 */
import { MOIS, inQ, perLab } from './dates';
import { DOC_T, docAlerts } from './documents';
import { checks } from './rapprochement';
import { resteAPayer } from './reglements-ventes';
import { resultat } from './resultat';
import { eur } from './texte';
import { buyT } from './totaux';
import { sansJustificatif } from './trajets';
import { tvaAttenteTxt, tvaMonth, tvaQ, type Tva } from './tva';
import type { Dossier } from './types';

/** Un morceau de phrase : en rouge (alerte) ou cliquable vers un onglet. */
export interface Morceau {
  texte: string;
  alerte?: boolean;
  /** Onglet ouvert par un clic. */
  onglet?: string;
}

export interface Tuile {
  libelle: string;
  valeur: string;
  note?: string;
}

export interface MoisAccueil extends Tva {
  m: number;
  nom: string;
  /** Largeur des barres, en % de la plus grande. */
  largeurColl: number;
  largeurDed: number;
}

export interface Accueil {
  /** « TVA à payer · 2e trimestre 2026 » ou « Crédit de TVA · … ». */
  titre: string;
  /** Montant de TVA à payer, ou du crédit. */
  tva: number;
  detail: string;
  echeance: string;
  mois: MoisAccueil[];
  tuiles: Tuile[];
  aFaire: Morceau[][];
}

/** Nom de la société affiché en haut de l'écran. */
export const enTete = (d: Dossier): string =>
  d.cfg.nom
    ? d.cfg.nom + (d.cfg.siret ? ' · SIRET ' + d.cfg.siret : '')
    : "Société à renseigner dans l'onglet Société";

/**
 * La page d'accueil pour la période choisie.
 *
 * @param q trimestre (1 à 4), ou 0 pour l'année entière
 */
export function accueil(d: Dossier, y: number, q: number, aujourdhui: string): Accueil {
  const t = tvaQ(d, y, q);
  const attente = tvaAttenteTxt(d, y, q);
  const nm = q * 3 + 1;
  const ny = nm > 12 ? y + 1 : y;
  const ms = (q ? [q * 3 - 2, q * 3 - 1, q * 3] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).map(
    (m) => ({
      m,
      ...tvaMonth(d, y, m),
    }),
  );
  const mx = Math.max(1, ...ms.map((x) => Math.max(x.coll, x.ded)));
  const impay = d.factures.filter((f) => !f.payee);
  const reste = resteAPayer(d);
  const aEnc = impay.reduce((s, f) => s + reste(f), 0);
  const late = impay.filter((f) => f.echeance && f.echeance < aujourdhui);
  const nonRap = d.banque.filter((b) => !b.lien && inQ(b.date, y, q));
  const sansJ = d.achats.filter((a) => sansJustificatif(a) && inQ(a.date, y, q));
  const cout = d.achats.filter((a) => inQ(a.date, y, q)).reduce((s, a) => s + buyT(a).cout, 0);
  const per = q ? 'ce trimestre' : 'cette année';
  const pl = (n: number): string => (n > 1 ? 's' : '');

  const aFaire: Morceau[][] = [];
  if (!d.cfg.nom)
    aFaire.push([{ texte: 'Remplis les informations de ta société pour tes factures.' }]);
  if (late.length) {
    aFaire.push([
      { texte: `${late.length} facture${pl(late.length)} en retard de paiement`, alerte: true },
      { texte: ' : relance tes clients.' },
    ]);
  }
  if (sansJ.length)
    aFaire.push([{ texte: `${sansJ.length} achat${pl(sansJ.length)} sans justificatif ${per}.` }]);
  if (nonRap.length) {
    aFaire.push([
      {
        texte: `${nonRap.length} ligne${pl(nonRap.length)} de banque à relier à une facture ou un achat.`,
      },
    ]);
  }
  if (!d.banque.some((b) => inQ(b.date, y, q))) {
    aFaire.push([
      { texte: 'Importe ton relevé bancaire ' + (q ? 'du trimestre.' : "de l'année.") },
    ]);
  }
  const K = checks(d, y, aujourdhui);
  if (K.miss.length) {
    aFaire.push([
      {
        texte: `${K.miss.length} dépense${pl(K.miss.length)} de ${y} sans facture`,
        onglet: 'pieces',
      },
      { texte: ' : dépose tes factures dans Justificatifs.' },
    ]);
  }
  const { A, miss } = docAlerts(d, aujourdhui);
  if (A.length) {
    aFaire.push([
      {
        texte:
          A.length +
          ' document' +
          pl(A.length) +
          ' à mettre à jour (' +
          A.slice(0, 3)
            .map((x) => x.d.nom)
            .join(', ') +
          (A.length > 3 ? '…' : '') +
          ') : onglet Documents.',
      },
    ]);
  }
  if (d.documents.length && miss.length) {
    aFaire.push([
      { texte: 'Document manquant : ' + miss.map((k) => DOC_T[k]?.l).join(', ') + '.' },
    ]);
  }
  if (!aFaire.length) {
    aFaire.push([
      { texte: 'Tout est à jour pour ' + per + ". Tu peux envoyer l'export à ton comptable." },
    ]);
  }

  return {
    titre: (t.net < 0 ? 'Crédit de TVA' : 'TVA à payer') + ' · ' + perLab(y, q),
    tva: Math.abs(t.net),
    detail:
      'Collectée ' +
      eur(t.coll) +
      ' − déductible ' +
      eur(t.ded) +
      '. Import autoliquidé : ' +
      eur(t.auto) +
      ' dû et déduit, donc 0 € à payer.' +
      (attente ? ' En attente : ' + attente + '.' : ''),
    echeance: q
      ? 'À déclarer et payer en ' +
        MOIS[(nm - 1) % 12] +
        ' ' +
        ny +
        ', à la date de ton calendrier fiscal.'
      : "Total de l'année : la TVA se déclare et se paie chaque trimestre (choisis un trimestre pour voir l'échéance).",
    mois: ms.map((x) => ({
      ...x,
      nom: MOIS[x.m - 1] as string,
      largeurColl: (x.coll / mx) * 100,
      largeurDed: (x.ded / mx) * 100,
    })),
    tuiles: [
      { libelle: 'Ventes HT ' + (q ? 'du trimestre' : "de l'année"), valeur: eur(t.ventesHT) },
      { libelle: 'Achats et droits HT', valeur: eur(cout) },
      {
        libelle: 'Reste à encaisser',
        valeur: eur(aEnc),
        note: late.length
          ? late.length + ' en retard'
          : impay.length + ' facture' + pl(impay.length),
      },
      { libelle: 'Lignes banque à rapprocher', valeur: String(nonRap.length), note: per },
      { libelle: 'Résultat estimé ' + y, valeur: eur(resultat(d, y).res), note: 'avant impôt' },
    ],
    aFaire,
  };
}
