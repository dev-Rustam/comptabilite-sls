import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  type Dossier,
  type LigneBanque,
  type Modification,
  type Piece,
  dossierVide,
  enregistrerPiece,
  suiviPiece,
} from '@compta/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DossierService } from '../src/dossier/dossier.service';
import {
  type CompteQonto,
  type FactureQonto,
  MESSAGES_QONTO,
  type OperationQonto,
  extensionQonto,
} from '../src/qonto/qonto';
import { QontoClient, TAILLE_PIECE_JOINTE_MAX } from '../src/qonto/qonto.client';
import { QontoService, extensionVerifiee } from '../src/qonto/qonto.service';
import { RapprochementService } from '../src/rapprochement/rapprochement.service';
import { Appli, type Visiteur } from './appli';
import { copieJson, ecritureDe, enJson, hasard } from './jeux';
import { chargerV1 } from './v1-serveur';

// ───────────── tout est inventé : identifiants, comptes, IBAN, fournisseurs ─────────────

const IDENTIFIANTS = {
  QONTO_LOGIN: 'organisation-inventee',
  QONTO_SECRET_KEY: 'cle-inventee-0123456789',
};
const CLE = `${IDENTIFIANTS.QONTO_LOGIN}:${IDENTIFIANTS.QONTO_SECRET_KEY}`;
/** L'instant des essais : un dimanche matin de mars. */
const MAINTENANT = new Date('2026-03-15T10:30:00.000Z');
const ANCIENNE_SYNCHRO = '2026-03-10T08:00:00.000Z';
const HOTE_FICHIERS = 'fichiers.exemple.test';

/** L'horloge de la v1, arrêtée à l'instant des essais. */
class DateFixe extends Date {
  constructor(...a: unknown[]) {
    if (a.length === 0) super(MAINTENANT.getTime());
    else super(...(a as [number]));
  }
  static override now(): number {
    return MAINTENANT.getTime();
  }
}

const PDF = (marque: string): Buffer => Buffer.from(`%PDF-1.4\n% ${marque}\n%%EOF`);
const JPEG = (marque: string): Buffer =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(marque)]);
const PNG = (marque: string): Buffer =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(marque),
  ]);
const XML = (marque: string): Buffer =>
  Buffer.from(`<?xml version="1.0"?><Invoice>${marque}</Invoice>`);

// ───────────── un faux Qonto ─────────────

interface PieceJointeFausse {
  file_name?: string;
  file_content_type?: string;
  contenu: Buffer;
  /** La fiche manque, la fiche n'a pas de lien, le téléchargement échoue, le lien n'est pas en HTTPS, la taille annoncée est énorme. */
  panne?: 'fiche' | 'lien' | 'telechargement' | 'http' | 'enorme';
}

interface Scenario {
  comptes: CompteQonto[];
  /** Les opérations de chaque compte, par identifiant de compte. */
  operations: Record<string, OperationQonto[]>;
  factures: FactureQonto[];
  pieces: Record<string, PieceJointeFausse>;
  pannes?: { comptes?: number; operations?: Record<string, number>; factures?: number };
  /** Chemins qui répondent une fois « ralentis » (429) avant de répondre pour de bon. */
  ralentis?: string[];
}

interface Appel {
  url: string;
  autorisation: string | null;
}

