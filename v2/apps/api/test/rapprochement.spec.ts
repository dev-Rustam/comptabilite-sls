import {
  type Dossier,
  type LigneBanque,
  type Modification,
  type Piece,
  dossierVide,
} from '@compta/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rapprocher, scoreBank } from '../src/rapprochement/rapprochement';
import { Appli, type Visiteur } from './appli';
import { copieJson, enJson, envoyer, hasard } from './jeux';
import { chargerV1 } from './v1-serveur';

// noms inventés
const FOURNISSEURS = [
  'Bricomat',
  'Maison Dubois',
  'Energie Plus',
  'Telecom Azur',
  'Elec France',
  'Courrier Express',
  'Librairie du Web',
  'Autoroute Nord',
];
const LIBELLES = [
  'ADEO*BRICOMAT BEAUVAIS',
  'CB MAISON DUBOIS 0412',
  'PRLV SEPA TELECOM AZUR SA',
  'ENERGIE PLUS 60',
  'ELEC FRANCE SAS',
  'VIR SEPA COURRIER EXPRESS',
  'LIBRAIRIE DU WEB SARL',
  'AUTOROUTE NORD PEAGE 77',
  'CARTE 1234 PAIEMENT',
  'Opération diverse',
  '',
];
const MONTANTS = [12.5, 48, 99.9, 120, 240, 359.88, 1200, 17.34, 64.2];

/** Un dossier inventé où factures et paiements se ressemblent souvent : montants égaux, dates voisines. */
function jeuRapprochement(graine: number): Dossier {
  const h = hasard(graine);
  const d = dossierVide();
  const jour = (): string =>
    `2026-${String(h.entier(1, 4)).padStart(2, '0')}-${String(h.entier(1, 28)).padStart(2, '0')}`;
  for (let i = 0; i < h.entier(4, 26); i++) {
    const b: LigneBanque = {
      id: (h.chance(0.3) ? 'q' : 'b') + h.hex(10),
      date: jour(),
      libelle: h.choix(LIBELLES),
      montant: h.chance(0.85) ? -h.choix(MONTANTS) : h.choix(MONTANTS),
    };
    // quelques montants écrits en texte, comme après un import ancien
    if (h.chance(0.1)) b.montant = String(b.montant);
    if (h.chance(0.12)) b.justif = { id: h.hex(32) + '.pdf', name: 'déjà là.pdf' };
    d.banque.push(b);
  }
  for (let i = 0; i < h.entier(3, 22); i++) {
    const ttc = h.chance(0.8) ? h.choix(MONTANTS) : h.montant(5, 900);
    const fournisseur = h.choix(FOURNISSEURS);
    const p: Piece = {
      id: 'p' + h.hex(12),
      fileId: h.hex(32) + h.choix(['.pdf', '.jpg', '.png']),
      name: `facture ${i}.pdf`,
      status: h.choix(['lue', 'lue', 'lue', 'a_saisir', 'a_lire', 'erreur']),
      sens: h.choix(['achat', 'achat', 'achat', 'vente', 'avoir']),
      fournisseur: h.chance(0.8) ? fournisseur : '',
      texte: h.chance(0.7)
        ? `${fournisseur.toLowerCase()} facture total ttc`
        : h.chance(0.5)
          ? ''
          : undefined,
    };
    if (h.chance(0.75)) p.ttc = ttc;
    if (h.chance(0.5)) p.montants = [h.choix(MONTANTS), ttc, h.choix(MONTANTS)];
    if (h.chance(0.6))
      p.tva = h.chance(0.5) ? Math.round((ttc * 20) / 1.2) / 100 : h.montant(0, 40);
    if (h.chance(0.8)) p.date = jour();
    if (h.chance(0.12) && d.banque.length) p.bankId = h.choix(d.banque).id;
    d.pieces.push(p);
  }
  const parId = (a: { id: string }, b: { id: string }): number =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  d.banque.sort(parId);
  d.pieces.sort(parId);
  return d;
}

interface MagasinV1 {
  db: {
    pieces: Record<string, Omit<Piece, 'id'>>;
    banque: Record<string, Omit<LigneBanque, 'id'>>;
  };
}

