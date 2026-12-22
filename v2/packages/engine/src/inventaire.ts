/**
 * Écritures d'inventaire saisies en fin d'année : dépréciations, provisions,
 * charges à payer, produits à recevoir, charges et produits constatés d'avance,
 * congés payés, créances irrécouvrables (`OD_T` de la v1).
 */
import { num, r2 } from './nombres';
import type { EcritureInventaire } from './types';

/** Une ligne d'écriture : compte, débit, crédit. */
export type LigneOd = [compte: string, debit: number, credit: number];

interface TypeBase {
  /** Libellé du type. */
  l: string;
  /** Explication montrée à l'utilisateur. */
  aide: string;
}

/**
 * Provision ou dépréciation : on saisit le montant total à la clôture, et le
 * moteur passe la dotation ou la reprise de la différence avec l'an passé.
 */
export interface TypeProvision extends TypeBase {
  provision: true;
  /** Comptes de dotation et de reprise. */
  dot: string;
  rep: string;
  /** Compte de la provision. */
  cpt: (o: EcritureInventaire) => string;
}

/** Écriture simple, annulée le 1er janvier suivant si `extourne` est vrai. */
export interface TypeRegularisation extends TypeBase {
  provision?: false;
  extourne?: boolean;
  lines: (o: EcritureInventaire, montant: number, tva: number) => LigneOd[];
}

export type TypeInventaire = TypeProvision | TypeRegularisation;

export const OD_T: Readonly<Record<string, TypeInventaire>> = {
  depclient: {
    l: "Dépréciation d'une créance client douteuse",
    provision: true,
    dot: '68174',
    rep: '78174',
    cpt: () => '491',
    aide: 'Montant HT que tu risques de ne pas récupérer. Chaque année, indique le montant total à la clôture : le logiciel passe la dotation ou la reprise de la différence.',
  },
  depstock: {
    l: 'Dépréciation du stock',
    provision: true,
    dot: '68173',
    rep: '78173',
    cpt: () => '397',
    aide: 'Perte de valeur du stock (produits abîmés, invendables, prix de revente inférieur au coût).',
  },
  provrisque: {
    l: 'Provision pour risques et charges',
    provision: true,
    dot: '6815',
    rep: '7815',
    cpt: (o) => o.compte || '1511',
    aide: 'Litige, garantie donnée aux clients, amende probable… Montant total à la clôture.',
  },
  fnp: {
    l: 'Charge à payer (facture fournisseur non parvenue)',
    extourne: true,
    lines: (o, m, tv) => [
      [o.compte || '6226', m, 0],
      ...(tv ? ([['44586', tv, 0]] as LigneOd[]) : []),
      ['4081', 0, r2(m + tv)],
    ],
    aide: "Service ou marchandise reçu cette année dont la facture arrivera l'an prochain. Annulée automatiquement le 1er janvier.",
  },
  fae: {
    l: 'Produit à recevoir (facture client à établir)',
    extourne: true,
    lines: (o, m, tv) => [
      ['4181', r2(m + tv), 0],
      [o.compte || '707', 0, m],
      ...(tv ? ([['44587', 0, tv]] as LigneOd[]) : []),
    ],
    aide: "Vente livrée cette année mais facturée l'an prochain. Annulée automatiquement le 1er janvier.",
  },
  cca: {
    l: "Charge constatée d'avance",
    extourne: true,
    lines: (o, m) => [
      ['486', m, 0],
      [o.compte || '616', 0, m],
    ],
    aide: "Part d'une charge payée cette année qui concerne l'an prochain (assurance, loyer, abonnement). Montant HT.",
  },
  pca: {
    l: "Produit constaté d'avance",
    extourne: true,
    lines: (o, m) => [
      [o.compte || '707', m, 0],
      ['487', 0, m],
    ],
    aide: "Part d'une vente facturée cette année mais livrée l'an prochain. Montant HT.",
  },
  conges: {
    l: 'Congés payés à payer',
    extourne: true,
    lines: (o, m) => {
      const ch = r2((m * num(o.taux || 42)) / 100);
      return [
        ['6412', m, 0],
        ['4282', 0, m],
        ['6451', ch, 0],
        ['4382', 0, ch],
      ];
    },
    aide: 'Congés acquis et pas encore pris au 31 décembre (montant brut). Les charges sociales sont calculées avec le taux indiqué.',
  },
  irrecouvrable: {
    l: 'Créance irrécouvrable (perte)',
    lines: (o, m, tv) => [
      ['6541', m, 0],
      ...(tv ? ([['44571', tv, 0]] as LigneOd[]) : []),
      [o.douteuse ? '416' : '411', 0, r2(m + tv)],
    ],
    aide: "Client définitivement défaillant (liquidation, certificat d'irrécouvrabilité). La TVA collectée est récupérée.",
  },
};