function fauxQonto(
  s: Scenario,
  o: { taillePage?: number; avant?: (url: URL) => Promise<void> | void } = {},
): { recuperer: typeof fetch; appels: Appel[] } {
  const appels: Appel[] = [];
  const ralentis = new Set(s.ralentis ?? []);
  const taille = o.taillePage ?? 3;
  const json = (corps: unknown, status = 200): Response =>
    new Response(JSON.stringify(corps), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const pages = (liste: unknown[], cle: string, url: URL): Response => {
    if (url.searchParams.get('per_page') !== '100')
      return json({ errors: ['per_page attendu : 100'] }, 400);
    const page = Number(url.searchParams.get('page'));
    const debut = (page - 1) * taille;
    return json({
      [cle]: liste.slice(debut, debut + taille),
      meta: {
        current_page: page,
        next_page: debut + taille < liste.length ? page + 1 : null,
        total_count: liste.length,
      },
    });
  };
  const recuperer = async (
    adresse: string | URL | Request,
    options?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(adresse instanceof Request ? adresse.url : String(adresse));
    appels.push({
      url: url.toString(),
      autorisation: new Headers(options?.headers).get('authorization'),
    });
    await o.avant?.(url);
    if (url.host === HOTE_FICHIERS) {
      const p = s.pieces[decodeURIComponent(url.pathname.slice(1))];
      if (!p || p.panne === 'telechargement') return new Response('indisponible', { status: 500 });
      if (p.panne === 'enorme')
        return new Response(new Uint8Array(p.contenu), {
          status: 200,
          headers: { 'content-length': String(TAILLE_PIECE_JOINTE_MAX + 1) },
        });
      return new Response(new Uint8Array(p.contenu), { status: 200 });
    }
    if (url.host !== 'thirdparty.qonto.com') throw new Error(`hôte inattendu : ${url.host}`);
    const chemin = url.pathname;
    if (ralentis.delete(chemin))
      return new Response('', { status: 429, headers: { 'retry-after': '2' } });
    if (chemin === '/v2/bank_accounts') {
      return s.pannes?.comptes
        ? json({ errors: [{ code: 'refus' }] }, s.pannes.comptes)
        : json({ bank_accounts: s.comptes });
    }
    if (chemin === '/v2/transactions') {
      const compte = url.searchParams.get('bank_account_id') ?? '';
      const panne = s.pannes?.operations?.[compte];
      return panne
        ? json({ message: 'indisponible' }, panne)
        : pages(s.operations[compte] ?? [], 'transactions', url);
    }
    if (chemin === '/v2/supplier_invoices') {
      return s.pannes?.factures
        ? new Response('', { status: s.pannes.factures })
        : pages(s.factures, 'supplier_invoices', url);
    }
    const m = /^\/v2\/attachments\/(.+)$/.exec(chemin);
    if (m) {
      const id = decodeURIComponent(m[1] as string);
      const p = s.pieces[id];
      if (!p || p.panne === 'fiche') return json({ errors: [{ code: 'not_found' }] }, 404);
      const lien = `${p.panne === 'http' ? 'http' : 'https'}://${HOTE_FICHIERS}/${encodeURIComponent(id)}`;
      return json({
        attachment: {
          id,
          file_name: p.file_name,
          file_content_type: p.file_content_type,
          ...(p.panne === 'lien' ? {} : { url: lien }),
        },
      });
    }
    return new Response('inconnu', { status: 404 });
  };
  return { recuperer: recuperer, appels };
}

// ───────────── la v1 ─────────────

interface BaseV1 {
  config: { societe: Record<string, unknown>; qonto?: Record<string, unknown> };
  banque: Record<string, Record<string, unknown>>;
  pieces: Record<string, Record<string, unknown>>;
}

const baseV1 = (d: Dossier, qonto?: Record<string, unknown>): BaseV1 => {
  const sansId = (liste: { id: string }[]): Record<string, Record<string, unknown>> =>
    Object.fromEntries(liste.map(({ id, ...fiche }) => [id, copieJson(fiche)]));
  return {
    config: { societe: copieJson(d.cfg) as Record<string, unknown>, ...(qonto ? { qonto } : {}) },
    banque: sansId(d.banque),
    pieces: sansId(d.pieces),
  };
};

/** Lance le vrai `qontoSync` de la v1 sur une base en mémoire, face au faux Qonto. */
async function synchroV1(db: BaseV1, s: Scenario, full: boolean) {
  const faux = fauxQonto(s);
  const ecrits = new Map<string, Buffer>();
  let tirages = 0;
  let rapprochements = 0;
  const { qontoSync } = chargerV1<{
    qontoSync: (full: boolean) => Promise<Record<string, unknown>>;
  }>(
    [
      'QONTO_BASE',
      'QONTO_AUTH',
      'parisDate',
      'r2',
      'amt',
      'qget',
      'qpages',
      'EXT',
      'qdownload',
      'qState',
      'qontoSync',
    ],
    {
      process: { env: { ...IDENTIFIANTS } },
      fetch: faux.recuperer,
      AbortSignal,
      // l'attente demandée par Qonto n'est pas attendue pour de bon
      setTimeout: (f: () => void) => setTimeout(f, 0),
      Date: DateFixe,
      path,
      crypto: {
        randomBytes: (taille: number) =>
          createHash('sha256').update(`v1-${tirages++}`).digest().subarray(0, taille),
      },
      fs: {
        writeFileSync: (chemin: string, contenu: Buffer) =>
          ecrits.set(path.basename(chemin), Buffer.from(contenu)),
      },
      UPLOADS: '/donnees/justificatifs',
      db,
      persist: () => undefined,
      reconcile: () => rapprochements++,
      console: { log: () => undefined, error: () => undefined },
    },
  );
  const reponse = enJson(await qontoSync(full));
  return { reponse, ecrits, appels: faux.appels, rapprochements };
}

/** La base de la v1, sous la forme d'un dossier. */
function dossierV1(db: BaseV1, modele: Dossier): Dossier {
  const propre = enJson(db);
  const avecId = <T>(fiches: Record<string, Record<string, unknown>>): T[] =>
    Object.entries(fiches).map(([id, f]) => ({ id, ...f }) as T);
  return {
    ...copieJson(modele),
    cfg: propre.config.societe,
    banque: avecId<LigneBanque>(propre.banque),
    pieces: avecId<Piece>(propre.pieces),
  };
}

/**
 * Les justificatifs créés pendant une synchronisation ont des identifiants
 * tirés au hasard, et leurs fichiers aussi : pour comparer la v1 et la v2, on
 * les renomme d'après la pièce jointe et la facture Qonto dont ils viennent.
 */
function renomme(
  d: Dossier,
  connus: ReadonlySet<string>,
): { dossier: Dossier; fichiers: Map<string, string> } {
  const c = copieJson(d);
  const pieces = new Map<string, string>();
  const fichiers = new Map<string, string>();
  for (const p of c.pieces) {
    if (connus.has(p.id)) continue;
    const nom = `f~${p.qontoAttachmentId}${path.extname(p.fileId ?? '')}`;
    fichiers.set(p.fileId as string, nom);
    pieces.set(p.id, `pq~${p.qontoAttachmentId}~${p.qontoInvoiceId ?? ''}`);
  }
  expect(new Set(pieces.values()).size, 'deux justificatifs créés pour la même pièce jointe').toBe(
    pieces.size,
  );
  for (const p of c.pieces) {
    const id = pieces.get(p.id);
    if (!id) continue;
    p.fileId = fichiers.get(p.fileId as string);
    p.id = id;
  }
  for (const b of c.banque) {
    if (!b.justif) continue;
    b.justif = {
      ...b.justif,
      id: fichiers.get(b.justif.id) ?? b.justif.id,
      ...(b.justif.pieceId ? { pieceId: pieces.get(b.justif.pieceId) ?? b.justif.pieceId } : {}),
    };
  }
  const parId = (a: { id: string }, b: { id: string }): number =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  c.banque.sort(parId);
  c.pieces.sort(parId);
  return { dossier: c, fichiers };
}

// ───────────── un jeu d'essai ─────────────

const NOMS = [
  'Bricomat',
  'Telecom Azur',
  'Energie Plus',
  'Garage du Centre',
  'Assurances Exemple',
  'Client Dupont',
  '',
  null,
];
const INSTANTS = [
  '2026-03-02T10:00:00.000Z',
  '2026-03-02T23:30:00.000Z',
  '2026-03-05T22:59:59.000Z',
  '2026-02-27T08:15:00.000Z',
  '2026-03-12T00:10:00+01:00',
];
const MONTANTS = [12.5, 48, 99.9, 120, 240, 359.88, 1200, 17.345, 64.2];

interface Jeu {
  d: Dossier;
  s: Scenario;
  full: boolean;
  /** L'état laissé par une synchronisation précédente, ou rien. */
  avant?: Record<string, unknown>;
}

/** @param monnaie celle des factures fournisseurs */
function jeuQonto(graine: number, monnaie = 'EUR'): Jeu {
  const h = hasard(graine);
  const d = dossierVide();
  d.cfg = {
    nom: 'Société Exemple',
    ...(h.chance(0.5) ? { soldeBanque: 10, soldeDate: '2026-01-01' } : {}),
  };
  const s: Scenario = { comptes: [], operations: {}, factures: [], pieces: {} };
  let rang = 0;
  const jointe = (panneProbable = 0.15): string => {
    const id = `att-${graine}-${rang++}`;
    const forme = h.choix([
      'pdf',
      'pdf',
      'jpeg',
      'png',
      'xml',
      'nom-pdf',
      'nom-jpeg',
      'rien',
      'sans-extension',
    ]);
    const p: PieceJointeFausse =
      forme === 'pdf'
        ? {
            file_name: `facture ${rang}.pdf`,
            file_content_type: 'application/pdf',
            contenu: PDF(id),
          }
        : forme === 'jpeg'
          ? {
              file_name: `photo ${rang}.jpg`,
              file_content_type: h.choix(['image/jpeg', 'IMAGE/JPG']),
              contenu: JPEG(id),
            }
          : forme === 'png'
            ? { file_content_type: 'image/png', contenu: PNG(id) }
            : forme === 'xml'
              ? {
                  file_name: `facture ${rang}.xml`,
                  file_content_type: h.choix(['text/xml', 'application/xml']),
                  contenu: XML(id),
                }
              : forme === 'nom-pdf'
                ? {
                    file_name: `Scan ${rang}.PDF`,
                    file_content_type: 'application/octet-stream',
                    contenu: PDF(id),
                  }
                : forme === 'nom-jpeg'
                  ? { file_name: `photo.${rang}.jpeg`, contenu: JPEG(id) }
                  : forme === 'rien'
                    ? { contenu: PDF(id) }
                    : {
                        file_name: 'sans extension',
                        file_content_type: 'application/x-inconnu',
                        contenu: PDF(id),
                      };
    if (h.chance(panneProbable)) p.panne = h.choix(['fiche', 'lien', 'telechargement']);
    s.pieces[id] = p;
    return id;
  };

  // comptes
  const nbComptes = h.entier(1, 3);
  for (let i = 0; i < nbComptes; i++) {
    s.comptes.push({
      id: `compte-${i}`,
      status: h.chance(0.15) ? 'closed' : 'active',
      is_external_account: h.chance(0.1),
      balance: h.choix([1234.56, '987.65', null, 0, 15000.129]),
      ...(h.chance(0.9) ? { name: `Compte ${i}` } : {}),
      ...(h.chance(0.85) ? { iban: `FR76000000000000000000${1000 + i}` } : {}),
    });
  }

  // opérations
  const toutes: OperationQonto[] = [];
  for (const compte of s.comptes) {
    const liste: OperationQonto[] = [];
    for (let k = 0; k < h.entier(0, 9); k++) {
      const brut = h.choix(MONTANTS);
      const t: OperationQonto = {
        id: h.chance(0.08) ? `tx_${graine}/${compte.id}é${k}` : `tx-${graine}-${compte.id}-${k}`,
        side: h.choix(['debit', 'debit', 'credit']),
        amount: h.chance(0.3) ? String(brut) : brut,
        settled_at: h.chance(0.85) ? h.choix(INSTANTS) : null,
        emitted_at: h.choix(INSTANTS),
        clean_counterparty_name: h.choix(NOMS),
        label: h.choix(['CB MAGASIN', 'VIR SEPA', null, 'x'.repeat(200)]),
        reference: h.choix(['REF 12', null]),
        vat_rate: h.choix([-1, 20, 5.5, null]),
        vat_amount: h.choix([0, 4.2, '8.33', null, -3.5]),
        operation_type: h.choix(['card', 'transfer', 'direct_debit', null]),
        note: h.choix(['', 'à vérifier', null]),
      };
      if (h.chance(0.45)) {
        t.attachment_ids = Array.from({ length: h.entier(1, 2) }, () =>
          // parfois la même pièce jointe sur deux opérations
          h.chance(0.12) && toutes.some((x) => x.attachment_ids?.length)
            ? ((
                h.choix(toutes.filter((x) => x.attachment_ids?.length)).attachment_ids as string[]
              )[0] as string)
            : jointe(),
        );
      } else if (h.chance(0.3)) t.attachment_ids = h.choix([[], null]);
      liste.push(t);
      toutes.push(t);
    }
    s.operations[compte.id as string] = liste;
  }
  const actives = s.comptes
    .filter((c) => c.status !== 'closed' && !c.is_external_account)
    .flatMap((c) => s.operations[c.id as string] ?? []);

  // ce que le dossier contient déjà
  const idBanque = (t: OperationQonto): string =>
    'q' + t.id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 60);
  const jour = (t: OperationQonto): string =>
    new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(
      new Date((t.settled_at || t.emitted_at) as string),
    );
  const signe = (t: OperationQonto): number =>
    Math.round((t.side === 'debit' ? -1 : 1) * Math.abs(Number(t.amount)) * 100) / 100;
  for (const t of toutes) {
    if (h.chance(0.25)) {
      // déjà venue de Qonto : classée, parfois avec son justificatif
      const b: LigneBanque = {
        id: idBanque(t),
        qontoId: t.id,
        date: jour(t),
        montant: signe(t),
        libelle: 'ancien libellé',
        tva: 1,
      };
      if (h.chance(0.5)) b.lien = { type: 'buy', id: 'a' + h.hex(8) };
      if (h.chance(0.3)) b.justif = { id: h.hex(32) + '.pdf', name: 'déjà là.pdf' };
      if (!d.banque.some((x) => x.id === b.id)) d.banque.push(b);
    } else if (h.chance(0.3)) {
      // importée du relevé CSV : même jour, même montant, pas d'identifiant Qonto
      for (let i = 0; i < (h.chance(0.25) ? 2 : 1); i++) {
        d.banque.push({
          id: 'b' + h.hex(12),
          date: jour(t),
          montant: h.chance(0.2) ? String(signe(t)) : signe(t),
          libelle: 'LIGNE DU RELEVE',
          ...(h.chance(0.3) ? { lien: { type: 'buy', id: 'a' + h.hex(8) } } : {}),
        });
      }
    }
  }
  for (let i = 0; i < h.entier(0, 3); i++)
    d.banque.push({
      id: 'b' + h.hex(12),
      date: '2026-01-15',
      montant: -h.choix(MONTANTS),
      libelle: 'SANS RAPPORT',
    });
  // justificatifs déjà connus
  for (const t of toutes) {
    for (const att of t.attachment_ids ?? []) {
      if (h.chance(0.15) && !d.pieces.some((p) => p.qontoAttachmentId === att)) {
        d.pieces.push({
          id: 'pq' + h.hex(16),
          fileId: h.hex(32) + '.pdf',
          name: 'déjà téléchargé.pdf',
          qontoAttachmentId: att,
          status: 'lue',
          ttc: 1,
          bankId: h.chance(0.5) ? idBanque(t) : null,
        });
      }
    }
  }
  for (let i = 0; i < h.entier(0, 2); i++)
    d.pieces.push({
      id: 'p' + h.hex(12),
      fileId: h.hex(32) + '.pdf',
      name: 'déposé à la main.pdf',
      status: 'lue',
      ttc: h.choix(MONTANTS),
      sens: 'achat',
    });

  // factures fournisseurs
  const montant = (): FactureQonto['total_amount'] =>
    h.choix([
      { value: '120.00', currency: monnaie },
      { value: 59.9, currency: monnaie },
      240,
      '36.6',
      null,
      undefined,
    ]);
  for (let k = 0; k < h.entier(0, 6); k++) {
    const f: FactureQonto = {
      id: `inv-${graine}-${k}`,
      status: h.choix(['to_review', 'paid', 'pending', 'to_pay', 'discarded', 'rejected']),
      is_attachment_non_financial: h.chance(0.08),
      total_amount: montant(),
      total_tax_amount: montant(),
      total_amount_excluding_taxes: montant(),
      supplier_name: h.choix(['Bricomat SAS', null, 'Un fournisseur au nom très long '.repeat(5)]),
      issuer_name: h.choix(['Émetteur Exemple', null]),
      invoice_number: h.choix(['FA-2026-0042', null, 'N'.repeat(60)]),
      issue_date: h.choix(['2026-03-01', null]),
      due_date: h.choix(['2026-03-31', null]),
      is_credit_note: h.chance(0.15),
      is_einvoice: h.chance(0.3),
    };
    const partagee = toutes.find((x) => x.attachment_ids?.length);
    const choix = h.choix(['nouvelle', 'nouvelle', 'partagee', 'affichage', 'aucune']);
    if (choix === 'nouvelle') f.attachment_id = jointe();
    else if (choix === 'partagee' && partagee)
      f.attachment_id = (partagee.attachment_ids as string[])[0];
    else if (choix === 'affichage') f.display_attachment_id = jointe();
    if (h.chance(0.5) && toutes.length) {
      f.matched_transactions = Array.from({ length: h.entier(1, 2) }, () =>
        h.chance(0.15) ? { transaction_id: 'inconnue' } : { transaction_id: h.choix(toutes).id },
      );
    }
    // déjà connue d'une synchronisation précédente
    if (h.chance(0.2)) {
      d.pieces.push({
        id: 'pq' + h.hex(16),
        fileId: h.hex(32) + '.pdf',
        name: 'facture connue.pdf',
        qontoInvoiceId: f.id,
        qontoAttachmentId: `ancienne-${k}`,
        status: 'lue',
        ttc: 5,
        fournisseur: 'corrigé à la main',
        bankId: h.chance(0.3) && d.banque.length ? h.choix(d.banque).id : null,
      });
    }
    s.factures.push(f);
  }

  // pannes
  if (h.chance(0.06)) s.pannes = { comptes: h.choix([401, 500]) };
  else {
    const pannes: NonNullable<Scenario['pannes']> = {};
    const vus = s.comptes.filter((c) => c.status !== 'closed' && !c.is_external_account);
    if (h.chance(0.12) && vus.length)
      pannes.operations = { [h.choix(vus).id as string]: h.choix([500, 401, 422]) };
    if (h.chance(0.15)) pannes.factures = h.choix([403, 500]);
    s.pannes = pannes;
  }
  if (h.chance(0.3))
    s.ralentis = [h.choix(['/v2/bank_accounts', '/v2/transactions', '/v2/supplier_invoices'])];

  const parId = (a: { id: string }, b: { id: string }): number =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  d.banque.sort(parId);
  d.pieces.sort(parId);
  void actives;
  const avant = h.chance(0.6)
    ? {
        lastSync: ANCIENNE_SYNCHRO,
        comptes: [{ nom: 'Ancien compte', iban: 'FR76…0001', solde: 10 }],
        dernier: { nouvelles: 1, misesAJour: 0, justificatifs: 0, factures: 0, erreurs: [] },
        error: '',
      }
    : undefined;
  return { d, s, full: h.chance(0.3), ...(avant ? { avant } : {}) };
}

