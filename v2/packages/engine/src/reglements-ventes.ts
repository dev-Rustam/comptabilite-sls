/**
 * Paiement des factures de vente : quels virements ont payé une facture, ce
 * qu'il reste à payer, et le choix des virements à la main. Ajouté par la v2 ;
 * le lien posé sur la ligne de banque est celui de la v1 (`type: 'inv'`).
 */
import { frDate } from './dates';
import { joursEntre, memeEpoque, porteLeNom, toleranceEncaissement } from './encaissements';
import { ecarter, noterPaiements, recents } from './liens-paiements';
import { modifier, type Modification, type ResultatSaisie } from './modifications';
import { num, r2 } from './nombres';
import { ecartPaiements, type EcartPaiements, type PaiementPropose } from './paiements';
import { compteDe, sansVentilation } from './plan-comptable';
import type { Etiquette } from './social';
import { cleTiers, cmp, eur, normTxt } from './texte';
import { invT } from './totaux';
import type { Dossier, Facture, LigneBanque } from './types';

// ───────────── Ce que paie chaque virement ─────────────

/** Le montant reçu par une ligne d'encaissement. */
export const recu = (b: LigneBanque): number => r2(num(b.montant));

/** Les factures qu'un encaissement paie (la v1 en met plusieurs dans `ids`). */
export const facturesPayees = (b: Pick<LigneBanque, 'lien'>): string[] =>
  b.lien?.type === 'inv' ? [...new Set([b.lien.id, ...(b.lien.ids ?? [])])] : [];

/** Les encaissements reliés à une facture. */
export const encaissementsFacture = (d: Dossier, f: Pick<Facture, 'id'>): LigneBanque[] =>
  d.banque.filter((b) => facturesPayees(b).includes(f.id));

/** Un virement relié à une facture, et ce qu'il paie pour elle. */
export interface PartVirement {
  b: LigneBanque;
  part: number;
}

export interface Repartition {
  /** Pour chaque facture, ses virements du plus ancien au plus récent. */
  parts: Map<string, PartVirement[]>;
  /** Pour chaque virement relié, ce qu'il a de plus que ses factures. */
  surplus: Map<string, number>;
}

/**
 * Partage chaque virement entre ses factures, de la plus ancienne à la plus
 * récente : chacune prend ce qui lui manque. Ce qui est en trop reste sur la
 * dernière, et peut payer une autre facture du même client.
 */
export function repartirEncaissements(d: Dossier): Repartition {
  const factures = new Map(d.factures.map((f) => [f.id, f]));
  const reste = new Map<string, number>();
  const R: Repartition = { parts: new Map(), surplus: new Map() };
  const lies = d.banque
    .filter((b) => b.lien?.type === 'inv')
    .map((b) => ({
      b,
      F: facturesPayees(b)
        .flatMap((id) => factures.get(id) ?? [])
        .sort((x, y) => cmp(String(x.date), String(y.date))),
    }))
    // un virement d'une seule facture ne peut payer qu'elle : il passe en premier
    .sort(
      (x, y) =>
        Number(x.F.length > 1) - Number(y.F.length > 1) || cmp(String(x.b.date), String(y.b.date)),
    );
  for (const { b, F } of lies) {
    let libre = recu(b);
    F.forEach((f, i) => {
      const manque = reste.get(f.id) ?? invT(f).ttc;
      const prise = Math.max(0, r2(Math.min(libre, manque)));
      libre = r2(libre - prise);
      reste.set(f.id, r2(manque - prise));
      const part = i === F.length - 1 ? r2(prise + libre) : prise;
      R.parts.set(f.id, [...(R.parts.get(f.id) ?? []), { b, part }]);
    });
    R.surplus.set(b.id, libre);
  }
  for (const L of R.parts.values()) L.sort((x, y) => cmp(String(x.b.date), String(y.b.date)));
  return R;
}

// ───────────── Où en est une facture ─────────────

/** Le paiement d'une facture de vente. */
export interface ReglementVente extends EcartPaiements {
  lignes: PartVirement[];
  /** Le montant TTC de la facture. */
  du: number;
  /** Ce que le client doit encore (0 si la facture est marquée payée). */
  reste: number;
}

/** Vrai si ce qui est arrivé en banque paie la facture, à l'écart accepté par la v1 près. */
const soldee = (R: Pick<ReglementVente, 'lignes' | 'ecart' | 'du'>): boolean =>
  R.lignes.length > 0 && R.ecart <= toleranceEncaissement(R.du);