/** Le magasin de la v1 pour ce dossier : mêmes fiches, rangées par identifiant. */
function magasinV1(d: Dossier): MagasinV1 {
  const sansId = <T extends { id: string }>(liste: T[]): Record<string, Omit<T, 'id'>> =>
    Object.fromEntries(liste.map(({ id, ...fiche }) => [id, copieJson(fiche)]));
  return { db: { pieces: sansId(d.pieces), banque: sansId(d.banque) } };
}

const v1 = (st: MagasinV1) =>
  chargerV1<{
    scoreBank: (p: object, b: object) => number | null;
    reconcile: (st: MagasinV1) => number;
  }>(['keyOf', 'days', 'GENERIC', 'scoreBank', 'reconcile'], {
    stores: { main: st },
    persist: () => undefined,
    console: { log: () => undefined, error: () => undefined },
    Set,
    Object,
    Number,
    String,
  });

/** Applique des modifications à un dossier en mémoire (seul « modifier » sert ici). */
function appliquer(d: Dossier, modifications: Modification[]): Dossier {
  const copie = copieJson(d);
  for (const m of modifications) {
    if (m.op !== 'modifier') throw new Error(`Modification inattendue : ${m.op}`);
    const fiche = (copie[m.collection] as { id: string }[]).find((x) => x.id === m.id);
    if (!fiche) throw new Error(`Fiche absente : ${m.collection}/${m.id}`);
    Object.assign(fiche, enJson(m.donnees));
  }
  return copie;
}

describe('rapprochement automatique : même résultat que le serveur de la v1', () => {
  it('note chaque couple facture ↔ paiement comme la v1', () => {
    let couples = 0;
    let notes = 0;
    for (let graine = 1; graine <= 60; graine++) {
      const d = jeuRapprochement(graine);
      const ancien = v1(magasinV1(d));
      for (const p of d.pieces) {
        for (const b of d.banque) {
          const attendu = ancien.scoreBank(p, b);
          expect(scoreBank(p, b), `graine ${graine}, ${p.id} ↔ ${b.id}`).toBe(attendu);
          couples++;
          if (attendu != null) notes++;
        }
      }
    }
    expect(couples).toBeGreaterThan(3000);
    // le jeu d'essai exerce vraiment la notation
    expect(notes).toBeGreaterThan(300);
  });

  it('rattache les mêmes factures aux mêmes paiements, avec les mêmes corrections', () => {
    let rattachees = 0;
    let corrigees = 0;
    for (let graine = 1; graine <= 300; graine++) {
      const d = jeuRapprochement(graine);
      const st = magasinV1(d);
      const n = v1(st).reconcile(st);
      const R = rapprocher(d);
      expect(R.rattachees, `graine ${graine}`).toBe(n);
      const apres = appliquer(d, R.modifications);
      expect(magasinV1(apres), `graine ${graine}`).toEqual(enJson(st));
      rattachees += n;
      corrigees += R.modifications.filter(
        (m) => m.op === 'modifier' && 'status' in m.donnees,
      ).length;
      // rien à refaire au second passage, sauf les cas que la v1 laissait aussi pour plus tard
      expect(rapprocher(apres).rattachees, `graine ${graine}, second passage`).toBe(
        v1(st).reconcile(st),
      );
    }
    expect(rattachees).toBeGreaterThan(150);
    expect(corrigees).toBeGreaterThan(10);
  });

  it('ne touche à rien quand il n’y a rien à rattacher', () => {
    expect(rapprocher(dossierVide())).toEqual({ modifications: [], rattachees: 0 });
    const d = dossierVide();
    d.pieces.push({ id: 'p1', status: 'lue', sens: 'vente', ttc: 120 });
    d.banque.push({ id: 'b1', date: '2026-01-10', libelle: 'CLIENT', montant: -120 });
    expect(rapprocher(d).rattachees).toBe(0);
  });
});

