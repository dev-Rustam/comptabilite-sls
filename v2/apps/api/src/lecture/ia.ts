import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import type { ConfigSociete, LigneBanque, ReponseIa } from '@compta/engine';
import { TYPES } from '../fichiers/signatures';
import type { Lancer } from './ocr';

/**
 * Lecture d'une facture ou d'un ticket par l'IA (Claude), en secours quand la
 * lecture classique échoue : port de `aiRead` de la v1. La consigne envoyée
 * est celle de la v1, mot pour mot ; l'appel passe par le SDK officiel
 * d'Anthropic. Chaque lecture est facturée à l'usage sur la clé
 * `ANTHROPIC_API_KEY`.
 */

/** Les catégories proposées à l'IA (celles de la v1). */
export const CAT_KEYS =
  'fourn (petit matériel), marchandises, carbu (carburant), peage, deplac (déplacements), repas, vehic (entretien véhicule), assur, loyer, energie, telecom (téléphone, internet, poste), abo (logiciels et abonnements), frais (frais bancaires), autre';

/** Activité de la société principale, dite à l'IA par la v1. Les autres sociétés n'en ont pas. */
export const ACTIVITE_PRINCIPALE = ', qui importe et revend des sprinklers';

/**
 * Place laissée à la réponse. La v1 demandait 600 jetons ; les modèles
 * actuels réfléchissent avant de répondre et cette réflexion compte dans la
 * limite : avec 600, la réponse pouvait être coupée avant le JSON. Seuls les
 * jetons vraiment produits sont facturés.
 */
export const JETONS_MAX = 4096;

/** Des statuts avec une dizaine d'associés demandent une réponse plus longue qu'une facture. */
export const JETONS_DOCUMENT = 8192;

/** Durée d'attente d'une réponse, comme en v1. */
export const DELAI_IA_MS = 90_000;

export const MESSAGES_IA = {
  nonConfiguree: 'IA non configurée',
  introuvable: 'fichier introuvable',
  heic: 'photo HEIC illisible sur ce serveur',
  cleRefusee: 'Clé ANTHROPIC_API_KEY refusée',
  credit: 'Crédit épuisé sur ton compte Anthropic',
  illisible: "réponse de l'IA illisible",
  erreur: (detail: string | number): string => 'IA : ' + detail,
  // cas que la v1 ne distinguait pas
  type: "l'IA ne lit que les PDF et les photos",
  refus: "l'IA n'a pas voulu lire ce document",
  coupee: "réponse de l'IA coupée avant la fin",
  injoignable: "l'IA ne répond pas, réessaie plus tard",
} as const;

/** Une lecture par l'IA qui n'aboutit pas ; le message est affiché tel quel. */
export class ErreurIa extends Error {
  constructor(
    message: string,
    /** `no_key` : l'IA n'est pas réglée sur ce serveur. */
    readonly code: 'no_key' | 'ia' = 'ia',
  ) {
    super(message);
    this.name = 'ErreurIa';
  }
}

/** Ce que l'IA a lu, et ce que la lecture a consommé. */
export type LectureIa = ReponseIa & { usage: Anthropic.Usage | null };

const IMAGES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type TypeImage = (typeof IMAGES)[number];
const estImage = (t: string): t is TypeImage => (IMAGES as readonly string[]).includes(t);

/**
 * Le document tel qu'il est envoyé à l'IA : un PDF tel quel, une photo
 * redressée et réduite à 1568 points de côté (JPEG).
 */
export async function blocIa(
  run: Lancer,
  f: string,
  temporaire: string = tmpdir(),
): Promise<Anthropic.DocumentBlockParam | Anthropic.ImageBlockParam> {
  const ext = extname(f).toLowerCase();
  if (ext === '.pdf') {
    return {
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: (await readFile(f)).toString('base64'),
      },
    };
  }
  const tmp = await mkdtemp(join(temporaire, 'ia-'));
  try {
    const out = join(tmp, 'p.jpg');
    try {
      await run(
        'convert',
        [f + '[0]', '-auto-orient', '-resize', '1568x1568>', '-quality', '85', out],
        60000,
      );
    } catch {
      if (ext === '.heic') throw new ErreurIa(MESSAGES_IA.heic);
      await copyFile(f, out);
    }
    const octets = await readFile(out);
    const type =
      octets.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'image/jpeg'
        : TYPES[ext] || 'image/jpeg';
    // la v1 envoyait quand même le fichier, et l'IA le refusait : on le dit tout de suite
    if (!estImage(type)) throw new ErreurIa(MESSAGES_IA.type);
    return {
      type: 'image',
      source: { type: 'base64', media_type: type, data: octets.toString('base64') },
    };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

/** Les paiements encore sans justificatif montrés à l'IA : les 120 plus récents. */
export function paiementsIa(banque: readonly LigneBanque[]): string[] {
  return banque
    .filter((b) => Number(b.montant) < 0 && !b.justif)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 120)
    .map(
      (b) =>
        b.id +
        ' | ' +
        b.date +
        ' | ' +
        String(b.libelle).slice(0, 50) +
        ' | ' +
        Math.abs(Number(b.montant)).toFixed(2),
    );
}

/**
 * La consigne donnée à l'IA.
 *
 * @param activite ce que fait la société (`ACTIVITE_PRINCIPALE` pour la société principale, rien pour les autres)
 */
