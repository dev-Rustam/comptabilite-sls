/**
 * Ventes : factures, devis, clients, relances et import de factures de vente
 * (`01-base`, `03-interface`, `04-comptabilite` et `06-paie` de la v1).
 */
import { addDays, frDate, inQ, inYear, pad } from './dates';
import type { Entreprise } from './entreprise';
import {
  autreMonnaie,
  numeroVraisemblable,
  parseEInvoice,
  type FactureElectronique,
  type LecturePiece,
} from './lecture';
import { versionNouvelle } from './modele-facture';
import {
  ajouter,
  modifier,
  regler,
  remplacer,
  type Modification,
  type ResultatSaisie,
} from './modifications';
import { num, r2, type Nombre } from './nombres';
import type { Etiquette } from './social';
import { stockAt } from './stock';
import { eur, montantEnMonnaie, normTxt } from './texte';
import { sansVentilation } from './plan-comptable';
import {
  etatVente,
  facturesLiberees,
  facturesPayees,
  reglementVente,
  repartirEncaissements,
  resteAPayer,
} from './reglements-ventes';
import { invT, type TotauxVente } from './totaux';
import { champsGardes, messagesVentilation } from './ventilation';
import type {
  Client,
  Devis,
  Dossier,
  Facture,
  FichierJoint,
  GenreClient,
  LigneBanque,
  LigneVente,
} from './types';

/** Nom mis sur une facture importée dont le client n'a pas été lu. */
export const CLIENT_A_COMPLETER = 'Client à compléter';

export type GenreVente = 'facture' | 'devis';

// ───────────── Formulaire d'une facture ou d'un devis ─────────────

/** Les valeurs d'une facture ou d'un devis neuf. */
export function nouvelleVente(
  d: Dossier,
  aujourdhui: string,
): Required<
  Pick<Facture & Devis, 'date' | 'echeance' | 'validite' | 'taux' | 'statut' | 'lignes'>
> {
  return {
    date: aujourdhui,
    echeance: addDays(aujourdhui, num(d.cfg.delai ?? 30)),
    validite: addDays(aujourdhui, 30),
    taux: 20,
    statut: 'envoye',
    lignes: [{ desc: '', qte: 1, pu: '' }],
  };
}

/** Titre du formulaire et de son bouton. */
export function titresVente(
  f: { numero?: string } | null | undefined,
  genre: GenreVente = 'facture',
): { titre: string; bouton: string; supprime: string } {
  const isDev = genre === 'devis';
  return {
    titre: !f
      ? isDev
        ? 'Nouveau devis'
        : 'Nouvelle facture'
      : (isDev ? 'Devis ' : 'Facture ') + (f.numero ?? ''),
    bouton: !f ? (isDev ? 'Créer le devis' : 'Créer la facture') : 'Enregistrer',
    supprime: isDev ? 'Devis supprimé' : 'Facture supprimée',
  };
}

/** Les clients proposés dans le formulaire : ceux du carnet et ceux des factures. */
export function clientsConnus(d: Dossier): string[] {
  return [
    ...new Set(
      [...d.clients.map((c) => c.nom), ...d.factures.map((x) => x.client)].filter(
        (c): c is string => !!c && c !== CLIENT_A_COMPLETER,
      ),
    ),
  ].sort((a, b) => a.localeCompare(b, 'fr'));
}

/** Vrai si le client d'une facture reste à compléter. */
export const clientACompleter = (client: string | undefined): boolean =>
  !client || client === CLIENT_A_COMPLETER;

export interface ClientConnu {
  nom: string;
  adresse: string;
  tva: string;
  siret: string;
  /** Professionnel ou particulier, si on l'a déjà dit (v2). */
  genre?: GenreClient;
}

/**
 * Retrouve un client par son nom, sans tenir compte des accents ni des
 * majuscules : d'abord dans le carnet, sinon sur sa facture la plus récente.
 */
export function cliOf(d: Dossier, nm: unknown): ClientConnu | null {
  const k = normTxt(nm);
  if (!k) return null;
  const c = d.clients.find((x) => normTxt(x.nom) === k);
  if (c)
    return {
      nom: c.nom as string,
      adresse: c.adresse || '',
      tva: c.tva || '',
      siret: c.siret || '',
      ...(c.genre ? { genre: c.genre } : {}),
    };
  const x = [...d.factures].reverse().find((i) => normTxt(i.client) === k);
  return x
    ? {
        nom: x.client as string,
        adresse: x.clientAdr || '',
        tva: x.clientTva || '',
        siret: x.clientSiret || '',
        ...(x.clientGenre ? { genre: x.clientGenre } : {}),
      }
    : null;
}

/** Les champs « client » du formulaire. */
export interface ChampsClient {
  client: string;
  clientAdr: string;
  clientTva: string;
  clientSiret: string;
  /** Professionnel ou particulier (v2). */
  clientGenre?: GenreClient;
}

/**
 * Complète les champs du client quand son nom est reconnu.
 *
 * @param force vrai quand le client est choisi dans la liste : tout est remplacé ;
 *   sinon seuls les champs vides sont remplis
 * @returns `null` si le client n'est pas connu ; `choix` est le client à montrer dans la liste
 */
export function remplirClient(
  d: Dossier,
  champs: ChampsClient,
  force: boolean,
): (ChampsClient & { choix: string }) | null {
  const c = cliOf(d, champs.client);
  if (!c) return null;
  return {
    client: c.nom,
    clientAdr: force || !champs.clientAdr ? c.adresse : champs.clientAdr,
    clientTva: force || !champs.clientTva ? c.tva : champs.clientTva,
    clientSiret: force || !champs.clientSiret ? c.siret : champs.clientSiret,
    ...((c.genre ?? champs.clientGenre) ? { clientGenre: c.genre ?? champs.clientGenre } : {}),
    choix: clientsConnus(d).find((x) => normTxt(x) === normTxt(c.nom)) || '',
  };
}