// ───────────── les essais ─────────────

describe('petites fonctions de Qonto', () => {
  it('choisit l’extension d’une pièce jointe comme la v1', () => {
    const v1 = chargerV1<{ EXT: Record<string, string> }>(['EXT'], {});
    const ancienne = (a: { file_content_type?: string; file_name?: string }): string =>
      v1.EXT[(a.file_content_type || '').toLowerCase()] ||
      (path
        .extname(a.file_name || '')
        .toLowerCase()
        .match(/^\.[a-z0-9]{1,5}$/) || ['.pdf'])[0];
    const types = [
      undefined,
      '',
      'application/pdf',
      'IMAGE/JPEG',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/heic',
      'text/xml',
      'application/xml',
      'application/zip',
      'text/plain',
    ];
    const noms = [
      undefined,
      '',
      'a.pdf',
      'A.PDF',
      'photo.jpeg',
      'archive.tar.gz',
      '.cache',
      'sans',
      'trop.longue-extension',
      'a.b c',
      'x.',
      '..b',
      'dossier/fichier.png',
      'é.tiff',
    ];
    for (const file_content_type of types) {
      for (const file_name of noms) {
        const a = {
          ...(file_content_type === undefined ? {} : { file_content_type }),
          ...(file_name === undefined ? {} : { file_name }),
        };
        expect(extensionQonto(a), JSON.stringify(a)).toBe(ancienne(a));
      }
    }
  });

  it('un fichier venu de Qonto doit être ce qu’il dit être, ou au moins un type reconnu', () => {
    expect(extensionVerifiee('.pdf', PDF('a'))).toBe('.pdf');
    expect(extensionVerifiee('.jpeg', JPEG('a'))).toBe('.jpeg');
    // mal étiqueté : c'est le contenu qui décide
    expect(extensionVerifiee('.png', PDF('a'))).toBe('.pdf');
    expect(extensionVerifiee('.pdf', JPEG('a'))).toBe('.jpg');
    expect(extensionVerifiee('.zip', XML('a'))).toBe('.xml');
    // ni annoncé, ni reconnu : refusé
    expect(() => extensionVerifiee('.pdf', Buffer.from('MZ\x90\x00 programme'))).toThrow(
      MESSAGES_QONTO.typeRefuse,
    );
    expect(() => extensionVerifiee('.exe', Buffer.from('MZ\x90\x00 programme'))).toThrow(
      MESSAGES_QONTO.typeRefuse,
    );
    expect(() => extensionVerifiee('.pdf', Buffer.alloc(0))).toThrow(MESSAGES_QONTO.typeRefuse);
  });
});