export function consigneIa(
  soc: Pick<ConfigSociete, 'nom' | 'siret'>,
  pays: readonly string[],
  activite = '',
): string {
  return `Tu lis une facture, un ticket de caisse ou un reçu pour la comptabilité de la société française ${soc.nom || ''}${soc.siret ? ' (SIRET ' + soc.siret + ')' : ''}${activite}.
Voici ses paiements bancaires encore sans justificatif (id | date | libellé | montant en €) :
${pays.join('\n') || '(aucun)'}

Réponds UNIQUEMENT par un objet JSON, sans texte autour :
{"fournisseur":"nom commercial de l'émetteur","numero":"numéro de facture ou de ticket, sinon ''","date":"AAAA-MM-JJ ou ''","ht":nombre ou null,"tva":nombre ou null,"ttc":nombre ou null,"sens":"achat" si c'est une dépense de la société, "vente" si la facture est émise par la société, "avoir" si c'est un avoir (note de crédit) reçu d'un fournisseur,"categorie":"une clé parmi : ${CAT_KEYS}","paiement_id":"l'id du paiement ci-dessus qui correspond à ce document (même montant TTC, date proche, même commerçant même si le libellé bancaire est différent, par exemple ADEO*TECNOMAT pour Tecnomat), sinon null","confiance":"haute", "moyenne" ou "basse"}
Montants en euros avec un point décimal. Le TTC est le total réellement payé (ignore un « reste à payer 0,00 »).`;
}

const texteOuRien = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** L'objet JSON que contient la réponse de l'IA. */
export function objetIa(message: Anthropic.Message): Record<string, unknown> {
  if (message.stop_reason === 'refusal') throw new ErreurIa(MESSAGES_IA.refus);
  const t = message.content
    .filter((c): c is Anthropic.TextBlock => c.type === 'text')
    .map((c) => c.text)
    .join('');
  const m = t.match(/\{[\s\S]*\}/);
  let o: Record<string, unknown> | null;
  try {
    o = m ? (JSON.parse(m[0]) as Record<string, unknown>) : null;
  } catch {
    o = null;
  }
  if (!o)
    throw new ErreurIa(
      message.stop_reason === 'max_tokens' ? MESSAGES_IA.coupee : MESSAGES_IA.illisible,
    );
  return o;
}

/**
 * Lit la réponse de l'IA pour une facture. Un paiement qu'elle cite et qui
 * n'existe pas est écarté.
 */
export function reponseIa(message: Anthropic.Message, banque: readonly LigneBanque[]): LectureIa {
  const o = objetIa(message);
  const paiement = texteOuRien(o.paiement_id);
  return {
    fournisseur: texteOuRien(o.fournisseur),
    numero: texteOuRien(o.numero),
    date: texteOuRien(o.date),
    ht: o.ht,
    tva: o.tva,
    ttc: o.ttc,
    sens: texteOuRien(o.sens),
    categorie: texteOuRien(o.categorie),
    paiement_id: paiement && banque.some((b) => b.id === paiement) ? paiement : null,
    confiance: texteOuRien(o.confiance),
    usage: message.usage ?? null,
  };
}

/** Le message à afficher quand l'appel à l'IA échoue (ceux de la v1). */
export function erreurIa(e: unknown): ErreurIa {
  if (e instanceof ErreurIa) return e;
  if (e instanceof Anthropic.AuthenticationError) return new ErreurIa(MESSAGES_IA.cleRefusee);
  if (e instanceof Anthropic.APIConnectionError) return new ErreurIa(MESSAGES_IA.injoignable);
  if (e instanceof Anthropic.APIError) {
    // comme en v1 : une demande refusée (400) dont la réponse parle de crédit
    if (
      e.type === 'billing_error' ||
      (e.status === 400 && /credit/i.test(JSON.stringify(e.error ?? {})))
    ) {
      return new ErreurIa(MESSAGES_IA.credit);
    }
    const detail = (e.error as { error?: { message?: unknown } } | undefined)?.error?.message;
    const statut: unknown = e.status;
    return new ErreurIa(
      MESSAGES_IA.erreur(
        typeof detail === 'string' && detail
          ? detail
          : typeof statut === 'number'
            ? statut
            : 'erreur',
      ),
    );
  }
  return new ErreurIa(MESSAGES_IA.injoignable);
}

/** Ce qu'il faut pour appeler l'IA. */
export interface ReglageIa {
  cle: string;
  modele: string;
  /** Les appels passent par ici (remplacé par un faux réseau dans les tests). */
  recuperer: typeof fetch;
}

/**
 * Demande à l'IA de lire un document.
 *
 * @param bloc le document (`blocIa`)
 * @param consigne la consigne (`consigneIa`)
 * @param jetons place laissée à la réponse
 */
export async function demanderIa(
  reglage: ReglageIa,
  bloc: Anthropic.DocumentBlockParam | Anthropic.ImageBlockParam,
  consigne: string,
  jetons = JETONS_MAX,
): Promise<Anthropic.Message> {
  if (!reglage.cle) throw new ErreurIa(MESSAGES_IA.nonConfiguree, 'no_key');
  const client = new Anthropic({
    apiKey: reglage.cle,
    timeout: DELAI_IA_MS,
    // une seule nouvelle tentative si Anthropic est débordé ou injoignable
    maxRetries: 1,
    fetch: reglage.recuperer,
  });
  try {
    return await client.messages.create({
      model: reglage.modele,
      max_tokens: jetons,
      messages: [{ role: 'user', content: [bloc, { type: 'text', text: consigne }] }],
    });
  } catch (e) {
    throw erreurIa(e);
  }
}