/** Les champs du client remplis d'après l'annuaire des entreprises. */
export const clientDepuisAnnuaire = (e: Entreprise): ChampsClient => ({
  clientSiret: e.siret || e.siren,
  client: e.nom,
  clientAdr: e.adresse + '\n' + e.ville,
  clientTva: e.tva,
});

/** Les taux de TVA proposés, et celui à montrer pour le document ouvert. */
export function tauxVente(taux: Nombre): {
  options: { valeur: string; libelle: string }[];
  choisi: string;
} {
  const t = num(taux);
  const options = [
    { valeur: '20', libelle: '20 %' },
    { valeur: '10', libelle: '10 %' },
    { valeur: '5.5', libelle: '5,5 %' },
    { valeur: '0', libelle: '0 % (export, autoliquidation, exonéré)' },
  ];
  let choisi = '20';
  if (t === 10) choisi = '10';
  if (t === 5.5) choisi = '5.5';
  if (t === 0) choisi = '0';
  if (![20, 10, 5.5, 0].includes(num(taux ?? 20))) {
    options.push({
      valeur: String(t),
      libelle: String(t).replace('.', ',') + ' % (lu sur la facture)',
    });
    choisi = String(t);
  }
  return { options, choisi };
}

/**
 * Une ligne dont la désignation vient de changer : si c'est le nom d'un
 * produit du stock, la ligne lui est reliée et prend son prix de vente quand
 * elle n'a pas encore de prix.
 */
export function designerLigne(d: Dossier, ligne: LigneVente, desc: string): LigneVente {
  const p = d.produits.find((x) => x.nom === desc.trim());
  const l: LigneVente = { ...ligne, desc, pid: p ? p.id : null };
  delete l.dejaVendu;
  if (p && !num(l.pu) && num(p.prixVente)) l.pu = p.prixVente;
  return l;
}

/** Ce que l'utilisateur a saisi dans le formulaire d'une facture ou d'un devis. */
export interface SaisieVente extends ChampsClient {
  date: string;
  /** Échéance d'une facture, ou fin de validité d'un devis. */
  fin: string;
  taux: Nombre;
  lignes: LigneVente[];
  /** N° tapé à la main, pour une nouvelle facture seulement (vide : numérotation automatique). */
  numero?: string;
  /** Présenter un document déjà fait avec le modèle en cours (v2). */
  nouveauModele?: boolean;
}

/** La fiche d'un nouveau client à créer d'après un document de vente, s'il n'existe pas encore. */
export function clientDeVente(
  d: Dossier,
  b: {
    client?: string;
    clientSiret?: string;
    clientTva?: string;
    clientAdr?: string;
    clientGenre?: GenreClient;
  },
): Omit<Client, 'id'> | null {
  const nom = b.client;
  if (!nom || nom === CLIENT_A_COMPLETER) return null;
  if (d.clients.some((c) => String(c.nom || '').toLowerCase() === nom.toLowerCase())) return null;
  return {
    nom,
    siret: b.clientSiret || '',
    tva: b.clientTva || '',
    adresse: b.clientAdr || '',
    email: '',
    tel: '',
    ...(b.clientGenre ? { genre: b.clientGenre } : {}),
  };
}

/** Prochain numéro automatique : préfixe, année du document et rang sur 4 chiffres. */
export function numeroAuto(
  d: Dossier,
  date: string,
  genre: GenreVente = 'facture',
): { numero: string; rang: number } {
  const isDev = genre === 'devis';
  const k = Math.max(1, num((isDev ? d.cfg.nextDevis : d.cfg.next) || 1));
  const pref = isDev ? d.cfg.prefDevis || 'D' : d.cfg.pref || 'F';
  return { numero: pref + '-' + date.slice(0, 4) + '-' + String(k).padStart(4, '0'), rang: k };
}

/**
 * Enregistre une facture ou un devis (création ou modification).
 *
 * Une nouvelle facture prend le numéro suivant de la société, sauf si un
 * numéro est tapé à la main (refusé s'il existe déjà). Le client est ajouté
 * au carnet s'il n'y est pas. Pour une facture, une alerte signale les
 * produits dont le stock ne suffit pas.
 */