describe('rapprochement par l’API', () => {
  let appli: Appli;
  let admin: Visiteur;
  let societeId: string;
  let autre: string;

  const piece = {
    fileId: 'a'.repeat(32) + '.pdf',
    name: 'bricomat.pdf',
    status: 'lue',
    sens: 'achat',
    fournisseur: 'Bricomat',
    ttc: 359.88,
    tva: 59.98,
    date: '2026-03-02',
    texte: 'bricomat facture',
  };
  const paiement = { date: '2026-03-04', libelle: 'ADEO*BRICOMAT BEAUVAIS', montant: -359.88 };

  const dossier = async (v: Visiteur, id: string): Promise<Dossier> =>
    (await v.get(`/societes/${id}/dossier`).expect(200)).body as Dossier;
  const attendre = async (condition: () => Promise<boolean>, quoi: string): Promise<void> => {
    for (let i = 0; i < 100; i++) {
      if (await condition()) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error(`Toujours pas : ${quoi}`);
  };

  beforeAll(async () => {
    appli = await Appli.demarrer();
    admin = await appli.admin();
    societeId = (
      (await admin.post('/societes', { nom: 'Atelier Exemple' }).expect(200)).body as { id: string }
    ).id;
    autre = (
      (await admin.post('/societes', { nom: 'Autre Exemple' }).expect(200)).body as { id: string }
    ).id;
  });
  afterAll(async () => {
    await appli.fermer();
  });
  beforeEach(() => {
    appli.taches.automatique = false;
  });

  it('à la demande : la facture est rattachée à son paiement, comme `/api/rapprocher`', async () => {
    await envoyer(admin, societeId, [
      { op: 'remplacer', collection: 'pieces', id: 'p1', donnees: piece },
      { op: 'remplacer', collection: 'banque', id: 'b1', donnees: paiement },
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b2',
        donnees: { ...paiement, montant: -12, libelle: 'AUTRE' },
      },
    ]);
    const avant = await dossier(admin, societeId);
    expect((await admin.post(`/societes/${societeId}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 1,
    });
    const apres = await dossier(admin, societeId);
    expect(apres.pieces[0]).toEqual({ ...avant.pieces[0], bankId: 'b1' });
    expect(apres.banque.find((b) => b.id === 'b1')).toEqual({
      ...avant.banque.find((b) => b.id === 'b1'),
      justif: { id: piece.fileId, name: 'bricomat.pdf', pieceId: 'p1' },
    });
    expect(apres.banque.find((b) => b.id === 'b2')).toEqual(
      avant.banque.find((b) => b.id === 'b2'),
    );
    // rien de plus au second appel, et rien n'est réécrit
    const version = (apres as Dossier & { version: number }).version;
    expect((await admin.post(`/societes/${societeId}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 0,
    });
    expect((await admin.get(`/societes/${societeId}/version`)).body).toEqual({ version });
  });

  it('une facture payée en deux fois est reliée à ses deux paiements, et comptée une seule fois', async () => {
    const id = (
      (await admin.post('/societes', { nom: 'Deux Fois' }).expect(200)).body as { id: string }
    ).id;
    const moitie = (jour: string, montant: number): object => ({
      date: `2026-03-${jour}`,
      libelle: 'PRLV SEPA BRICOMAT',
      montant,
    });
    await envoyer(admin, id, [
      {
        op: 'remplacer',
        collection: 'pieces',
        id: 'p1',
        // la facture détaille ses échéances : elle n'est pas rattachée à une seule
        donnees: { ...piece, montants: [359.88, 200, 159.88] },
      },
      { op: 'remplacer', collection: 'banque', id: 'b1', donnees: moitie('04', -200) },
      { op: 'remplacer', collection: 'banque', id: 'b2', donnees: moitie('20', -159.88) },
    ]);
    expect((await admin.post(`/societes/${id}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 1,
    });
    const d = await dossier(admin, id);
    expect(d.pieces[0]).toMatchObject({ ttc: 359.88, bankId: 'b1', achatId: d.achats[0]?.id });
    expect(d.achats).toHaveLength(1);
    expect(d.banque.map((b) => b.lien)).toEqual([
      { type: 'buy', id: d.achats[0]?.id },
      { type: 'buy', id: d.achats[0]?.id },
    ]);
    expect((await admin.post(`/societes/${id}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 0,
    });

    // un paiement décoché à la main ne revient pas, même quand il est le seul du bon montant
    await envoyer(admin, id, [
      { op: 'remplacer', collection: 'pieces', id: 'p2', donnees: { ...piece, ecartes: ['b3'] } },
      { op: 'remplacer', collection: 'banque', id: 'b3', donnees: paiement },
    ]);
    expect((await admin.post(`/societes/${id}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 0,
    });
    expect((await dossier(admin, id)).pieces.find((x) => x.id === 'p2')?.ecartes).toEqual(['b3']);
  });

  it('un montant payé différent fait foi : le TTC et le HT sont corrigés', async () => {
    await envoyer(admin, societeId, [
      {
        op: 'remplacer',
        collection: 'pieces',
        id: 'p2',
        donnees: {
          ...piece,
          name: 'telecom.pdf',
          fournisseur: 'Telecom Azur',
          texte: 'telecom azur',
          ttc: 45,
          tva: 8,
          montants: [48, 40],
          status: 'a_saisir',
          err: 'Montant non trouvé : tape-le',
          date: '',
        },
      },
      {
        op: 'remplacer',
        collection: 'banque',
        id: 'b3',
        donnees: { date: '2026-02-11', libelle: 'PRLV SEPA TELECOM AZUR SA', montant: -48 },
      },
    ]);
    expect((await admin.post(`/societes/${societeId}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 1,
    });
    const p = (await dossier(admin, societeId)).pieces.find((x) => x.id === 'p2');
    expect(p).toMatchObject({
      bankId: 'b3',
      ttc: 48,
      ht: 40,
      status: 'lue',
      err: '',
      date: '2026-02-11',
    });
  });

  it('tout seul, peu après une écriture sur les justificatifs ou la banque', async () => {
    appli.taches.automatique = true;
    await envoyer(admin, autre, [
      { op: 'remplacer', collection: 'pieces', id: 'p1', donnees: piece },
      { op: 'remplacer', collection: 'banque', id: 'b1', donnees: paiement },
    ]);
    await attendre(
      async () => (await dossier(admin, autre)).pieces[0]?.bankId === 'b1',
      'la facture rattachée toute seule',
    );
    expect((await dossier(admin, autre)).banque[0]?.justif).toEqual({
      id: piece.fileId,
      name: 'bricomat.pdf',
      pieceId: 'p1',
    });
  });

  it('une écriture ailleurs (clients, réglages) ne lance rien', async () => {
    appli.taches.automatique = true;
    const file = appli.taches.file('rapprochement');
    await new Promise((ok) => setTimeout(ok, 700));
    const avant = await file.getJobCounts('delayed', 'waiting', 'active');
    await envoyer(admin, autre, [
      { op: 'ajouter', collection: 'clients', donnees: { nom: 'Client Exemple' } },
    ]);
    await admin.put(`/societes/${autre}/reglages/societe`, { nom: 'Autre Exemple' }).expect(200);
    expect(await file.getJobCounts('delayed', 'waiting', 'active')).toEqual(avant);
  });

  it('toutes les heures : toutes les sociétés d’un coup', async () => {
    const s3 = (
      (await admin.post('/societes', { nom: 'Troisième' }).expect(200)).body as { id: string }
    ).id;
    for (const id of [s3, 'main']) {
      await envoyer(admin, id, [
        { op: 'remplacer', collection: 'pieces', id: 'p1', donnees: piece },
        { op: 'remplacer', collection: 'banque', id: 'b1', donnees: paiement },
      ]);
    }
    await appli.taches.lancer('rapprochement', 'toutes', {});
    await attendre(
      async () => (await dossier(admin, 'main')).pieces[0]?.bankId === 'b1',
      'la société principale rapprochée',
    );
    await attendre(
      async () => (await dossier(admin, s3)).pieces[0]?.bankId === 'b1',
      'la troisième société rapprochée',
    );
  });

  it('réservé à qui peut écrire dans la société', async () => {
    const client = await appli.compte({
      identifiant: 'client@exemple.fr',
      role: 'client',
      societes: [autre],
    });
    const lecteur = await appli.compte({
      identifiant: 'lecteur@exemple.fr',
      role: 'comptable',
      societes: [societeId],
      lecture: true,
    });
    expect((await client.post(`/societes/${societeId}/rapprocher`)).status).toBe(403);
    expect((await lecteur.post(`/societes/${societeId}/rapprocher`)).body).toEqual({
      error: 'read_only',
      message: 'Accès en lecture seule',
    });
    expect((await appli.visiteur().post(`/societes/${societeId}/rapprocher`)).status).toBe(401);
    expect((await client.post(`/societes/${autre}/rapprocher`).expect(200)).body).toEqual({
      rattachees: 0,
    });
  });
});