describe('synchronisation Qonto', () => {
  let appli: Appli;
  let admin: Visiteur;
  let service: QontoService;
  let client: QontoClient;
  let dossiers: DossierService;
  let rapprochement: RapprochementService;
  let temoin = '';
  let pauses: number[] = [];

  const ecrire = async (societeId: string, modifications: Modification[]): Promise<void> => {
    for (let i = 0; i < modifications.length; i += 200)
      await dossiers.appliquer(societeId, modifications.slice(i, i + 200));
  };
  /** Remet une société à un dossier donné. */
  const poser = async (societeId: string, d: Dossier): Promise<void> => {
    const { dossier } = await dossiers.lire(societeId);
    await ecrire(societeId, [
      ...dossier.banque.map((b): Modification => ({
        op: 'supprimer',
        collection: 'banque',
        id: b.id,
      })),
      ...dossier.pieces.map((p): Modification => ({
        op: 'supprimer',
        collection: 'pieces',
        id: p.id,
      })),
      ...ecritureDe(d),
    ]);
  };
  const etatAvant = async (avant?: Record<string, unknown>): Promise<void> => {
    await appli.prisma.qontoCompte.deleteMany({});
    await appli.prisma.qontoEtat.deleteMany({});
    if (!avant) return;
    await appli.prisma.qontoEtat.create({
      data: {
        societeId: 'main',
        lastSync: avant.lastSync as string,
        error: '',
        dernier: avant.dernier as object,
      },
    });
    await appli.prisma.qontoCompte.create({
      data: { societeId: 'main', rang: 0, nom: 'Ancien compte', iban: 'FR76…0001', solde: 10 },
    });
  };
  const etat = async (): Promise<Record<string, unknown>> => {
    const { configure, enCours, source, ...reste } = await service.etat('main');
    expect({ configure, enCours, source }).toEqual({
      configure: true,
      enCours: false,
      source: 'serveur',
    });
    return enJson(reste);
  };
  const lire = async (societeId: string): Promise<Dossier> =>
    (await dossiers.lire(societeId)).dossier;
  const contenu = (fileId: string): Buffer =>
    fs.readFileSync(path.join(appli.dossier, 'justificatifs', fileId));

  beforeAll(async () => {
    appli = await Appli.demarrer(IDENTIFIANTS);
    admin = await appli.admin();
    service = appli.app.get(QontoService);
    client = appli.app.get(QontoClient);
    dossiers = appli.app.get(DossierService);
    rapprochement = appli.app.get(RapprochementService);
    temoin = ((await admin.post('/societes', { nom: 'Témoin' }).expect(200)).body as { id: string })
      .id;
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(async () => {
    appli.horloge.fixe = MAINTENANT;
    pauses = [];
    client.pause = (ms) => {
      pauses.push(ms);
      return Promise.resolve();
    };
    // le vrai rapprochement revient (un test a pu le remplacer)
    Reflect.deleteProperty(rapprochement, 'rapprocher');
    Reflect.deleteProperty(rapprochement, 'relierSignales');
    await etatAvant();
    await poser('main', dossierVide());
  });

  /** Lance la v1, puis la v2, sur la même base et face au même Qonto (le rapprochement est comparé à part). */
  const deuxVersions = async (jeu: Jeu) => {
    const db = baseV1(jeu.d, jeu.avant && copieJson(jeu.avant));
    const ancienne = await synchroV1(db, jeu.s, jeu.full);

    await poser('main', jeu.d);
    await etatAvant(jeu.avant);
    const faux = fauxQonto(jeu.s);
    appli.reseau.recuperer = faux.recuperer;
    let rapprochements = 0;
    rapprochement.rapprocher = () => Promise.resolve(rapprochements++);
    // la v1 ne gardait que le premier paiement d'une facture : la suite est vérifiée plus bas
    rapprochement.relierSignales = () => Promise.resolve();
    const reponse = enJson(await service.synchroniser('main', jeu.full));
    return { db, ancienne, faux, reponse, rapprochements };
  };

  it('donne le même résultat que la v1 sur des jeux d’essai variés', async () => {
    const vus = {
      nouvelles: 0,
      misesAJour: 0,
      justificatifs: 0,
      factures: 0,
      erreurs: 0,
      echecs: 0,
      reussites: 0,
    };
    for (let graine = 1; graine <= 60; graine++) {
      const jeu = jeuQonto(graine);
      const connus = new Set(jeu.d.pieces.map((p) => p.id));
      const fichiersAvant = await appli.prisma.fichier.count();
      const { db, ancienne, faux, reponse, rapprochements } = await deuxVersions(jeu);

      const nom = `graine ${graine}`;
      expect(reponse, nom).toEqual(ancienne.reponse);
      expect(rapprochements, nom).toBe(ancienne.rapprochements);
      expect(await etat(), nom).toEqual(enJson(db.config.qonto));

      // même dossier : la base de la v1 passe par le même rangement que celle de la v2, dans une société témoin
      const v1 = renomme(dossierV1(db, jeu.d), connus);
      await poser(temoin, v1.dossier);
      const v2 = renomme(await lire('main'), connus);
      expect(v2.dossier, nom).toEqual(await lire(temoin));

      // mêmes fichiers gardés, et rien de plus
      const gardes = new Map([...v2.fichiers].map(([id, n]) => [n, contenu(id)]));
      expect(gardes, nom).toEqual(
        new Map([...v1.fichiers].map(([id, n]) => [n, ancienne.ecrits.get(id) as Buffer])),
      );
      expect((await appli.prisma.fichier.count()) - fichiersAvant, nom).toBe(v2.fichiers.size);
      expect(await appli.prisma.fichier.count({ where: { societeId: { not: 'main' } } })).toBe(0);

      // mêmes demandes à Qonto ; la clé ne part que chez Qonto
      expect(new Set(faux.appels.map((a) => a.url)), nom).toEqual(
        new Set(ancienne.appels.map((a) => a.url)),
      );
      for (const a of [...faux.appels, ...ancienne.appels]) {
        expect(a.autorisation, a.url).toBe(
          new URL(a.url).host === 'thirdparty.qonto.com' ? CLE : null,
        );
      }

      if (reponse.ok) {
        const r = reponse as {
          nouvelles: number;
          misesAJour: number;
          justificatifs: number;
          factures: number;
          erreurs: string[];
        };
        vus.reussites++;
        vus.nouvelles += r.nouvelles;
        vus.misesAJour += r.misesAJour;
        vus.justificatifs += r.justificatifs;
        vus.factures += r.factures;
        vus.erreurs += r.erreurs.length;
      } else vus.echecs++;
    }
    // le jeu d'essai exerce vraiment chaque partie
    expect(vus.reussites).toBeGreaterThan(40);
    expect(vus.echecs).toBeGreaterThan(2);
    expect(vus.nouvelles).toBeGreaterThan(60);
    expect(vus.misesAJour).toBeGreaterThan(60);
    expect(vus.justificatifs).toBeGreaterThan(50);
    expect(vus.factures).toBeGreaterThan(20);
    expect(vus.erreurs).toBeGreaterThan(15);
  }, 180_000);

  // l'écart voulu avec la v1, à part des essais d'égalité
  it('des factures en dollars : seuls leurs montants, et ce qui en dépend, changent par rapport à la v1', async () => {
    const CHANGENT = ['ht', 'tva', 'ttc', 'status', 'err', 'fiable', 'devise', 'montants'];
    const sansMontants = (d: Dossier, factures: ReadonlySet<string>): Dossier => ({
      ...d,
      pieces: d.pieces.map((p) =>
        factures.has(p.qontoInvoiceId ?? '')
          ? (Object.fromEntries(
              Object.entries(p).filter(([k]) => !CHANGENT.includes(k)),
            ) as unknown as Piece)
          : p,
      ),
    });
    const vus = { vides: 0, enEuros: 0 };
    for (let graine = 1; graine <= 35; graine++) {
      const nom = `graine ${graine}`;
      const jeu = jeuQonto(graine, 'USD');
      const connus = new Set(jeu.d.pieces.map((p) => p.id));
      const { db, ancienne, reponse } = await deuxVersions(jeu);
      expect(reponse, nom).toEqual(ancienne.reponse);
      const dollars = new Set(
        jeu.s.factures
          .filter((f) => JSON.stringify(f).includes('"currency":"USD"'))
          .map((f) => f.id),
      );
      await poser(temoin, renomme(dossierV1(db, jeu.d), connus).dossier);
      const v2 = renomme(await lire('main'), connus).dossier;
      expect(sansMontants(v2, dollars), nom).toEqual(sansMontants(await lire(temoin), dollars));

      if (!reponse.ok || jeu.s.pannes?.factures) continue;
      for (const p of v2.pieces) {
        // (une facture écartée n'est pas relue)
        const f = jeu.s.factures.find((x) => x.id === p.qontoInvoiceId);
        if (!f || !dollars.has(f.id) || !p.devise) continue;
        expect(p, nom).toMatchObject({ devise: 'USD', montants: [], fiable: false });
        if (p.status === 'a_saisir') {
          vus.vides++;
          expect(p, nom).toMatchObject({ ht: null, tva: null, ttc: null });
          expect(p.err, nom).toMatch(/^Facture en USD.* : tape HT, TVA et TTC en euros$/);
        } else {
          vus.enEuros++;
          expect(p, nom).toMatchObject({ status: 'lue', err: '' });
        }
      }
    }
    expect(vus.vides).toBeGreaterThan(5);
    expect(vus.enEuros).toBeGreaterThan(5);
  }, 60_000);

  // ───────────── un cas simple, de bout en bout ─────────────

  const COMPTE: CompteQonto = {
    id: 'compte-1',
    status: 'active',
    balance: 1500.5,
    name: 'Compte principal',
    iban: 'FR7600000000000000000001234',
  };
  const simple = (): Scenario => ({
    comptes: [
      COMPTE,
      {
        id: 'compte-ferme',
        status: 'closed',
        balance: 99,
        name: 'Ancien compte',
        iban: 'FR7600000000000000000009999',
      },
    ],
    operations: {
      'compte-1': [
        {
          id: 'tx-1',
          side: 'debit',
          amount: 359.88,
          settled_at: '2026-03-02T10:00:00.000Z',
          clean_counterparty_name: 'Bricomat',
          vat_rate: 20,
          vat_amount: 59.98,
          operation_type: 'card',
          note: '',
          attachment_ids: ['att-1'],
        },
        {
          id: 'tx-2',
          side: 'credit',
          amount: '1200.00',
          settled_at: '2026-03-05T23:30:00.000Z',
          label: 'VIR CLIENT EXEMPLE',
          vat_rate: -1,
          vat_amount: 200,
          operation_type: 'income',
        },
        {
          id: 'tx-3',
          side: 'debit',
          amount: 48,
          settled_at: '2026-03-03T08:00:00.000Z',
          clean_counterparty_name: 'Telecom Azur',
          vat_rate: 20,
          vat_amount: 8,
          operation_type: 'direct_debit',
          note: 'abonnement',
        },
        {
          id: 'tx-4',
          side: 'debit',
          amount: 12.5,
          emitted_at: '2026-03-04T08:00:00.000Z',
          operation_type: 'qonto_fee',
        },
      ],
      'compte-ferme': [
        { id: 'tx-fermee', side: 'debit', amount: 1, settled_at: '2026-03-02T10:00:00.000Z' },
      ],
    },
    factures: [
      {
        id: 'inv-1',
        status: 'to_pay',
        attachment_id: 'att-2',
        total_amount: { value: '48.00' },
        total_tax_amount: { value: '8.00' },
        total_amount_excluding_taxes: { value: '40.00' },
        supplier_name: 'Telecom Azur',
        invoice_number: 'FA-77',
        issue_date: '2026-03-01',
        due_date: '2026-03-31',
        is_einvoice: true,
      },
    ],
    pieces: {
      'att-1': {
        file_name: 'facture bricomat.pdf',
        file_content_type: 'application/pdf',
        contenu: PDF('bricomat'),
      },
      'att-2': { file_name: 'telecom.xml', file_content_type: 'text/xml', contenu: XML('telecom') },
    },
  });

  it('« Synchroniser maintenant » : opérations, TVA, justificatifs et factures arrivent, puis le rapprochement tourne', async () => {
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: true,
      enCours: false,
      source: 'serveur',
    });
    const faux = fauxQonto(simple());
    appli.reseau.recuperer = faux.recuperer;
    const r = await admin.post('/societes/main/qonto/synchroniser').expect(200);
    expect(r.body).toEqual({
      ok: true,
      nouvelles: 4,
      misesAJour: 0,
      justificatifs: 1,
      factures: 1,
      erreurs: [],
    });

    const d = await lire('main');
    const brico = d.pieces.find((p) => p.qontoAttachmentId === 'att-1') as Piece;
    const telecom = d.pieces.find((p) => p.qontoAttachmentId === 'att-2') as Piece;
    expect(brico.id).toMatch(/^pq[0-9a-f]{16}$/);
    expect(brico.fileId).toMatch(/^[0-9a-f]{32}\.pdf$/);
    expect(telecom.fileId).toMatch(/^[0-9a-f]{32}\.xml$/);
    expect(d.banque).toEqual([
      {
        id: 'qtx-1',
        date: '2026-03-02',
        libelle: 'Bricomat',
        montant: -359.88,
        lien: null,
        justif: { id: brico.fileId, name: 'facture bricomat.pdf', pieceId: brico.id },
        qontoId: 'tx-1',
        tva: 59.98,
        operation: 'card',
        note: '',
      },
      // réglée le 5 mars à 23 h 30 en temps universel : c'est déjà le 6 à Paris ; « -1 » veut dire « TVA non renseignée »
      {
        id: 'qtx-2',
        date: '2026-03-06',
        libelle: 'VIR CLIENT EXEMPLE',
        montant: 1200,
        lien: null,
        qontoId: 'tx-2',
        tva: 0,
        operation: 'income',
        note: '',
      },
      // la facture de Telecom Azur n'avait pas de paiement désigné : le rapprochement l'a trouvé
      {
        id: 'qtx-3',
        date: '2026-03-03',
        libelle: 'Telecom Azur',
        montant: -48,
        lien: null,
        justif: { id: telecom.fileId, name: 'telecom.xml', pieceId: telecom.id },
        qontoId: 'tx-3',
        tva: 8,
        operation: 'direct_debit',
        note: 'abonnement',
      },
      {
        id: 'qtx-4',
        date: '2026-03-04',
        libelle: 'Opération Qonto',
        montant: -12.5,
        lien: null,
        qontoId: 'tx-4',
        tva: 0,
        operation: 'qonto_fee',
        note: '',
      },
    ]);
    expect(brico).toEqual({
      id: brico.id,
      fileId: brico.fileId,
      name: 'facture bricomat.pdf',
      mime: 'application/pdf',
      ajoute: '2026-03-15',
      status: 'lue',
      err: '',
      sens: 'achat',
      fournisseur: 'Bricomat',
      numero: '',
      date: '2026-03-02',
      ht: 299.9,
      tva: 59.98,
      ttc: 359.88,
      fiable: true,
      par: 'Qonto',
      texte: '',
      montants: [359.88],
      bankId: 'qtx-1',
      qontoAttachmentId: 'att-1',
    });
    expect(telecom).toEqual({
      id: telecom.id,
      fileId: telecom.fileId,
      name: 'telecom.xml',
      mime: 'text/xml',
      ajoute: '2026-03-15',
      status: 'lue',
      err: '',
      sens: 'achat',
      fournisseur: 'Telecom Azur',
      numero: 'FA-77',
      date: '2026-03-01',
      echeance: '2026-03-31',
      ht: 40,
      tva: 8,
      ttc: 48,
      fiable: true,
      par: 'facture électronique (Qonto)',
      texte: 'telecom azur fa-77',
      montants: [48],
      bankId: 'qtx-3',
      qontoAttachmentId: 'att-2',
      qontoInvoiceId: 'inv-1',
    });
    // le solde du compte suivi (pas celui du compte fermé), pour la trésorerie
    expect(d.cfg).toMatchObject({ soldeBanque: 1500.5, soldeDate: '2026-03-15' });
    expect(contenu(brico.fileId as string)).toEqual(PDF('bricomat'));

    expect((await admin.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: true,
      enCours: false,
      source: 'serveur',
      lastSync: '2026-03-15T10:30:00.000Z',
      comptes: [{ nom: 'Compte principal', iban: 'FR76…1234', solde: 1500.5 }],
      dernier: { nouvelles: 4, misesAJour: 0, justificatifs: 1, factures: 1, erreurs: [] },
      error: '',
    });
    // première fois : depuis le 1er janvier de l'année précédente, et le compte fermé n'est pas lu
    const debut = encodeURIComponent(new Date(2025, 0, 1).toISOString());
    expect(faux.appels.map((a) => a.url.replace('https://thirdparty.qonto.com', ''))).toEqual([
      '/v2/bank_accounts',
      `/v2/transactions?bank_account_id=compte-1&status[]=completed&includes[]=vat_details&settled_at_from=${debut}&sort_by=settled_at:asc&per_page=100&page=1`,
      `/v2/transactions?bank_account_id=compte-1&status[]=completed&includes[]=vat_details&settled_at_from=${debut}&sort_by=settled_at:asc&per_page=100&page=2`,
      '/v2/supplier_invoices?per_page=100&page=1',
      '/v2/attachments/att-1',
      `https://${HOTE_FICHIERS}/att-1`,
      '/v2/attachments/att-2',
      `https://${HOTE_FICHIERS}/att-2`,
    ]);
  });

  it('la fois suivante : seulement ce qui a bougé depuis trois jours avant la dernière synchronisation, sans doublon', async () => {
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    await service.synchroniser('main', false);
    const avant = await lire('main');
    // l'utilisateur classe une opération ; Qonto, lui, corrige une note
    await ecrire('main', [
      {
        op: 'modifier',
        collection: 'banque',
        id: 'qtx-4',
        donnees: { lien: { type: 'other', id: 'frais' } },
      },
    ]);
    const s = simple();
    (s.operations['compte-1'] as OperationQonto[])[3] = {
      ...((s.operations['compte-1'] as OperationQonto[])[3] as OperationQonto),
      note: 'frais de tenue de compte',
    };
    appli.horloge.fixe = new Date('2026-03-15T11:00:00.000Z');
    const faux = fauxQonto(s);
    appli.reseau.recuperer = faux.recuperer;
    expect(await service.synchroniser('main', false)).toEqual({
      ok: true,
      nouvelles: 0,
      misesAJour: 4,
      justificatifs: 0,
      factures: 0,
      erreurs: [],
    });

    const apres = await lire('main');
    expect(apres.pieces).toEqual(avant.pieces);
    expect(apres.banque).toEqual(
      avant.banque.map((b) =>
        b.id === 'qtx-4'
          ? { ...b, note: 'frais de tenue de compte', lien: { type: 'other', id: 'frais' } }
          : b,
      ),
    );
    const depuis = encodeURIComponent('2026-03-12T10:30:00.000Z');
    const urls = faux.appels.map((a) => a.url.replace('https://thirdparty.qonto.com', ''));
    expect(urls).toContain(
      `/v2/transactions?bank_account_id=compte-1&status[]=completed&includes[]=vat_details&updated_at_from=${depuis}&sort_by=settled_at:asc&per_page=100&page=1`,
    );
    expect(urls).toContain(
      `/v2/supplier_invoices?filter[updated_at_from]=${depuis}&per_page=100&page=1`,
    );
    // les justificatifs déjà téléchargés ne le sont pas une seconde fois
    expect(urls.filter((u) => u.includes('attachments') || u.includes(HOTE_FICHIERS))).toEqual([]);
    expect((await etat()).lastSync).toBe('2026-03-15T11:00:00.000Z');

    // « tout relire » repart du 1er janvier de l'année précédente
    const complet = fauxQonto(s);
    appli.reseau.recuperer = complet.recuperer;
    await admin.post('/societes/main/qonto/synchroniser?full=1').expect(200);
    expect(
      complet.appels.some((a) =>
        a.url.includes(`settled_at_from=${encodeURIComponent(new Date(2025, 0, 1).toISOString())}`),
      ),
    ).toBe(true);
    expect(complet.appels.some((a) => a.url.includes('updated_at_from'))).toBe(false);
  });

  it('une facture payée par deux opérations dans Qonto est reliée aux deux, même à quelques centimes près', async () => {
    const s = simple();
    const [compte] = s.comptes;
    const operation = (id: string, amount: number, jour: string): OperationQonto => ({
      id,
      side: 'debit',
      amount,
      settled_at: `2026-03-${jour}T09:00:00.000Z`,
      clean_counterparty_name: 'Bois Inventés',
      operation_type: 'direct_debit',
    });
    s.operations[compte?.id as string] = [
      operation('tx-a', 60, '02'),
      operation('tx-b', 40, '09'),
      operation('tx-c', 40, '10'),
    ];
    s.factures = [
      {
        id: 'inv-bois',
        status: 'paid',
        total_amount: { value: '100.03' },
        total_tax_amount: { value: '16.67' },
        total_amount_excluding_taxes: { value: '83.36' },
        supplier_name: 'Bois Inventés',
        invoice_number: 'B-12',
        issue_date: '2026-03-01',
        attachment_id: 'att-2',
        matched_transactions: [{ transaction_id: 'tx-a' }, { transaction_id: 'tx-b' }],
      },
    ];
    appli.reseau.recuperer = fauxQonto(s).recuperer;
    expect(await service.synchroniser('main', false)).toMatchObject({ ok: true, factures: 1 });
    const d = await lire('main');
    const [piece] = d.pieces;
    const [achat] = d.achats;
    expect(d.achats).toHaveLength(1);
    expect(achat).toMatchObject({ fournisseur: 'Bois Inventés', ht: 83.36, tva: 16.67 });
    expect(piece).toMatchObject({ bankId: 'qtx-a', achatId: achat?.id, ttc: 100.03 });
    const lien = { type: 'buy', id: achat?.id };
    expect(d.banque.map((b) => [b.id, b.lien, b.justif?.pieceId])).toEqual([
      ['qtx-a', lien, piece?.id],
      ['qtx-b', lien, piece?.id],
      ['qtx-c', null, undefined],
    ]);
    // la fois suivante : rien ne change
    await service.synchroniser('main', true);
    expect((await lire('main')).achats).toEqual(d.achats);
    expect((await lire('main')).banque).toEqual(d.banque);
  });

  // ───────────── une facture qui n'est pas en euros ─────────────

  const usd = (value: string): FactureQonto['total_amount'] => ({ value, currency: 'USD' });
  const EN_DOLLARS: FactureQonto = {
    id: 'inv-usd',
    status: 'to_pay',
    attachment_id: 'att-2',
    total_amount: usd('1200.00'),
    total_tax_amount: usd('200.00'),
    total_amount_excluding_taxes: usd('1000.00'),
    supplier_name: 'Outillage Inventé Inc.',
    invoice_number: 'USD-7',
    issue_date: '2026-03-01',
    due_date: '2026-03-31',
  };
  /** Un paiement de 1 200 € au même nom, qui n'est pas le bon, et le vrai, de 1 104 €. */
  const enDollars = (
    factures: FactureQonto[] = [EN_DOLLARS],
    operations: Partial<OperationQonto>[] = [
      { id: 'tx-faux', amount: 1200 },
      { id: 'tx-vrai', amount: 1104 },
    ],
  ): Scenario => ({
    ...simple(),
    comptes: [COMPTE],
    operations: {
      'compte-1': operations.map((t, i) => ({
        id: `tx-${i}`,
        side: 'debit',
        settled_at: `2026-03-0${i + 2}T09:00:00.000Z`,
        clean_counterparty_name: 'Outillage Invente',
        operation_type: 'card',
        ...t,
      })),
    },
    factures,
  });
  const payee = (...ids: string[]): FactureQonto => ({
    ...EN_DOLLARS,
    status: 'paid',
    matched_transactions: ids.map((transaction_id) => ({ transaction_id })),
  });
  /** Synchronise, et rend le justificatif de la facture en dollars. */
  const synchro = async (s: Scenario, id = EN_DOLLARS.id): Promise<Piece> => {
    appli.reseau.recuperer = fauxQonto(s).recuperer;
    expect(await service.synchroniser('main', true)).toMatchObject({ ok: true, erreurs: [] });
    return (await lire('main')).pieces.find((p) => p.qontoInvoiceId === id) as Piece;
  };
  const VIDE = {
    status: 'a_saisir',
    ht: null,
    tva: null,
    ttc: null,
    devise: 'USD',
    fiable: false,
    montants: [],
  };
  const A_TAPER = /^Facture en USD \(1.200,00.USD TTC\) : tape HT, TVA et TTC en euros$/;
  const A_VERIFIER = ['Facture en USD : vérifie les montants en euros'];
  /** L'utilisateur corrige le justificatif, comme à l'écran. */
  const taper = async (p: Piece, m: { ht: string; tva: string; ttc: string }): Promise<void> => {
    const r = enregistrerPiece(await lire('main'), p, {
      fournisseur: String(p.fournisseur),
      numero: String(p.numero),
      date: String(p.date),
      categorie: '',
      sens: 'achat',
      ...m,
    });
    if (!r.ok) throw new Error(r.message);
    await ecrire('main', r.modifications);
  };

  it('une facture en dollars demande ses montants en euros, et la synchronisation suivante ne les efface pas', async () => {
    const p = await synchro(enDollars());
    expect(p).toMatchObject({ ...VIDE, fournisseur: 'Outillage Inventé Inc.', numero: 'USD-7' });
    expect(p.err).toMatch(A_TAPER);
    expect(suiviPiece(p).etat).toBe('a_reviser');
    // le rapprochement ne la relie pas au paiement de 1 200 €
    expect(p.bankId).toBeNull();
    // rien n'a bougé : rien n'est réécrit
    const { version } = await dossiers.lire('main');
    expect(await synchro(enDollars())).toEqual(p);
    expect((await dossiers.lire('main')).version).toBe(version);

    // tapés en euros, ils la relient au bon paiement
    await taper(p, { ht: '920', tva: '184', ttc: '1104' });
    const SAISIE = {
      status: 'lue',
      err: '',
      ht: 920,
      tva: 184,
      ttc: 1104,
      fiable: true,
      bankId: 'qtx-vrai',
      devise: 'USD',
    };
    expect(await synchro(enDollars())).toMatchObject(SAISIE);
    // même si la facture change dans Qonto : le reste est repris, pas les montants
    const changee = { ...payee('tx-vrai'), due_date: '2026-04-30', total_amount: usd('1250.00') };
    const apres = await synchro(enDollars([changee]));
    expect(apres).toMatchObject({ ...SAISIE, echeance: '2026-04-30' });
    expect(suiviPiece(apres).alertes).toEqual([]);
  });

  it('des montants tapés sont gardés aussi sans paiement, sans total, ou égaux à ceux en dollars', async () => {
    for (const [saisie, garde] of [
      [
        { ht: '900', tva: '180', ttc: '1080' },
        { ht: 900, tva: 180, ttc: 1080 },
      ],
      [
        { ht: '900', tva: '180', ttc: '' },
        { ht: 900, tva: 180, ttc: null },
      ],
      [
        { ht: '1000', tva: '200', ttc: '1200' },
        { ht: 1000, tva: 200, ttc: 1200 },
      ],
    ] as const) {
      await poser('main', dossierVide());
      const sansPaiement = enDollars([EN_DOLLARS], []);
      await taper(await synchro(sansPaiement), saisie);
      expect(await synchro(sansPaiement)).toMatchObject({ ...garde, status: 'lue', fiable: true });
      // payée ensuite pour un autre montant : elle est rattachée, ses montants restent
      expect(
        await synchro(enDollars([payee('tx-p')], [{ id: 'tx-p', amount: 1104 }])),
      ).toMatchObject({ ...garde, bankId: 'qtx-p' });
    }
  });

  it('payée dans Qonto : le montant payé, en euros, est repris et reste à vérifier', async () => {
    const p = await synchro(enDollars([payee('tx-vrai')]));
    expect(p).toMatchObject({
      status: 'lue',
      err: '',
      ht: 1104,
      tva: null,
      ttc: 1104,
      devise: 'USD',
      fiable: false,
      montants: [],
      bankId: 'qtx-vrai',
    });
    expect(suiviPiece(p)).toEqual({ etat: 'a_reviser', alertes: A_VERIFIER });
    expect(await synchro(enDollars([payee('tx-vrai')]))).toEqual(p);

    // enregistrée d'abord sans paiement, puis payée : pareil
    await poser('main', dossierVide());
    expect(await synchro(enDollars())).toMatchObject({ ...VIDE, bankId: null });
    expect(await synchro(enDollars([payee('tx-vrai')]))).toMatchObject({
      status: 'lue',
      err: '',
      ttc: 1104,
      fiable: false,
      bankId: 'qtx-vrai',
    });
  });

  it('payée en deux fois : le total des paiements est repris, et les deux sont reliés', async () => {
    const operations = [
      { id: 'tx-a', amount: 600 },
      { id: 'tx-b', amount: 504.1 },
    ];
    const p = await synchro(enDollars([payee('tx-a', 'tx-b')], operations));
    expect(p).toMatchObject({ status: 'lue', ttc: 1104.1, fiable: false, bankId: 'qtx-a' });
    const d = await lire('main');
    expect(d.achats.find((a) => a.id === p.achatId)).toMatchObject({ ht: 1104.1, tva: 0 });
    expect(d.banque.map((b) => b.lien?.id)).toEqual([p.achatId, p.achatId]);
  });

  it('un avoir en dollars remboursé : le montant reçu est repris', async () => {
    const avoir = { ...payee('tx-r'), is_credit_note: true };
    expect(
      await synchro(enDollars([avoir], [{ id: 'tx-r', amount: 92, side: 'credit' }])),
    ).toMatchObject({ sens: 'avoir', status: 'lue', ht: 92, ttc: 92, fiable: false });
  });

  it('au moindre doute sur ce qui a été payé, les montants restent à taper', async () => {
    const autre = { ...payee('tx-vrai'), id: 'inv-autre', attachment_id: 'att-1' };
    const sensInverse = [{ id: 'tx-r', amount: 1104, side: 'credit' }];
    const essais: [string, Scenario][] = [
      // le reste du paiement n'est pas encore passé sur le compte
      ['un paiement inconnu', enDollars([payee('tx-vrai', 'tx-attendue')])],
      ['un paiement pour deux factures', enDollars([payee('tx-vrai'), autre])],
      ['un achat rapproché d’un encaissement', enDollars([payee('tx-r')], sensInverse)],
    ];
    for (const [cas, s] of essais) {
      await poser('main', dossierVide());
      const p = await synchro(s);
      expect(p, cas).toMatchObject(VIDE);
      expect(p.err, cas).toMatch(A_TAPER);
      expect(p.bankId, cas).toBe(cas.includes('encaissement') ? 'qtx-r' : 'qtx-vrai');
    }
  });

  it('jointe à son opération dans Qonto : le montant de l’opération est gardé, à vérifier une fois', async () => {
    const s = enDollars(
      [payee('tx-vrai')],
      [{ id: 'tx-vrai', amount: 1104, vat_rate: 20, vat_amount: 184, attachment_ids: ['att-2'] }],
    );
    const p = await synchro(s);
    const EN_EUROS = { status: 'lue', ht: 920, tva: 184, ttc: 1104, devise: 'USD' };
    expect(p).toMatchObject({ ...EN_EUROS, fiable: false, bankId: 'qtx-vrai' });
    expect((await lire('main')).pieces).toHaveLength(1);
    expect(suiviPiece(p).alertes).toEqual(A_VERIFIER);
    // vérifiée : elle ne redevient pas « à vérifier »
    await taper(p, { ht: '920', tva: '184', ttc: '1104' });
    expect(await synchro(s)).toMatchObject({ ...EN_EUROS, fiable: true });
  });

  it('une facture enregistrée avant cette correction : ses dollars sont retirés, des euros tapés sont gardés', async () => {
    const ancienne = async (m: Partial<Piece>): Promise<Piece> => {
      const d = dossierVide();
      d.pieces = [
        {
          id: 'pqancienne',
          fileId: '0'.repeat(32) + '.pdf',
          name: 'facture.pdf',
          qontoInvoiceId: EN_DOLLARS.id,
          qontoAttachmentId: 'att-2',
          status: 'lue',
          sens: 'achat',
          fiable: true,
          par: 'Qonto',
          montants: [1200],
          bankId: null,
          ...m,
        },
      ];
      await poser('main', d);
      return synchro(enDollars());
    };
    const vide = await ancienne({ ht: 1000, tva: 200, ttc: 1200 });
    expect(vide).toMatchObject({ ...VIDE, bankId: null });
    expect(vide.err).toMatch(A_TAPER);
    // corrigée à la main depuis : gardée, et sa monnaie enfin connue est signalée une fois
    const tapee = await ancienne({ ht: 900, tva: 180, ttc: 1080 });
    expect(tapee).toMatchObject({ status: 'lue', ht: 900, tva: 180, ttc: 1080, bankId: null });
    expect(suiviPiece(tapee).alertes).toEqual(A_VERIFIER);
  });

  it('sans total, ou si la monnaie est corrigée dans Qonto', async () => {
    for (const total_amount of [null, { currency: 'USD' }]) {
      await poser('main', dossierVide());
      const p = await synchro(enDollars([{ ...EN_DOLLARS, total_amount }]));
      expect(p).toMatchObject(VIDE);
      expect(p.err).toBe('Facture en USD : tape HT, TVA et TTC en euros');
    }
    // elle était en euros : ses montants sont ceux de Qonto, comme en v1
    const eur = (value: string): FactureQonto['total_amount'] => ({ value, currency: 'EUR' });
    const corrigee = await synchro(
      enDollars([
        {
          ...EN_DOLLARS,
          total_amount: eur('1300.00'),
          total_tax_amount: eur('216.67'),
          total_amount_excluding_taxes: eur('1083.33'),
        },
      ]),
    );
    expect(corrigee).toMatchObject({ status: 'lue', err: '', ht: 1083.33, tva: 216.67, ttc: 1300 });
    expect(corrigee).toMatchObject({ fiable: true });
    expect(corrigee.devise || '').toBe('');
  });

  it('une ligne déjà importée du relevé CSV est complétée, pas doublée', async () => {
    await ecrire('main', [
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b-csv',
        donnees: {
          date: '2026-03-02',
          libelle: 'CB BRICOMAT BEAUVAIS',
          montant: -359.88,
          lien: { type: 'buy', id: 'a1' },
        },
      },
    ]);
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    expect(await service.synchroniser('main', false)).toMatchObject({
      ok: true,
      nouvelles: 3,
      misesAJour: 1,
    });
    const d = await lire('main');
    expect(d.banque.map((b) => b.id)).toEqual(['b-csv', 'qtx-2', 'qtx-3', 'qtx-4']);
    // son classement est gardé ; libellé, TVA et justificatif viennent de Qonto
    expect(d.banque[0]).toMatchObject({
      id: 'b-csv',
      qontoId: 'tx-1',
      libelle: 'Bricomat',
      tva: 59.98,
      lien: { type: 'buy', id: 'a1' },
      justif: { name: 'facture bricomat.pdf' },
    });
  });

  // ───────────── une seule synchronisation à la fois ─────────────

  it('une seconde demande pendant une synchronisation : « déjà en cours »', async () => {
    let liberer = (): void => undefined;
    const barriere = new Promise<void>((ok) => (liberer = ok));
    const faux = fauxQonto(simple(), {
      avant: (url) => (url.pathname === '/v2/bank_accounts' ? barriere : undefined),
    });
    appli.reseau.recuperer = faux.recuperer;
    const premiere = admin.post('/societes/main/qonto/synchroniser').then((r) => r.body as object);
    for (let i = 0; i < 200 && !faux.appels.length; i++)
      await new Promise((ok) => setTimeout(ok, 20));
    expect(faux.appels).toHaveLength(1);

    expect((await admin.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: true,
      enCours: true,
      source: 'serveur',
    });
    expect((await admin.post('/societes/main/qonto/synchroniser').expect(200)).body).toEqual({
      ok: false,
      error: 'Synchronisation déjà en cours',
    });
    // la demande refusée n'a rien demandé à Qonto
    expect(faux.appels).toHaveLength(1);

    liberer();
    expect(await premiere).toMatchObject({ ok: true, nouvelles: 4 });
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toMatchObject({
      enCours: false,
      error: '',
    });
  });

  // ───────────── pannes ─────────────

  it('clé refusée : le message de la v1, et l’état d’avant est gardé', async () => {
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    await service.synchroniser('main', false);
    const avant = await lire('main');
    appli.horloge.fixe = new Date('2026-03-15T11:00:00.000Z');
    const faux = fauxQonto({ ...simple(), pannes: { comptes: 401 } });
    appli.reseau.recuperer = faux.recuperer;
    const r = await admin.post('/societes/main/qonto/synchroniser').expect(200);
    expect(r.body).toEqual({
      ok: false,
      error: 'Clé Qonto refusée : vérifie QONTO_LOGIN et QONTO_SECRET_KEY',
    });
    expect(await lire('main')).toEqual(avant);
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: true,
      enCours: false,
      source: 'serveur',
      lastSync: '2026-03-15T10:30:00.000Z',
      comptes: [{ nom: 'Compte principal', iban: 'FR76…1234', solde: 1500.5 }],
      dernier: { nouvelles: 4, misesAJour: 0, justificatifs: 1, factures: 1, erreurs: [] },
      error: 'Clé Qonto refusée : vérifie QONTO_LOGIN et QONTO_SECRET_KEY',
      lastTry: '2026-03-15T11:00:00.000Z',
    });
    // la synchronisation suivante efface l'erreur
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    await service.synchroniser('main', false);
    expect(await etat()).toMatchObject({ error: '' });
    expect(await etat()).not.toHaveProperty('lastTry');
  });

  it('un compte ne répond pas : ce qui a été lu avant est gardé, le reste attend la fois suivante', async () => {
    const s = simple();
    s.comptes = [COMPTE, { id: 'compte-2', status: 'active', balance: 10, name: 'Second compte' }];
    s.operations['compte-2'] = [
      { id: 'tx-9', side: 'debit', amount: 5, settled_at: '2026-03-02T10:00:00.000Z' },
    ];
    s.pannes = { operations: { 'compte-2': 500 } };
    const faux = fauxQonto(s);
    appli.reseau.recuperer = faux.recuperer;
    expect(await service.synchroniser('main', false)).toEqual({
      ok: false,
      error: 'Qonto 500 sur /v2/transactions : {"message":"indisponible"}',
    });
    const d = await lire('main');
    expect(d.banque.map((b) => b.id)).toEqual(['qtx-1', 'qtx-2', 'qtx-3', 'qtx-4']);
    expect(d.pieces.map((p) => p.qontoAttachmentId)).toEqual(['att-1']);
    // ni factures, ni solde, ni « dernière synchronisation » : tout sera repris
    expect(faux.appels.some((a) => a.url.includes('supplier_invoices'))).toBe(false);
    expect(d.cfg.soldeBanque).toBeUndefined();
    expect(await etat()).toEqual({
      error: 'Qonto 500 sur /v2/transactions : {"message":"indisponible"}',
      lastTry: '2026-03-15T10:30:00.000Z',
    });

    // la fois suivante, tout rentre sans doublon
    delete s.pannes;
    appli.reseau.recuperer = fauxQonto(s).recuperer;
    expect(await service.synchroniser('main', false)).toEqual({
      ok: true,
      nouvelles: 1,
      misesAJour: 4,
      justificatifs: 0,
      factures: 1,
      erreurs: [],
    });
    expect((await lire('main')).banque).toHaveLength(5);
  });

  it('les factures fournisseurs ne sont pas accessibles : le reste est synchronisé, et c’est dit', async () => {
    for (const [statut, message] of [
      [403, "Factures fournisseurs : la clé API n'y a pas accès"],
      [500, 'Factures fournisseurs : Qonto 500 sur /v2/supplier_invoices'],
    ] as const) {
      await poser('main', dossierVide());
      appli.reseau.recuperer = fauxQonto({ ...simple(), pannes: { factures: statut } }).recuperer;
      expect(await service.synchroniser('main', false)).toEqual({
        ok: true,
        nouvelles: 4,
        misesAJour: 0,
        justificatifs: 1,
        factures: 0,
        erreurs: [message],
      });
    }
  });

  it('Qonto injoignable : un message en français, et rien n’est perdu', async () => {
    appli.reseau.recuperer = () => Promise.reject(new TypeError('fetch failed'));
    expect(await service.synchroniser('main', false)).toEqual({
      ok: false,
      error: 'Qonto ne répond pas, réessaie plus tard',
    });
    expect(await etat()).toEqual({
      error: 'Qonto ne répond pas, réessaie plus tard',
      lastTry: '2026-03-15T10:30:00.000Z',
    });
    expect((await lire('main')).banque).toEqual([]);
  });

  it('quand Qonto demande de ralentir : trois essais, en attendant ce qu’il dit (deux minutes au plus)', async () => {
    const lent =
      (entetes: Record<string, string>): typeof fetch =>
      () =>
        Promise.resolve(new Response('trop de demandes', { status: 429, headers: entetes }));
    appli.reseau.recuperer = lent({ 'retry-after': '7' });
    expect(await service.synchroniser('main', false)).toEqual({
      ok: false,
      error: 'Qonto 429 sur /v2/bank_accounts : trop de demandes',
    });
    expect(pauses).toEqual([7000, 7000]);
    pauses = [];
    appli.reseau.recuperer = lent({});
    await service.synchroniser('main', false);
    expect(pauses).toEqual([5000, 5000]);
    pauses = [];
    appli.reseau.recuperer = lent({ 'retry-after': '86400' });
    await service.synchroniser('main', false);
    expect(pauses).toEqual([120_000, 120_000]);
    // un seul ralentissement : la synchronisation aboutit
    pauses = [];
    appli.reseau.recuperer = fauxQonto({ ...simple(), ralentis: ['/v2/transactions'] }).recuperer;
    expect(await service.synchroniser('main', false)).toMatchObject({ ok: true, nouvelles: 4 });
    expect(pauses).toEqual([2000]);
  });

  // ───────────── fichiers venus de Qonto ─────────────

  it('une pièce jointe douteuse n’est pas gardée, et la synchronisation continue', async () => {
    const s = simple();
    s.operations['compte-1'] = [
      {
        id: 'tx-a',
        side: 'debit',
        amount: 10,
        settled_at: '2026-03-02T10:00:00.000Z',
        attachment_ids: ['programme', 'mal-etiquetee', 'enorme', 'en-clair', 'sans-lien', 'bonne'],
      },
    ];
    s.factures = [];
    s.pieces = {
      programme: {
        file_name: 'facture.pdf',
        file_content_type: 'application/pdf',
        contenu: Buffer.from('MZ\x90\x00 ceci est un programme'),
      },
      'mal-etiquetee': {
        file_name: 'photo.png',
        file_content_type: 'image/png',
        contenu: PDF('en fait un PDF'),
      },
      enorme: {
        file_name: 'gros.pdf',
        file_content_type: 'application/pdf',
        contenu: PDF('petit, mais annoncé énorme'),
        panne: 'enorme',
      },
      'en-clair': {
        file_name: 'clair.pdf',
        file_content_type: 'application/pdf',
        contenu: PDF('lien http'),
        panne: 'http',
      },
      'sans-lien': {
        file_name: 'x.pdf',
        file_content_type: 'application/pdf',
        contenu: PDF('x'),
        panne: 'lien',
      },
      bonne: {
        file_name: 'bonne.pdf',
        file_content_type: 'application/pdf',
        contenu: PDF('bonne'),
      },
    };
    const faux = fauxQonto(s);
    appli.reseau.recuperer = faux.recuperer;
    const avant = await appli.prisma.fichier.count();
    expect(await service.synchroniser('main', false)).toEqual({
      ok: true,
      nouvelles: 1,
      misesAJour: 0,
      justificatifs: 2,
      factures: 0,
      erreurs: [
        'Justificatif programme : type de fichier non accepté',
        'Justificatif enorme : pièce jointe trop lourde',
        'Justificatif en-clair : pièce jointe sans lien',
        'Justificatif sans-lien : pièce jointe sans lien',
      ],
    });
    const d = await lire('main');
    // le PDF étiqueté « image » est rangé comme un PDF : c'est le contenu qui fait foi
    expect(
      d.pieces.map((p) => [p.qontoAttachmentId, path.extname(p.fileId as string), p.name, p.mime]),
    ).toEqual(
      expect.arrayContaining([
        ['mal-etiquetee', '.pdf', 'photo.png', 'image/png'],
        ['bonne', '.pdf', 'bonne.pdf', 'application/pdf'],
      ]),
    );
    expect(d.pieces).toHaveLength(2);
    expect((await appli.prisma.fichier.count()) - avant).toBe(2);
    // le lien en clair n'a pas été suivi
    expect(faux.appels.some((a) => a.url.startsWith('http://'))).toBe(false);
    // un fichier venu de Qonto appartient à la société principale : il est servi comme les autres, à qui y a droit
    const fichier = d.pieces.find((p) => p.qontoAttachmentId === 'bonne') as Piece;
    const servi = await admin.telecharger(fichier.fileId as string).expect(200);
    expect(servi.body).toEqual(PDF('bonne'));
    const etranger = await appli.compte({
      identifiant: 'client-temoin@exemple.test',
      role: 'client',
      societes: [temoin],
    });
    expect((await etranger.telecharger(fichier.fileId as string)).status).toBe(404);
  });

  it('si le dossier change pendant les téléchargements, rien n’est écrasé : le calcul est refait', async () => {
    const s = simple();
    let ecrit = false;
    const faux = fauxQonto(s, {
      avant: async (url) => {
        if (url.host !== HOTE_FICHIERS || ecrit) return;
        ecrit = true;
        // pendant ce temps, l'utilisateur importe son relevé CSV : la même opération que tx-1
        await ecrire('main', [
          {
            op: 'remplacer',
            collection: 'banque',
            id: 'b-pendant',
            donnees: {
              date: '2026-03-02',
              libelle: 'CB BRICOMAT',
              montant: -359.88,
              lien: { type: 'buy', id: 'a9' },
            },
          },
        ]);
      },
    });
    appli.reseau.recuperer = faux.recuperer;
    const fichiersAvant = await appli.prisma.fichier.count();
    expect(await service.synchroniser('main', false)).toMatchObject({
      ok: true,
      nouvelles: 3,
      misesAJour: 1,
      justificatifs: 1,
      factures: 1,
      erreurs: [],
    });
    const d = await lire('main');
    expect(d.banque.map((b) => b.id)).toEqual(['b-pendant', 'qtx-2', 'qtx-3', 'qtx-4']);
    expect(d.banque[0]).toMatchObject({
      qontoId: 'tx-1',
      lien: { type: 'buy', id: 'a9' },
      justif: { name: 'facture bricomat.pdf' },
    });
    // chaque pièce jointe n'a été téléchargée qu'une fois, et aucun fichier ne traîne
    expect(faux.appels.filter((a) => a.url.includes(HOTE_FICHIERS))).toHaveLength(2);
    expect((await appli.prisma.fichier.count()) - fichiersAvant).toBe(d.pieces.length);
  });

  // ───────────── accès ─────────────

  it('Qonto est réglé pour la société principale ; chacun ne voit que ce à quoi il a droit', async () => {
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    await service.synchroniser('main', false);
    const faux = fauxQonto(simple());
    appli.reseau.recuperer = faux.recuperer;

    // un client d'une autre société : rien sur la société principale
    const client = await appli.compte({
      identifiant: 'client-autre@exemple.test',
      role: 'client',
      societes: [temoin],
    });
    const refus = { error: 'forbidden', message: "Tu n'as pas accès à cette société" };
    for (const r of [
      await client.get('/societes/main/qonto'),
      await client.post('/societes/main/qonto/synchroniser'),
    ]) {
      expect({ statut: r.status, corps: r.body }).toEqual({ statut: 403, corps: refus });
    }
    // dans sa société : pas de Qonto, et ni comptes ni soldes de la société principale
    expect((await client.get(`/societes/${temoin}/qonto`).expect(200)).body).toEqual({
      configure: false,
      enCours: false,
    });
    expect((await client.post(`/societes/${temoin}/qonto/synchroniser`).expect(200)).body).toEqual({
      ok: false,
      error: "Qonto n'est pas connecté : ajoute sa clé dans Société › Connexions.",
    });

    // lecture seule sur la société principale : il voit l'état, il ne lance rien
    const lecteur = await appli.compte({
      identifiant: 'comptable-lecteur@exemple.test',
      role: 'comptable',
      societes: ['main'],
      lecture: true,
    });
    expect((await lecteur.get('/societes/main/qonto').expect(200)).body).toMatchObject({
      configure: true,
      lastSync: '2026-03-15T10:30:00.000Z',
    });
    const ecriture = await lecteur.post('/societes/main/qonto/synchroniser');
    expect({ statut: ecriture.status, corps: ecriture.body }).toEqual({
      statut: 403,
      corps: { error: 'read_only', message: 'Accès en lecture seule' },
    });

    // sans connexion, ou sans l'en-tête anti-CSRF : rien
    const anonyme = appli.visiteur();
    for (const r of [
      await anonyme.get('/societes/main/qonto'),
      await anonyme.post('/societes/main/qonto/synchroniser'),
    ]) {
      expect({ statut: r.status, corps: r.body }).toEqual({
        statut: 401,
        corps: { error: 'login' },
      });
    }
    expect(
      (await admin.requete('post', '/societes/main/qonto/synchroniser').unset('X-Compta').send({}))
        .status,
    ).toBe(403);
    expect(faux.appels).toEqual([]);

    // la clé de Qonto ne sort jamais par l'API
    const reponses = JSON.stringify([
      (await admin.get('/societes/main/qonto')).body,
      (await admin.get('/societes/main/dossier')).body,
    ]);
    expect(reponses).not.toContain(IDENTIFIANTS.QONTO_SECRET_KEY);
    expect(reponses).not.toContain('FR7600000000000000000001234');
  });

  // ───────────── rendez-vous ─────────────

  it('toutes les 30 minutes : le rendez-vous est pris quand Qonto est connecté', async () => {
    const file = appli.taches.file('qonto');
    expect(await file.getJobSchedulers()).toEqual([]);
    appli.reseau.recuperer = fauxQonto(simple()).recuperer;
    appli.taches.automatique = true;
    try {
      service.onApplicationBootstrap();
      for (let i = 0; i < 200; i++) {
        const e = await service.etat('main');
        if (e.lastSync && !e.enCours) break;
        await new Promise((ok) => setTimeout(ok, 25));
      }
      expect(
        (await file.getJobSchedulers()).map((r) => ({ nom: r.key, toutesLes: Number(r.every) })),
      ).toEqual([{ nom: 'synchro', toutesLes: 30 * 60 * 1000 }]);
      // le premier passage part tout de suite (la v1 attendait 15 secondes après son démarrage)
      expect(await etat()).toMatchObject({
        lastSync: '2026-03-15T10:30:00.000Z',
        dernier: { nouvelles: 4 },
      });
    } finally {
      appli.taches.automatique = false;
      await file.removeJobScheduler('synchro');
    }
  });
});