export function enregistrerVente(
  d: Dossier,
  f: Facture | Devis | null | undefined,
  saisie: SaisieVente,
  genre: GenreVente = 'facture',
): ResultatSaisie {
  const isDev = genre === 'devis';
  const col = isDev ? 'devis' : 'factures';
  const n = !f;
  const fac: Partial<Facture> = isDev || !f ? {} : f;
  const dev: Partial<Devis> = isDev && f ? f : {};
  const lignes = saisie.lignes
    .filter((l) => l.desc || num(l.pu))
    .map((l) => ({
      desc: l.desc,
      qte: num(l.qte),
      pu: num(l.pu),
      pid: l.pid || null,
      ...(l.pid && l.dejaVendu ? { dejaVendu: l.dejaVendu } : {}),
    }));
  const body: Omit<Facture & Devis, 'id'> = {
    client: saisie.client.trim(),
    clientSiret: saisie.clientSiret.replace(/\s/g, ''),
    clientTva: saisie.clientTva.trim(),
    clientAdr: saisie.clientAdr.trim(),
    date: saisie.date,
    taux: num(saisie.taux),
    lignes,
    ...(saisie.clientGenre ? { clientGenre: saisie.clientGenre } : {}),
    // un document garde la présentation prise à sa création, sauf si on demande la nouvelle
    ...(n || saisie.nouveauModele ? versionNouvelle(d) : f.modele ? { modele: f.modele } : {}),
  };
  if (isDev) {
    body.validite = saisie.fin;
    body.statut = dev.statut || 'envoye';
    if (dev.factureNum) body.factureNum = dev.factureNum;
  } else {
    body.echeance = saisie.fin;
    body.payee = !!fac.payee;
    body.datePaiement = fac.datePaiement || '';
    if (fac.relances) body.relances = fac.relances;
    if (fac.devisNum) body.devisNum = fac.devisNum;
  }
  if (!lignes.length) return { ok: false, message: 'Ajoute au moins une ligne' };
  let alerte: string | undefined;
  if (!isDev) {
    const M = stockAt(d, '9999-12-31');
    const short = lignes.filter((l) => {
      const m = l.pid && !l.dejaVendu ? M[l.pid] : undefined;
      if (!m) return false;
      const dejaSorti = n
        ? 0
        : (fac.lignes || [])
            .filter((o) => o.pid === l.pid && !o.dejaVendu)
            .reduce((s, o) => s + num(o.qte), 0);
      return m.stock + dejaSorti < l.qte;
    });
    if (short.length)
      alerte = 'Attention : stock insuffisant pour ' + short.map((l) => l.desc).join(', ');
  }
  // une facture importée garde son fichier, et ses totaux lus tant que le HT et le taux n'ont pas changé
  const source = (f || {}) as Partial<Facture>;
  if (source.fichier) body.fichier = source.fichier;
  if (source.importee) body.importee = true;
  if (
    source.totaux &&
    Math.abs(invT({ lignes, taux: body.taux }).ht - r2(source.totaux.ht)) < 0.01 &&
    num(body.taux) === num(source.taux)
  ) {
    body.totaux = source.totaux;
  }
  if (!isDev) {
    const garde = champsGardes(fac, invT(body).ht);
    Object.assign(body, garde.champs);
    if (garde.perdue)
      alerte = [alerte, 'Attention : ' + messagesVentilation.perdue].filter(Boolean).join(' · ');
  }
  const modifications: Modification[] = [];
  let message: string;
  const manual = n && !isDev && (saisie.numero || '').trim();
  if (manual) {
    if (d.factures.some((x) => x.numero === manual)) {
      return { ok: false, message: 'Ce numéro de facture existe déjà' };
    }
    body.numero = manual;
    modifications.push(ajouter(col, body));
    message = 'Facture ' + manual + ' enregistrée';
  } else if (n) {
    const { numero, rang } = numeroAuto(d, body.date as string, genre);
    body.numero = numero;
    modifications.push(ajouter(col, body));
    modifications.push(regler('societe', { ...d.cfg, [isDev ? 'nextDevis' : 'next']: rang + 1 }));
    message = (isDev ? 'Devis ' : 'Facture ') + numero + ' créé' + (isDev ? '' : 'e');
  } else {
    body.numero = f.numero;
    modifications.push(remplacer(col, f.id, body));
    message = 'Enregistré';
  }
  const client = clientDeVente(d, body);
  if (client) modifications.push(ajouter('clients', client));
  return alerte
    ? { ok: true, modifications, message, alerte }
    : { ok: true, modifications, message };
}

// ───────────── Liste des factures ─────────────

export interface LigneFacture {
  f: Facture;
  t: TotauxVente;
  etat: Etiquette;
  /** Vrai si la facture n'est pas payée et que son échéance est passée. */
  retard: boolean;
  /** Ce que le client doit encore. */
  reste: number;
}

/** Les factures de la période, de la plus récente à la plus ancienne. */
export function listeFactures(
  d: Dossier,
  y: number,
  q: number,
  aujourdhui: string,
): LigneFacture[] {
  const R = repartirEncaissements(d);
  return d.factures
    .filter((f) => inQ(f.date, y, q))
    .sort((a, b) => `${b.date}${b.numero}`.localeCompare(`${a.date}${a.numero}`, 'fr'))
    .map((f) => {
      const reglement = reglementVente(d, f, R);
      return {
        f,
        t: invT(f),
        retard: !f.payee && !!f.echeance && f.echeance < aujourdhui,
        etat: etatVente(f, reglement, aujourdhui),
        reste: reglement.reste,
      };
    });
}

/** Des factures que la liste ne montre pas, parce qu'elles sont sur une autre période. */
export interface FacturesCachees {
  /** L'année à choisir pour les voir, ou `null` si leur date n'est pas valable. */
  annee: number | null;
  factures: Facture[];
}

/**
 * Les factures absentes de la liste de la période, par année (la plus récente
 * d'abord). Sans cela, une facture importée avec une ancienne date semble
 * supprimée, alors que son numéro reste pris.
 */
export function facturesCachees(d: Dossier, y: number, q: number): FacturesCachees[] {
  const par = new Map<number | null, Facture[]>();
  for (const f of d.factures) {
    if (inQ(f.date, y, q)) continue;
    const annee = /^\d{4}-/.test(f.date ?? '') ? Number((f.date as string).slice(0, 4)) : null;
    par.set(annee, [...(par.get(annee) ?? []), f]);
  }
  return [...par]
    .map(([annee, factures]) => ({ annee, factures }))
    .sort((a, b) => (b.annee ?? -1) - (a.annee ?? -1));
}

/** Liste vide : titre et explication. */
export const AUCUNE_FACTURE = {
  titre: 'Aucune facture ce trimestre',
  texte: 'Crée ta première facture : elle sera numérotée automatiquement et téléchargeable en PDF.',
} as const;