export function reglementVente(
  d: Dossier,
  f: Facture,
  R: Repartition = repartirEncaissements(d),
): ReglementVente {
  const lignes = R.parts.get(f.id) ?? [];
  const parts = new Map(lignes.map((l) => [l.b, l.part]));
  const du = invT(f).ttc;
  const E = ecartPaiements(du, [...parts.keys()], (b) => parts.get(b) ?? 0);
  return {
    lignes,
    du,
    ...E,
    // sans paiement relié, c'est le total : une facture négative reste comptée comme en v1
    reste: f.payee ? 0 : lignes.length ? Math.max(0, E.ecart) : du,
  };
}

/** Ce que chaque facture doit encore, calculé une fois pour toute une liste. */
export function resteAPayer(d: Dossier): (f: Facture) => number {
  const R = repartirEncaissements(d);
  return (f) => reglementVente(d, f, R).reste;
}

/**
 * L'état du paiement d'une facture : « Payée le », « En retard », « À
 * encaisser » comme en v1, et ce qui reste quand une partie est arrivée.
 */
export function etatVente(f: Facture, R: ReglementVente, aujourdhui: string): Etiquette {
  if (f.payee) return { niveau: 'ok', texte: 'Payée ' + frDate(f.datePaiement) };
  const retard = !!f.echeance && f.echeance < aujourdhui;
  if (R.lignes.length && R.reste > 0) {
    const texte = 'Reste ' + eur(R.reste);
    return retard
      ? { niveau: 'alerte', texte: 'En retard · ' + texte.toLowerCase() }
      : { niveau: 'neutre', texte };
  }
  return retard
    ? { niveau: 'alerte', texte: 'En retard' }
    : { niveau: 'neutre', texte: 'À encaisser' };
}

export const messagesReglement = {
  sansBanque:
    "Marquée payée, mais aucun encaissement n'est relié en banque : elle reste due dans le compte client et dans le bilan.",
  incomplet: (manque: number): string =>
    `Marquée payée, mais il manque ${eur(manque)} en banque : cette somme reste due dans le compte client.`,
  autreFacture: 'Un de ces paiements paie déjà une autre facture',
  autreClient: "Un virement ne peut payer que les factures d'un même client",
  retire: 'Lien retiré : la facture redevient à encaisser',
  aEncaisser: 'La facture redevient à encaisser',
  ecarte: 'Noté : ce paiement ne sera plus proposé pour cette facture',
  sansFacture: 'Lien retiré : ce virement ne paie plus de facture',
} as const;

/** Ce qui cloche quand une facture est marquée payée sans que la banque le montre (vide sinon). */
export function remarqueReglement(f: Facture, R: ReglementVente): string {
  if (!f.payee || R.du <= 0 || soldee(R)) return '';
  return R.lignes.length ? messagesReglement.incomplet(R.ecart) : messagesReglement.sansBanque;
}

/** Annule « Payée » : la facture attend de nouveau son paiement. */
export const remettreAEncaisser = (f: Facture): ResultatSaisie => ({
  ok: true,
  modifications: [modifier('factures', f.id, { payee: false, datePaiement: '' })],
  message: messagesReglement.aEncaisser,
});

// ───────────── Les virements possibles ─────────────

/** Le client dont ce virement paie déjà des factures, ou au nom de qui il est rangé. */
export function clientDuVirement(d: Dossier, b: LigneBanque): string {
  const F = facturesPayees(b);
  const f = d.factures.find((x) => F.includes(x.id));
  return String(f?.client ?? b.tiers ?? '').trim();
}

/** Ce qu'un virement peut payer pour cette facture : sa part, ce qu'il a en trop, ou tout. */
export const montantPour = (R: Repartition, f: Pick<Facture, 'id'>, b: LigneBanque): number =>
  R.parts.get(f.id)?.find((x) => x.b.id === b.id)?.part ?? R.surplus.get(b.id) ?? recu(b);

/**
 * Les encaissements qu'on peut relier à cette facture. Un virement qui paie
 * déjà une autre facture du même client est proposé s'il a de l'argent en trop.
 */
export function encaissementsPossibles(
  d: Dossier,
  f: Pick<Facture, 'id' | 'client'>,
  R: Repartition = repartirEncaissements(d),
): LigneBanque[] {
  const client = cleTiers(f.client);
  const connues = new Set(d.factures.map((x) => x.id));
  return recents(
    d.banque.filter((b) => {
      if (num(b.montant) <= 0 || b.lien?.type === 'buy') return false;
      const F = facturesPayees(b).filter((id) => connues.has(id));
      if (!F.length || F.includes(f.id)) return true;
      return (R.surplus.get(b.id) ?? 0) > 1 && cleTiers(clientDuVirement(d, b)) === client;
    }),
  );
}