describe('sans identifiants Qonto', () => {
  let appli: Appli;
  let admin: Visiteur;

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
  });
  afterAll(async () => {
    await appli.fermer();
  });

  it('dit que Qonto n’est pas connecté, sans rien demander à personne', async () => {
    const appels: string[] = [];
    appli.reseau.recuperer = ((adresse: string) => {
      appels.push(String(adresse));
      return Promise.reject(new Error('aucun appel attendu'));
    }) as unknown as typeof fetch;
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toEqual({
      configure: false,
      enCours: false,
    });
    expect((await admin.post('/societes/main/qonto/synchroniser').expect(200)).body).toEqual({
      ok: false,
      error: "Qonto n'est pas connecté : ajoute sa clé dans Société › Connexions.",
    });
    expect(await appli.app.get(QontoService).synchroniser('main', true)).toEqual({
      ok: false,
      error: "Qonto n'est pas connecté : ajoute sa clé dans Société › Connexions.",
    });
    expect(appels).toEqual([]);

    // un rendez-vous laissé par un ancien réglage est retiré au démarrage
    const file = appli.taches.file('qonto');
    await appli.taches.programmer('qonto', 'synchro', 30 * 60e3, { full: false });
    expect(await file.getJobSchedulers()).toHaveLength(1);
    appli.taches.automatique = true;
    try {
      appli.app.get(QontoService).onApplicationBootstrap();
      for (let i = 0; i < 100 && (await file.getJobSchedulers()).length; i++)
        await new Promise((ok) => setTimeout(ok, 20));
      expect(await file.getJobSchedulers()).toEqual([]);
    } finally {
      appli.taches.automatique = false;
    }
  });
});