/** Bouton « Payée » : la facture est payée aujourd'hui. */
export const marquerPayee = (id: string, aujourdhui: string): Modification =>
  modifier('factures', id, { payee: true, datePaiement: aujourdhui });

/**
 * Bouton « Changer » d'une ligne de banque classée : la ligne n'est plus
 * reliée, et la facture qu'elle payait redevient à encaisser.
 */
export function delierBanque(b: LigneBanque): Modification[] {
  const m: Modification[] = [modifier('banque', b.id, { lien: null, ...sansVentilation(b) })];
  if (b.lien && b.lien.type === 'inv' && b.lien.id) {
    m.push(modifier('factures', b.lien.id, { payee: false, datePaiement: '' }));
  }
  return m;
}

/**
 * La même chose en v2 : toutes les factures payées par la ligne sont remises à
 * jour (une facture supprimée est ignorée), et le rapprochement automatique ne
 * remet pas le lien que tu viens d'enlever.
 */
export const declasserBanque = (d: Dossier, b: LigneBanque): Modification[] =>
  facturesPayees(b).length
    ? [modifier('banque', b.id, { lien: null, ...sansVentilation(b) }), ...facturesLiberees(d, b)]
    : delierBanque(b);

// ───────────── Clients ─────────────

export interface StatsClient {
  /** Chiffre d'affaires HT de l'année. */
  ca: number;
  /** Reste dû TTC, toutes années confondues. */
  du: number;
  /** Nombre de factures. */
  n: number;
}

export function clientStats(
  d: Dossier,
  nom: string | undefined,
  y: number,
  reste: (f: Facture) => number = resteAPayer(d),
): StatsClient {
  const L = d.factures.filter((f) => f.client === nom);
  return {
    ca: r2(L.filter((f) => inYear(f.date, y)).reduce((s, f) => s + invT(f).ht, 0)),
    du: r2(L.reduce((s, f) => s + reste(f), 0)),
    n: L.length,
  };
}

/** Le carnet de clients, par ordre alphabétique, avec le chiffre de chacun. */
export function listeClients(d: Dossier, y: number): { c: Client; s: StatsClient }[] {
  const reste = resteAPayer(d);
  return [...d.clients]
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'))
    .map((c) => ({ c, s: clientStats(d, c.nom, y, reste) }));
}

export const AUCUN_CLIENT = {
  titre: 'Aucun client',
  texte:
    "Tes clients s'ajoutent tout seuls quand tu fais une facture ou un devis. Tu peux aussi les créer ici.",
} as const;

/** Ce que l'utilisateur a saisi dans la fiche d'un client. */
export interface SaisieClient {
  nom: string;
  siret: string;
  tva: string;
  email: string;
  tel: string;
  adresse: string;
  genre?: GenreClient;
}

export function enregistrerClient(c: Client | null | undefined, s: SaisieClient): ResultatSaisie {
  const body = {
    nom: s.nom.trim(),
    siret: s.siret.replace(/\s/g, ''),
    tva: s.tva.trim(),
    email: s.email.trim(),
    tel: s.tel.trim(),
    adresse: s.adresse.trim(),
    ...(s.genre ? { genre: s.genre } : {}),
  };
  return c
    ? { ok: true, modifications: [remplacer('clients', c.id, body)], message: 'Client enregistré' }
    : { ok: true, modifications: [ajouter('clients', body)], message: 'Client créé' };
}

/** La fiche d'un client remplie d'après l'annuaire des entreprises. */
export const ficheDepuisAnnuaire = (
  e: Entreprise,
): Pick<SaisieClient, 'siret' | 'nom' | 'adresse' | 'tva'> => ({
  siret: e.siret || e.siren,
  nom: e.nom,
  adresse: e.adresse + '\n' + e.ville,
  tva: e.tva,
});

// ───────────── Devis ─────────────

/** États d'un devis. */
export const DST: Readonly<Record<string, string>> = {
  envoye: 'Envoyé',
  accepte: 'Accepté',
  refuse: 'Refusé',
  facture: 'Facturé',
};

export interface LigneDevis {
  d: Devis;
  t: TotauxVente;
  /** Devis envoyé dont la date de validité est passée. */
  exp: boolean;
  /** « Facturé F-… » si le devis est devenu une facture, sinon `null` (l'état se choisit). */
  facture: string | null;
  /** Vrai si le bouton « Facturer » est proposé. */
  facturable: boolean;
}

/** Les devis de l'année, du plus récent au plus ancien. */
export function listeDevis(d: Dossier, y: number, aujourdhui: string): LigneDevis[] {
  return d.devis
    .filter((x) => inYear(x.date, y))
    .sort((a, b) => `${b.date}${b.numero}`.localeCompare(`${a.date}${a.numero}`, 'fr'))
    .map((x) => ({
      d: x,
      t: invT(x),
      exp: x.statut === 'envoye' && !!x.validite && x.validite < aujourdhui,
      facture: x.statut === 'facture' ? 'Facturé ' + (x.factureNum || '') : null,
      facturable: x.statut !== 'facture' && x.statut !== 'refuse',
    }));
}

export const aucunDevis = (y: number): { titre: string; texte: string } => ({
  titre: 'Aucun devis en ' + y,
  texte: "Fais un devis : quand le client l'accepte, il devient une facture d'un clic.",
});

/** Change l'état d'un devis (envoyé, accepté, refusé). */
export const changerEtatDevis = (id: string, statut: string): Modification =>
  modifier('devis', id, { statut });

/**
 * Transforme un devis en facture : la facture reprend le client et les lignes,
 * prend le numéro suivant, et le devis est marqué « facturé ».
 */
