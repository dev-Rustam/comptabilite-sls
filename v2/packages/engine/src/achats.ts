/**
 * Achats et imports : liste et formulaire (`01-base` et `03-interface` de la v1).
 */
import { inQ } from './dates';
import { ajouter, remplacer, type ResultatSaisie } from './modifications';
import { num, r2, type Nombre } from './nombres';
import { TYPES } from './plan-comptable';
import { eur } from './texte';
import { buyT, type TotauxAchat } from './totaux';
import { achatSelonRegle, categorieDuCompte, messagesTvaAchat } from './tva-achats';
import type { Achat, Dossier, FichierJoint, ProduitAchete } from './types';
import { champsGardes, lignesVentilees, messagesVentilation } from './ventilation';

export interface LigneAchat {
  a: Achat;
  t: TotauxAchat;
  /** Libellé du type : import, France et UE, frais. */
  type: string;
}

/** Les achats de la période, du plus récent au plus ancien. */
export function listeAchats(d: Dossier, y: number, q: number): LigneAchat[] {
  return d.achats
    .filter((a) => inQ(a.date, y, q))
    .sort((a, b) => (b.date as string).localeCompare(a.date as string, 'fr'))
    .map((a) => ({ a, t: buyT(a), type: TYPES[a.type as string] || (a.type as string) }));
}

export const AUCUN_ACHAT = {
  titre: 'Aucun achat ce trimestre',
  texte:
    'Ajoute tes imports de Chine (avec le relevé de la douane), tes achats en France et tes frais de transitaire.',
} as const;

/** Un achat neuf : un import, daté d'aujourd'hui. */
export const nouvelAchat = (aujourdhui: string): Pick<Achat, 'type' | 'date'> => ({
  type: 'import',
  date: aujourdhui,
});

/** TVA proposée quand un montant est tapé : 20 % du montant, au centime. */
export const tvaProposee = (montant: Nombre): string => r2(num(montant) * 0.2).toFixed(2);

/** Total TTC affiché sous le HT et la TVA d'un achat. */
export const ttcAchat = (ht: Nombre, tva: Nombre): string => eur(num(ht) + num(tva));

/** Ce que l'utilisateur a saisi dans le formulaire d'un achat. */
export interface SaisieAchat {
  /** import, france ou frais. */
  type: string;
  date: string;
  fournisseur: string;
  libelle: string;
  ht: Nombre;
  /** TVA écrite sur la facture (achat en France ou frais). */
  tva?: Nombre;
  /** TVA à déduire, si elle a été choisie ; sinon ce que la règle permet (v2). */
  deduite?: Nombre | null;
  /** Import : droits de douane, base de la TVA et TVA autoliquidée. */
  droits?: Nombre;
  base?: Nombre;
  tvaImport?: Nombre;
  /** Produits reçus, pour le stock. */
  produits: ProduitAchete[];
  /** Justificatif qui vient d'être envoyé ; sinon celui de l'achat est gardé. */
  justif?: FichierJoint | null;
}

/**
 * Enregistre un achat (création ou modification). Un import n'a pas de TVA
 * payée : elle est autoliquidée. Les frais n'ont pas de produits. Le hors taxe
 * et la TVA tapés sont ceux de la facture : la TVA qui ne se récupère pas passe
 * dans la charge (v2).
 */
export function enregistrerAchat(
  d: Dossier,
  a: Achat | null | undefined,
  s: SaisieAchat,
): ResultatSaisie {
  const imp = s.type === 'import';
  // un avoir reste un achat en moins, que son montant soit tapé avec ou sans le signe (v2)
  const montant = (v: Nombre): number => (a?.avoir ? -Math.abs(num(v)) : num(v));
  const body: Omit<Achat, 'id'> = {
    type: s.type,
    date: s.date,
    fournisseur: s.fournisseur.trim(),
    libelle: s.libelle.trim(),
    ht: montant(s.ht),
    tva: imp ? 0 : montant(s.tva),
    droits: imp ? num(s.droits) : 0,
    base: imp ? num(s.base) : 0,
    tvaImport: imp ? num(s.tvaImport) : 0,
    justif: s.justif || (a && a.justif) || null,
    produits:
      s.type === 'frais'
        ? []
        : s.produits
            .filter((l) => (l.pid && num(l.qte) > 0) || l.horsStock)
            .map((l) => ({
              pid: l.pid || null,
              qte: num(l.qte),
              montant: num(l.montant),
              ...(l.desc ? { desc: l.desc } : {}),
              ...(!l.pid && l.horsStock ? { horsStock: true } : {}),
            })),
  };
  const tva = num(body.tva);
  const voulue = imp || s.deduite == null ? undefined : montant(s.deduite);
  // du même côté que la facture, et pas plus qu'elle
  if (voulue !== undefined && (voulue * tva < 0 || Math.abs(voulue) > Math.abs(tva)))
    return { ok: false, message: messagesTvaAchat.trop };
  const [ligne] = lignesVentilees(a?.ventilation);
  const cat = categorieDuCompte('', ligne?.compte ?? '', a?.cat);
  const {
    id: _id,
    ventilation: devinee,
    ...fiche
  } = achatSelonRegle(
    d.cfg,
    {
      ...body,
      id: '',
      ...(cat ? { cat } : {}),
      ...(a?.avoir ? { avoir: true } : {}),
      ...(a?.ventilation?.length ? { ventilation: a.ventilation } : {}),
    },
    voulue,
  );
  const garde = champsGardes(a, num(fiche.ht));
  // le compte d'un achat déjà enregistré ne change que si on le demande
  Object.assign(body, fiche, !a && devinee ? { ventilation: devinee } : {}, garde.champs);
  return a
    ? {
        ok: true,
        modifications: [remplacer('achats', a.id, body)],
        message: 'Achat enregistré',
        ...(garde.perdue ? { alerte: 'Attention : ' + messagesVentilation.perdue } : {}),
      }
    : { ok: true, modifications: [ajouter('achats', body)], message: 'Achat ajouté' };
}

export const messagesAchat = {
  supprime: 'Achat supprimé',
  envoi: 'Envoi du justificatif…',
  envoiImpossible: "Le justificatif n'a pas pu être envoyé",
  sansProduit: "Crée tes produits dans l'onglet Stock pour indiquer ici les quantités reçues.",
} as const;