/** Vrai si le libellé du virement porte le numéro de la facture. */
export function citeLaFacture(b: LigneBanque, f: Pick<Facture, 'numero'>): boolean {
  const morceaux = normTxt(f.numero)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const numero = morceaux.join('');
  // un numéro trop court, ou qui ressemble à une année, se trouve partout
  if (numero.length < 4 || !/\d/.test(numero) || /^(19|20)\d\d$/.test(numero)) return false;
  return new RegExp('(^|[^a-z0-9])' + morceaux.join('[^a-z0-9]*') + '($|[^a-z0-9])').test(
    normTxt(b.libelle),
  );
}

/** Note d'un virement proposé dans la fenêtre de choix, mais trop peu sûr pour le compte client. */
const PEU_SUR = 5;

/** Les virements qui peuvent payer la facture, ou ce qu'il en reste, du plus probable au moins probable. */
export function proposerEncaissements(
  d: Dossier,
  f: Facture,
  R: Repartition = repartirEncaissements(d),
): PaiementPropose[] {
  const { lignes, du, ecart } = reglementVente(d, f, R);
  const relies = new Set(lignes.map((l) => l.b.id));
  const libres = encaissementsPossibles(d, f, R).filter((b) => !relies.has(b.id));
  const cherche = lignes.length && ecart > 0 ? ecart : du;
  const L = noterPaiements(libres, {
    du: cherche,
    nom: f.client,
    date: f.date,
    montant: (b) => montantPour(R, f, b),
    raisonNom: 'nom du client',
    enRetard: true,
  });
  const NUMERO = 'n° de la facture';
  const notes = new Map(L.map((p) => [p.b.id, p]));
  for (const b of libres) {
    const p = notes.get(b.id);
    if (!citeLaFacture(b, f)) {
      // plus gros que la facture : il en paie peut-être plusieurs
      if (!p && montantPour(R, f, b) > cherche && porteLeNom(b, f) && memeEpoque(b, f))
        notes.set(b.id, { b, note: PEU_SUR, raisons: ['nom du client', 'plus que la facture'] });
      continue;
    }
    notes.set(b.id, {
      b,
      note: (p?.note ?? 0) + 200,
      raisons: [...(p?.raisons ?? []), NUMERO],
    });
  }
  return [...notes.values()].sort((x, y) => y.note - x.note);
}

// ───────────── Relier ─────────────

/** Le dossier avec ces liens de banque, sans rien enregistrer : sert à voir ce que ça donne. */
export const avecLiens = (
  d: Dossier,
  liens: ReadonlyMap<string, LigneBanque['lien']>,
): Dossier => ({
  ...d,
  banque: d.banque.map((b) => (liens.has(b.id) ? { ...b, lien: liens.get(b.id) } : b)),
});

/** Ce que devient la facture une fois ces liens posés : payée à la date du dernier virement, ou non. */
function etatApres(
  apres: Dossier,
  f: Facture,
  R: Repartition,
): { champs: Pick<Facture, 'payee' | 'datePaiement'>; reglement: ReglementVente } {
  const reglement = reglementVente(apres, f, R);
  const payee = soldee(reglement);
  return {
    champs: { payee, datePaiement: payee ? reglement.lignes.at(-1)?.b.date : '' },
    reglement,
  };
}

/** Le lien d'un virement vers ses factures ; `null` s'il n'en paie plus aucune. */
export const lienVers = (ids: readonly string[]): LigneBanque['lien'] =>
  ids[0] ? { type: 'inv', id: ids[0], ids: [...ids] } : null;

const poserLiens = (d: Dossier, liens: ReadonlyMap<string, LigneBanque['lien']>): Modification[] =>
  d.banque
    .filter((b) => liens.has(b.id))
    .map((b) => modifier('banque', b.id, { lien: liens.get(b.id), ...sansVentilation(b) }));

/**
 * Relie ces virements, et seulement eux, à la facture (aucun : le lien est
 * retiré). Elle devient payée à la date du dernier, sauf s'il manque plus que
 * l'écart accepté par la v1 : un acompte ne la solde pas. Un virement retiré
 * n'est plus remis tout seul.
 */