export function devisToFacture(
  d: Dossier,
  dv: Devis,
  aujourdhui: string,
): { modifications: Modification[]; message: string; numero: string } {
  const { numero, rang } = numeroAuto(d, aujourdhui);
  const body: Omit<Facture, 'id'> = {
    client: dv.client,
    clientSiret: dv.clientSiret || '',
    clientTva: dv.clientTva || '',
    clientAdr: dv.clientAdr || '',
    ...(dv.clientGenre ? { clientGenre: dv.clientGenre } : {}),
    ...versionNouvelle(d),
    date: aujourdhui,
    echeance: addDays(aujourdhui, num(d.cfg.delai ?? 30)),
    taux: num(dv.taux ?? 20),
    lignes: (dv.lignes || []).map((l) => ({ ...l })),
    payee: false,
    datePaiement: '',
    devisNum: dv.numero,
    numero,
  };
  return {
    modifications: [
      ajouter('factures', body),
      regler('societe', { ...d.cfg, next: rang + 1 }),
      modifier('devis', dv.id, { statut: 'facture', factureNum: numero }),
    ],
    message: 'Facture ' + numero + ' créée à partir du devis ' + dv.numero,
    numero,
  };
}

// ───────────── Relances ─────────────

export interface LigneRelance {
  f: Facture;
  /** Jours de retard. */
  j: number;
  ttc: number;
  /** Ce qui reste à payer : moins que le total si une partie est arrivée. */
  reste: number;
  /** Texte du retard : « 12 jours ». */
  retard: string;
  /** « 03/05/2026 (2) » : date de la dernière relance et nombre de relances, ou « Jamais ». */
  derniere: string;
}

/** Les factures impayées après leur échéance, de la plus en retard à la moins en retard. */
export function relances(
  d: Dossier,
  aujourdhui: string,
): { lignes: LigneRelance[]; phrase: string } {
  const reste = resteAPayer(d);
  const lignes = d.factures
    .filter((f) => !f.payee && !!f.echeance && f.echeance < aujourdhui)
    .map((f) => ({
      f,
      j: Math.round((Date.parse(aujourdhui) - Date.parse(f.echeance as string)) / 864e5),
    }))
    .sort((a, b) => b.j - a.j)
    .map(({ f, j }) => {
      const r = (f.relances || []).slice(-1)[0];
      return {
        f,
        j,
        ttc: invT(f).ttc,
        reste: reste(f),
        retard: `${j} jour${j > 1 ? 's' : ''}`,
        derniere: r ? frDate(r) + ' (' + (f.relances as string[]).length + ')' : 'Jamais',
      };
    });
  const n = lignes.length;
  return {
    lignes,
    phrase: n
      ? `${n} facture${n > 1 ? 's' : ''} en retard · ${eur(lignes.reduce((s, x) => s + x.reste, 0))} à récupérer.`
      : '',
  };
}

export const AUCUNE_RELANCE = {
  titre: 'Aucun retard de paiement',
  texte: 'Les factures non payées après leur échéance apparaîtront ici.',
} as const;

/** Nombre affiché sur l'onglet des relances : « (3) », ou rien. */
export function compteurRelances(d: Dossier, aujourdhui: string): string {
  const nl = d.factures.filter((f) => !f.payee && f.echeance && f.echeance < aujourdhui).length;
  return nl ? '(' + nl + ')' : '';
}

/**
 * Le message de relance d'une facture, à copier dans un email. Dès la
 * deuxième relance, il rappelle les pénalités de retard et l'indemnité
 * forfaitaire de 40 € (article L441-10 du Code de commerce, texte de la v1).
 */
export function texteRelance(d: Dossier, f: Facture): { texte: string; email: string } {
  const t = invT(f);
  const n = (f.relances || []).length;
  const c = d.clients.find((x) => x.nom === f.client);
  const R = reglementVente(d, f);
  const etat =
    R.lignes.length && R.reste > 0
      ? `n'est réglée qu'en partie à ce jour : nous avons reçu ${eur(R.total)}, il reste ${eur(R.reste)} à payer`
      : 'reste impayée à ce jour';
  const texte = `Objet : ${n ? 'Nouvelle relance' : 'Relance'} – facture ${f.numero}\n\nBonjour,\n\nSauf erreur de notre part, la facture ${f.numero} du ${frDate(f.date)}, d'un montant de ${eur(t.ttc)} TTC, arrivée à échéance le ${frDate(f.echeance)}, ${etat}.\n\nNous vous remercions de bien vouloir procéder à son règlement dans les meilleurs délais${d.cfg.iban ? ', par virement sur le compte IBAN ' + d.cfg.iban : ''}.\n${n >= 1 ? "\nNous vous rappelons qu'en cas de retard de paiement, des pénalités au taux de 3 fois le taux d'intérêt légal ainsi qu'une indemnité forfaitaire de 40 € pour frais de recouvrement sont exigibles (article L441-10 du Code de commerce).\n" : ''}\nSi le règlement a déjà été effectué, merci de ne pas tenir compte de ce message.\n\nCordialement,\n${d.cfg.nom || ''}`;
  return { texte, email: (c && c.email) || '' };
}

/** Note la relance du jour sur la facture. */
export function noterRelance(
  f: Facture,
  aujourdhui: string,
): { modifications: Modification[]; message: string } {
  return {
    modifications: [modifier('factures', f.id, { relances: [...(f.relances || []), aujourdhui] })],
    message: 'Relance notée',
  };
}

export const messagesRelance = {
  copie: 'Message copié',
  copieImpossible: 'Sélectionne le texte et copie-le avec Ctrl+C',
  conseil: 'Copie ce message dans ton email, puis note la relance.',
} as const;

// ───────────── Import de factures de vente ─────────────

