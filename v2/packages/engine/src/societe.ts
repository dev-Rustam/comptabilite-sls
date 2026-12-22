/**
 * Fiche de la société : valeurs affichées, enregistrement et remplissage
 * d'après l'annuaire des entreprises (`fillCo` et formulaire `coForm` de la v1).
 */
import { CCN, ccnFor } from './conventions';
import type { Entreprise } from './entreprise';
import { regler, type Modification, type ResultatSaisie } from './modifications';
import { num } from './nombres';
import type { ConfigSociete } from './types';

/** Les champs de la fiche, dans l'ordre du formulaire. */
export const CHAMPS_SOCIETE = [
  'nom',
  'forme',
  'adr',
  'ville',
  'siret',
  'tvai',
  'rcs',
  'iban',
  'mail',
  'pref',
  'next',
  'delai',
  'prefDevis',
  'nextDevis',
  'soldeBanque',
  'soldeDate',
  'isReduit',
  'isPlafond',
  'naf',
  'convention',
] as const;

export type ChampSociete = (typeof CHAMPS_SOCIETE)[number];
export type SaisieSociete = Record<ChampSociete, string>;

/**
 * Valeurs proposées tant que la fiche n'est pas remplie : numérotation à
 * partir de 1, paiement à 30 jours, taux réduit d'impôt sur les sociétés
 * jusqu'à 42 500 € de bénéfice (valeurs de la v1).
 */
export const DEF_SOCIETE: Readonly<Partial<Record<ChampSociete, string | number>>> = {
  next: 1,
  delai: 30,
  pref: 'F',
  prefDevis: 'D',
  nextDevis: 1,
  isReduit: 'oui',
  isPlafond: 42500,
};

/** Ce que le formulaire affiche pour chaque champ. */
export function ficheSociete(cfg: ConfigSociete): SaisieSociete {
  const s = {} as SaisieSociete;

  for (const k of CHAMPS_SOCIETE) s[k] = String(cfg[k] ?? DEF_SOCIETE[k] ?? '');
  return s;
}

/** Enregistre la fiche : les champs saisis remplacent ceux de la société, le reste est gardé. */
export function enregistrerSociete(cfg: ConfigSociete, saisie: SaisieSociete): ResultatSaisie {
  const c: Record<string, unknown> = { ...cfg };
  for (const k of CHAMPS_SOCIETE) c[k] = saisie[k].trim();
  c.next = Math.max(1, parseInt(c.next as string) || 1);
  c.nextDevis = Math.max(1, parseInt(c.nextDevis as string) || 1);
  c.delai = parseInt(c.delai as string) || 0;
  c.isPlafond = num(c.isPlafond) || 42500;
  return { ok: true, modifications: [regler('societe', c)], message: 'Informations enregistrées' };
}

/**
 * Remplit la fiche d'après l'annuaire des entreprises. Le nom, l'adresse, le
 * SIRET, la TVA et le code APE sont remplacés ; la forme, le RCS et la
 * convention collective ne le sont que s'ils sont vides. Les conventions
 * (IDCC), la date de création et le dirigeant sont notés sur la société.
 *
 * @param nbSalaries nombre de salariés (au-delà de 10, le bâtiment change de convention)
 */
export function societeDepuisAnnuaire(
  cfg: ConfigSociete,
  saisie: SaisieSociete,
  e: Entreprise,
  nbSalaries: number,
): { saisie: SaisieSociete; cfg: ConfigSociete } {
  const s = { ...saisie };
  const c = { ...cfg };
  s.nom = e.nom;
  s.adr = e.adresse;
  s.ville = e.ville;
  s.siret = e.siret || e.siren;
  s.tvai = e.tva;
  if (e.forme && !s.forme) s.forme = e.forme;
  if (e.rcs && !s.rcs) s.rcs = e.rcs;
  if (e.naf) s.naf = e.naf;
  c.idcc = e.idcc || [];
  if (e.creation) c.creation = c.creation || e.creation;
  if (e.dirigeant) c.dirigeant = c.dirigeant || e.dirigeant;
  const F = ccnFor(e.naf, e.idcc, nbSalaries);
  if (F.ids.length && !s.convention) {
    s.convention = F.ids.map((i) => CCN[i]?.nom).join(' / ') + ' (IDCC ' + F.ids.join(', ') + ')';
  }
  return { saisie: s, cfg: c };
}

// ───────────── Plaquette pour la banque ─────────────

/** Les quelques lignes demandées avant de créer la plaquette pour la banque. */
export interface SaisiePlaquette {
  presentation: string;
  dirigeant: string;
  creation: string;
  demande: string;
}

export const textesPlaquette = {
  titre: 'Plaquette pour la banque',
  aide: (y: number): string =>
    `Quelques lignes pour présenter ta société (gardées pour la prochaine fois). Les chiffres viennent de ta comptabilité ${y}.`,
  champs: {
    presentation: {
      libelle: "Présentation de l'activité",
      exemple:
        "Ex. : importation et distribution de sprinklers et d'équipements de protection incendie auprès des installateurs…",
    },
    dirigeant: { libelle: 'Dirigeant', exemple: 'Prénom Nom, Président' },
    creation: { libelle: 'Date de création', exemple: '' },
    demande: {
      libelle: 'Objet de la demande (facultatif)',
      exemple: 'Ex. : ligne de crédit de 50 000 € pour financer le stock',
    },
  },
  bouton: 'Créer la plaquette',
} as const;

/** Ce qui est déjà connu de la société pour la plaquette. */
export const fichePlaquette = (cfg: ConfigSociete): SaisiePlaquette => ({
  presentation: cfg.presentation || '',
  dirigeant: cfg.dirigeant || '',
  creation: cfg.creation || '',
  demande: cfg.demande || '',
});

/**
 * Avant de dessiner la plaquette : la présentation tapée est gardée dans la
 * fiche de la société (sauf pour un compte en lecture seule), et la plaquette
 * se dessine avec la fiche ainsi complétée.
 */
export function preparerPlaquette(
  cfg: ConfigSociete,
  s: SaisiePlaquette,
  lectureSeule: boolean,
): { cfg: ConfigSociete; modifications: Modification[] } {
  const b: ConfigSociete = {
    ...cfg,
    presentation: s.presentation.trim(),
    dirigeant: s.dirigeant.trim(),
    creation: s.creation,
    demande: s.demande.trim(),
  };
  return { cfg: b, modifications: lectureSeule ? [] : [regler('societe', b)] };
}