export function relierEncaissements(
  d: Dossier,
  f: Facture,
  ids: readonly string[],
): ResultatSaisie {
  const possibles = encaissementsPossibles(d, f);
  if (ids.some((id) => !possibles.some((b) => b.id === id)))
    return { ok: false, message: messagesReglement.autreFacture };
  const avant = encaissementsFacture(d, f);
  const connues = new Set(d.factures.map((x) => x.id));
  const liens = new Map<string, LigneBanque['lien']>();
  const autres = (b: LigneBanque): string[] =>
    facturesPayees(b).filter((id) => id !== f.id && connues.has(id));
  // un virement retiré qui payait aussi d'autres factures continue de payer les autres
  for (const b of avant) if (!ids.includes(b.id)) liens.set(b.id, lienVers(autres(b)));
  for (const b of possibles)
    if (ids.includes(b.id) && !avant.includes(b)) liens.set(b.id, lienVers([...autres(b), f.id]));
  const apres = avecLiens(d, liens);
  const { champs, reglement } = etatApres(apres, f, repartirEncaissements(apres));
  return {
    ok: true,
    modifications: [
      ...poserLiens(d, liens),
      modifier('factures', f.id, { ...champs, ...ecarter(f, avant, ids) }),
    ],
    message: !ids.length
      ? messagesReglement.retire
      : (ids.length > 1 ? 'Paiements reliés' : 'Paiement relié') +
        ' à la facture' +
        suite(reglement, !!champs.payee),
  };
}

/** « · il reste 80,00 € à payer », « · 5,00 € de trop », ou rien. */
function suite(R: ReglementVente, payee: boolean): string {
  if (!payee) return ` · il reste ${eur(R.ecart)} à payer`;
  return R.ecart ? ' · ' + R.etiquette.texte.toLowerCase() : '';
}

/** « Non, ce n'est pas ça » : ce virement n'est plus proposé pour cette facture. */
export const refuserEncaissement = (f: Facture, id: string): ResultatSaisie => ({
  ok: true,
  modifications: [
    modifier('factures', f.id, { ecartes: [...new Set([...(f.ecartes ?? []), id])] }),
  ],
  message: messagesReglement.ecarte,
});

/**
 * Les factures que ce virement payait, quand on le range ailleurs : elles
 * redeviennent à encaisser, sauf si d'autres virements les paient en entier.
 * Une facture supprimée est ignorée : l'API refuserait de la modifier.
 */
export function facturesLiberees(d: Dossier, b: LigneBanque): Modification[] {
  const F = d.factures.filter((f) => facturesPayees(b).includes(f.id));
  if (!F.length) return [];
  const apres = avecLiens(d, new Map([[b.id, null]]));
  const R = repartirEncaissements(apres);
  return F.map((f) =>
    modifier('factures', f.id, { ...etatApres(apres, f, R).champs, ...ecarter(f, [b], []) }),
  );
}

// ───────────── Depuis un virement : quelles factures paie-t-il ? ─────────────

/** Une facture qu'un virement peut payer. */
export interface FactureAPayer {
  f: Facture;
  /** Ce qui manque en banque pour la payer, sans compter ce virement. */
  manque: number;
  raisons: string[];
}

/**
 * Les factures que ce virement peut payer : celles de son client (toutes si on
 * ne sait pas de qui il vient) dont il manque de l'argent en banque.
 */
export function facturesPourVirement(d: Dossier, b: LigneBanque): FactureAPayer[] {
  const client = cleTiers(clientDuVirement(d, b));
  const sans = avecLiens(d, new Map([[b.id, null]]));
  const R = repartirEncaissements(sans);
  const relies = facturesPayees(b);
  const note = (x: FactureAPayer): number =>
    (relies.includes(x.f.id) ? 1000 : 0) +
    (x.raisons[0] === 'même montant' ? 10 : 0) +
    x.raisons.length;
  return d.factures
    .filter((f) => !client || cleTiers(f.client) === client)
    .map((f): FactureAPayer => {
      const manque = reglementVente(sans, f, R).ecart;
      return {
        f,
        manque,
        raisons: [
          ...(Math.abs(manque - recu(b)) < 0.011 ? ['même montant'] : []),
          ...(citeLaFacture(b, f) ? ['n° de la facture'] : []),
          ...(!client && porteLeNom(b, f) ? ['nom du client'] : []),
        ],
      };
    })
    .filter((x) => relies.includes(x.f.id) || x.manque > toleranceEncaissement(invT(x.f).ttc))
    .sort((x, y) => note(y) - note(x) || joursEntre(b, x.f) - joursEntre(b, y.f));
}