/** Les lignes d'un fichier CSV (séparateur deviné : point-virgule, virgule ou tabulation). */
export function csvRows(texte: string): string[][] {
  const text = texte.replace(/^\ufeff/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const sep = [';', ',', '\t'].sort(
    (a, b) => first.split(b).length - first.split(a).length,
  )[0] as string;
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cur);
      cur = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Une date lue dans un fichier (JJ/MM/AAAA ou AAAA-MM-JJ) en AAAA-MM-JJ, ou vide. */
export const toISO = (valeur: unknown): string => {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- comme en v1
  const v = String(valeur || '').trim();
  let m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const a = m[3] as string;
    return (a.length === 2 ? '20' + a : a) + '-' + pad(m[2] as string) + '-' + pad(m[1] as string);
  }
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
};

/** Le taux de TVA usuel (20, 10, 5,5 ou 0 %) le plus proche de TVA ÷ HT. */
export const guessRate = (ht: number, tva: number): number => {
  if (!ht) return 20;
  const r = (tva / ht) * 100;
  return [20, 10, 5.5, 0].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
};

/** Ce qui a été lu d'une facture de vente à importer. */
export interface VenteLue {
  numero?: string;
  date?: string;
  echeance?: string;
  client?: string;
  clientSiret?: string;
  ht?: number | null;
  tva?: number | null;
  ttc?: number | null;
  payee?: boolean;
  fichier?: FichierJoint;
}

/** La facture créée par un import (sans identifiant). */
export type FactureImportee = Omit<Facture, 'id'>;

/** Construit la facture d'une vente importée : une seule ligne, et les totaux lus. */
export function saleDoc(o: VenteLue, aujourdhui: string): FactureImportee {
  const ht = o.ht != null ? r2(o.ht) : o.ttc != null ? r2(o.ttc - (o.tva || 0)) : 0;
  const tva = o.tva != null ? r2(o.tva) : o.ttc != null ? r2(o.ttc - ht) : 0;
  const ttc = o.ttc != null ? r2(o.ttc) : r2(ht + tva);
  return {
    numero: o.numero,
    client: o.client || CLIENT_A_COMPLETER,
    clientSiret: o.clientSiret || '',
    clientTva: '',
    clientAdr: '',
    date: o.date || aujourdhui,
    echeance: o.echeance || '',
    taux: guessRate(ht, tva),
    lignes: [
      { desc: 'Facture importée' + (o.numero ? ' n° ' + o.numero : ''), qte: 1, pu: ht, pid: null },
    ],
    totaux: { ht, tva, ttc },
    payee: !!o.payee,
    datePaiement: o.payee ? o.date || '' : '',
    importee: true,
    ...(o.fichier ? { fichier: o.fichier } : {}),
  };
}

/**
 * Les factures d'un fichier CSV de ventes. Il faut une ligne de titres avec un
 * numéro de facture et un montant. Rend `null` si le fichier n'est pas reconnu.
 */
export function ventesDuCsv(texte: string, aujourdhui: string): FactureImportee[] | null {
  const rows = csvRows(texte);
  const hi = rows.findIndex(
    (r) => r.some((c) => /fact|num|n°/i.test(c)) && r.some((c) => /ttc|total|montant|ht/i.test(c)),
  );
  if (hi < 0) return null;
  const H = (rows[hi] as string[]).map((c) => c.trim().toLowerCase());
  const col = (re: RegExp): number => H.findIndex((h) => re.test(h));
  const cN = col(/n°|num|facture/);
  const cD = col(/^date|date (de )?facture|émission|emission/);
  const cC = col(/client|raison|nom/);
  const cH = col(/\bht\b|hors/);
  const cT = col(/tva/);
  const cTT = (() => {
    const i = col(/ttc/);
    return i >= 0 ? i : H.findIndex((h) => /total|montant/.test(h) && !/\bht\b|hors|tva/.test(h));
  })();
  const cE = col(/[ée]ch[ée]ance/);
  const cP = col(/pay[ée]|r[ée]gl|statut/);
  const out: FactureImportee[] = [];
  for (const r of rows.slice(hi + 1)) {
    const g = (i: number): string => (i >= 0 ? (r[i] || '').trim() : '');
    const ttc = cTT >= 0 && g(cTT) ? num(g(cTT)) : null;
    const ht = cH >= 0 && g(cH) ? num(g(cH)) : null;
    const tva = cT >= 0 && g(cT) ? num(g(cT)) : null;
    if (ttc == null && ht == null) continue;
    out.push(
      saleDoc(
        {
          numero: g(cN),
          date: toISO(g(cD)),
          client: g(cC),
          ht,
          tva,
          ttc,
          echeance: toISO(g(cE)),
          payee: /oui|pay|r[ée]gl|yes|true|1/i.test(g(cP)),
        },
        aujourdhui,
      ),
    );
  }
  return out;
}

/** Vrai si le fichier choisi pour l'import des ventes est un CSV. */
export const estCsvVentes = (nom: string, type: string): boolean =>
  /\.csv$/i.test(nom) || type === 'text/csv';

/** Ce qu'une facture électronique dit d'une vente, sans ses montants. */
const venteSansMontants = (e: FactureElectronique, fichier: FichierJoint): VenteLue => ({
  numero: e.numero,
  date: e.date,
  echeance: e.echeance,
  client: e.client,
  clientSiret: String(e.clientSiren || '').replace(/\D/g, ''),
  fichier,
});

/** La facture de vente tirée d'une facture électronique en euros (XML, ou XML dans un PDF). */
export const venteDeFactureElectronique = (
  e: FactureElectronique,
  fichier: FichierJoint,
  aujourdhui: string,
): FactureImportee =>
  saleDoc({ ...venteSansMontants(e, fichier), ht: e.ht, tva: e.tva, ttc: e.ttc }, aujourdhui);

/**
 * La facture de vente tirée de la lecture d'un PDF ou d'une photo. Si le
 * montant n'a pas été lu, la facture est créée à zéro, à compléter.
 */
export const venteDeLecture = (
  r: LecturePiece,
  fichier: FichierJoint,
  aujourdhui: string,
): FactureImportee =>
  r.status === 'lue'
    ? saleDoc(
        {
          // un mot pris pour un numéro (« Date », « Client ») ferait refuser la facture suivante
          numero: r.numero && numeroVraisemblable(r.numero) ? r.numero : '',
          date: r.date,
          ht: r.ht as number | null | undefined,
          tva: r.tva as number | null | undefined,
          ttc: r.ttc as number | null | undefined,
          fichier,
        },
        aujourdhui,
      )
    : saleDoc(
        {
          numero: '',
          date: r.date || aujourdhui,
          ht: 0,
          tva: 0,
          ttc: 0,
          fichier,
          client: 'À compléter (montant non lu)',
        },
        aujourdhui,
      );

/**
 * Une facture de vente dans une autre monnaie que l'euro (v2). Elle n'est pas
 * enregistrée tant que ses montants en euros ne sont pas tapés : aucun taux de
 * change n'est deviné. La v1 prenait ses montants pour des euros.
 */
export interface VenteEnMonnaie {
  /** Ce qui est lu sur la facture, sans ses montants. */
  lue: VenteLue;
  /** Le code de sa monnaie (USD, CHF…). */
  monnaie: string;
  /** Ses montants dans cette monnaie (`null` : lue par le serveur, qui ne les garde pas). */
  montants: TotauxVente | null;
}

/** La facture à compléter en euros, si une lecture en a trouvé une dans une autre monnaie. */
function venteEnMonnaie(
  e: FactureElectronique | null,
  r: LecturePiece | null,
  fichier: FichierJoint,
): VenteEnMonnaie | null {
  const monnaie = autreMonnaie(e ? e.devise : r?.devise);
  if (!monnaie) return null;
  return e
    ? {
        lue: venteSansMontants(e, fichier),
        monnaie,
        montants: { ht: e.ht, tva: e.tva, ttc: e.ttc },
      }
    : {
        lue: { numero: r?.numero, date: r?.date, echeance: r?.echeance, fichier },
        monnaie,
        montants: null,
      };
}

/** Un fichier choisi pour l'import des ventes. */
export interface FichierVente {
  nom: string;
  /** Type MIME annoncé. */
  type: string;
}

/** Ce dont la lecture des fichiers de vente a besoin (stockage, lecture des PDF et des photos). */
export interface OutilsVentes<F extends FichierVente> {
  /** Le contenu d'un fichier texte (CSV ou XML). */
  texte(f: F): Promise<string>;
  /** Range le fichier avec ceux de la société. Une erreur : le fichier est compté « non reconnu ». */
  envoyer(f: F): Promise<FichierJoint>;
  /** La facture électronique rangée dans un PDF (Factur-X), s'il y en a une. */
  xmlDuPdf(f: F): Promise<string | null>;
  /** Lit le fichier comme un justificatif (texte du PDF, lecture d'image, IA). */
  lire(f: F, fichier: FichierJoint): Promise<LecturePiece>;
}

/**
 * Lit les fichiers choisis pour l'import des ventes, dans l'ordre : un CSV
 * donne une facture par ligne ; un XML ou un PDF contenant une facture
 * électronique donne ses montants exacts ; tout autre PDF ou photo est lu
 * comme un justificatif. Une facture dans une autre monnaie que l'euro est mise
 * à part (`enMonnaie`), en attendant ses montants en euros.
 */
export async function lireVentes<F extends FichierVente>(
  d: Dossier,
  fichiers: readonly F[],
  outils: OutilsVentes<F>,
  aujourdhui: string,
): Promise<{ docs: FactureImportee[]; bad: number; enMonnaie: VenteEnMonnaie[] }> {
  const docs: FactureImportee[] = [];
  const enMonnaie: VenteEnMonnaie[] = [];
  let bad = 0;
  for (const f of fichiers) {
    if (estCsvVentes(f.nom, f.type)) {
      const L = ventesDuCsv(await outils.texte(f), aujourdhui);
      if (!L) bad++;
      else docs.push(...L);
      continue;
    }
    let fichier: FichierJoint;
    try {
      const up = await outils.envoyer(f);
      fichier = { id: up.id, name: f.nom };
    } catch {
      bad++;
      continue;
    }
    let e: FactureElectronique | null = null;
    if (/xml/i.test(f.type) || /\.xml$/i.test(f.nom))
      e = parseEInvoice(await outils.texte(f), d.cfg.siret);
    else if (/\.pdf$/i.test(f.nom) || /pdf/.test(f.type)) {
      const x = await outils.xmlDuPdf(f);
      if (x) e = parseEInvoice(x, d.cfg.siret);
    }
    const r = e ? null : await outils.lire(f, fichier);
    const attente = venteEnMonnaie(e, r, fichier);
    if (attente) enMonnaie.push(attente);
    else if (e) docs.push(venteDeFactureElectronique(e, fichier, aujourdhui));
    else if (r) docs.push(venteDeLecture(r, fichier, aujourdhui));
  }
  return { docs, bad, enMonnaie };
}

/** Ce que l'import des ventes ajoute. */
export interface ImportVentes {
  modifications: Modification[];
  /** Factures ajoutées. */
  ok: number;
  /** Factures déjà présentes (même numéro), ignorées. */
  skip: number;
  /** Les factures ignorées, et celle qui porte déjà leur numéro. */
  refusees: VenteRefusee[];
}