/** Relie le virement à ces factures, et seulement à elles. */
export function relierFactures(d: Dossier, b: LigneBanque, ids: readonly string[]): ResultatSaisie {
  const choisies = d.factures
    .filter((f) => ids.includes(f.id))
    .sort((x, y) => cmp(String(x.date), String(y.date)));
  if (new Set(choisies.map((f) => cleTiers(f.client))).size > 1)
    return { ok: false, message: messagesReglement.autreClient };
  const liens = new Map([[b.id, lienVers(choisies.map((f) => f.id))]]);
  const apres = avecLiens(d, liens);
  const R = repartirEncaissements(apres);
  const touchees = d.factures.filter(
    (f) => choisies.includes(f) || facturesPayees(b).includes(f.id),
  );
  const libre = R.surplus.get(b.id) ?? 0;
  const manque = r2(
    choisies.reduce((s, f) => {
      const x = etatApres(apres, f, R);
      return x.champs.payee ? s : s + x.reglement.ecart;
    }, 0),
  );
  return {
    ok: true,
    modifications: [
      ...poserLiens(d, liens),
      ...touchees.map((f) =>
        modifier('factures', f.id, {
          ...etatApres(apres, f, R).champs,
          ...ecarter(
            f,
            facturesPayees(b).includes(f.id) ? [b] : [],
            choisies.includes(f) ? [b.id] : [],
          ),
        }),
      ),
    ],
    message: !choisies.length
      ? messagesReglement.sansFacture
      : `Paiement relié à ${choisies.length > 1 ? `${choisies.length} factures` : 'la facture'}` +
        (manque > 0
          ? ` · il reste ${eur(manque)} à payer`
          : libre > 1
            ? ` · ${eur(libre)} de trop`
            : ''),
  };
}

// ───────────── Dans les comptes clients : à relier ? ─────────────

/** Un virement qui semble payer une facture, à confirmer. */
export interface EncaissementPropose {
  f: Facture;
  b: LigneBanque;
  /** Ce que le virement paierait, et ce qui resterait après. */
  montant: number;
  reste: number;
  raison: string;
}

/** Les clients qui devaient déjà de l'argent dans le bilan de départ. */
export const clientsAuDepart = (d: Dossier): Set<string> =>
  new Set(
    (d.ouv.tiers ?? [])
      .filter((t) => t.compte === '411' && num(t.montant))
      .map((t) => cleTiers(t.nom || t.code)),
  );

/** Un virement rangé à la main au nom d'un client (compte 411), sans facture. */
export const auNomDuClient = (b: LigneBanque): boolean =>
  b.lien?.type === 'other' &&
  (b.ventilation?.length ?? 0) < 2 &&
  (compteDe(b.lien.id) ?? '').startsWith('411');

/**
 * Les virements qui semblent payer une facture pas encore payée en banque : un
 * par facture, le plus probable. Rien n'est relié ici, l'utilisateur confirme.
 *
 * @param client la clé d'un client (`cleTiers`), ou rien pour tous
 */
export function encaissementsProposes(d: Dossier, client?: string): EncaissementPropose[] {
  const R = repartirEncaissements(d);
  const depart = clientsAuDepart(d);
  const pris = new Set<string>();
  const L: EncaissementPropose[] = [];
  const attente = d.factures
    .filter((f) => client === undefined || cleTiers(f.client) === client)
    .map((f) => ({ f, manque: reglementVente(d, f, R).ecart }))
    .filter(({ f, manque }) => manque > toleranceEncaissement(invT(f).ttc))
    .flatMap(({ f, manque }) =>
      proposerEncaissements(d, f, R)
        .filter(
          ({ b, note }) =>
            note > PEU_SUR &&
            !f.ecartes?.includes(b.id) &&
            // rangé au nom de ce client, il règle peut-être ce qu'il devait au départ
            !(auNomDuClient(b) && depart.has(cleTiers(b.tiers))) &&
            // rangé au nom d'un autre
            !(b.tiers && cleTiers(b.tiers) !== cleTiers(f.client)),
        )
        .map((p) => ({ f, manque, p })),
    )
    // le plus sûr d'abord ; à égalité, la facture la plus ancienne
    .sort((x, y) => y.p.note - x.p.note || cmp(String(x.f.date), String(y.f.date)));
  const servies = new Set<string>();
  for (const { f, manque, p } of attente) {
    if (pris.has(p.b.id) || servies.has(f.id)) continue;
    pris.add(p.b.id);
    servies.add(f.id);
    const montant = montantPour(R, f, p.b);
    L.push({
      f,
      b: p.b,
      montant,
      reste: Math.max(0, r2(manque - montant)),
      raison: p.raisons.join(', '),
    });
  }
  return L.sort((x, y) => cmp(String(x.f.date), String(y.f.date)));
}