/** Une facture pas importée, parce que son numéro est déjà pris. */
export interface VenteRefusee {
  lue: FactureImportee;
  /** La facture enregistrée qui porte ce numéro (absente : il est en double dans les fichiers choisis). */
  existante?: Facture;
}

/**
 * Prépare l'import de factures de vente : une facture dont le numéro existe
 * déjà n'est pas réimportée ; une facture sans numéro en reçoit un
 * (« IMP-date-code ») ; les nouveaux clients sont ajoutés au carnet.
 *
 * @param hasard source de hasard pour le code des numéros provisoires
 */
export function importVentes(
  d: Dossier,
  docs: readonly FactureImportee[],
  aujourdhui: string,
  hasard: () => number = Math.random,
): ImportVentes {
  const have = new Set(d.factures.map((f) => f.numero));
  const R: ImportVentes = { modifications: [], ok: 0, skip: 0, refusees: [] };
  const clients: Dossier = { ...d, clients: [...d.clients] };
  for (const doc of docs) {
    const f = { ...doc };
    if (!f.numero) {
      f.numero =
        'IMP-' +
        (f.date || aujourdhui).replace(/-/g, '') +
        '-' +
        hasard().toString(36).slice(2, 6).toUpperCase();
    }
    if (have.has(f.numero)) {
      R.skip++;
      R.refusees.push({ lue: doc, existante: d.factures.find((x) => x.numero === f.numero) });
      continue;
    }
    have.add(f.numero);
    R.modifications.push(ajouter('factures', f));
    R.ok++;
    const c = clientDeVente(clients, f);
    if (c) {
      R.modifications.push(ajouter('clients', c));
      clients.clients.push({ id: '', ...c });
    }
  }
  return R;
}

/** Pourquoi une facture n'a pas été importée, en clair. */
export function raisonRefus(
  { lue, existante }: { lue: Pick<VenteLue, 'numero'>; existante?: Facture },
  y: number,
  q: number,
): string {
  const n = `n° ${lue.numero}`;
  if (!existante) return `Le ${n} est en double dans les fichiers choisis.`;
  const ou = !inQ(existante.date, y, q)
    ? " Elle n'apparaît pas dans la liste parce qu'elle est sur une autre période."
    : existante.suivi === 'archive'
      ? ' Elle est rangée dans Archives.'
      : '';
  return `Le ${n} est déjà celui d'une facture enregistrée : ${existante.client || 'sans client'}, ${frDate(existante.date)}, ${eur(invT(existante).ttc)}.${ou}`;
}

/** Importe quand même une facture refusée : elle reçoit un numéro provisoire, à corriger. */
export const importerQuandMeme = (
  d: Dossier,
  r: VenteRefusee,
  aujourdhui: string,
  hasard: () => number = Math.random,
): ImportVentes => importVentes(d, [{ ...r.lue, numero: '' }], aujourdhui, hasard);

/**
 * Importe une facture dans une autre monnaie, une fois ses montants tapés en
 * euros. Si son numéro est déjà pris, elle est rendue dans `refusees`, comme
 * les autres, avec ses montants en euros.
 */
export function importerEnEuros(
  d: Dossier,
  v: VenteEnMonnaie,
  saisie: { ht: string; tva: string },
  aujourdhui: string,
  hasard: () => number = Math.random,
): { ok: true; import: ImportVentes } | { ok: false; message: string } {
  if (!/\d/.test(saisie.ht)) return { ok: false, message: 'Tape le montant HT en euros' };
  if (!/\d/.test(saisie.tva))
    return { ok: false, message: "Tape la TVA en euros (0 s'il n'y en a pas)" };
  const { ht, tva, ttc } = totalEnEuros(saisie);
  const doc = saleDoc({ ...v.lue, ht, tva, ttc }, aujourdhui);
  return { ok: true, import: importVentes(d, [doc], aujourdhui, hasard) };
}

/** Les montants tapés en euros, au centime, et leur total. */
export function totalEnEuros(saisie: { ht: string; tva: string }): TotauxVente {
  const ht = r2(num(saisie.ht));
  const tva = r2(num(saisie.tva));
  return { ht, tva, ttc: r2(ht + tva) };
}

/** Ce que montre l'écran pour une facture qui attend ses montants en euros. */
export function decrireVenteEnMonnaie({ lue, monnaie, montants }: VenteEnMonnaie): string {
  const m = (n: number): string => montantEnMonnaie(n, monnaie);
  return [
    lue.numero ? 'Facture n° ' + lue.numero : 'Facture sans numéro',
    lue.client,
    frDate(lue.date),
    montants
      ? `HT ${m(montants.ht)} + TVA ${m(montants.tva)} = TTC ${m(montants.ttc)}`
      : 'montants en ' + monnaie,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Message de fin de l'import des ventes.
 *
 * @param enMonnaie factures qui attendent leurs montants en euros
 */
export const messageImportVentes = (ok: number, skip: number, bad: number, enMonnaie = 0): string =>
  `${ok} facture${ok > 1 ? 's' : ''} importée${ok > 1 ? 's' : ''}${skip ? ' · ' + skip + ' déjà présente' + (skip > 1 ? 's' : '') : ''}${bad ? ' · ' + bad + ' fichier' + (bad > 1 ? 's' : '') + ' non reconnu' + (bad > 1 ? 's' : '') : ''}${enMonnaie ? ' · ' + enMonnaie + ' pas en euros : tape ' + (enMonnaie > 1 ? 'leurs' : 'ses') + ' montants' : ''}. Vérifie le client et les montants.`;
