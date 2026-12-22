import { afterEach, describe, expect, it } from 'vitest';
import { ErreurApi } from '../src/commun/erreurs';
import { MESSAGE_TROP_LONG } from '../src/taches/taches';
import { Appli } from './appli';

// identifiants inventés
const IDENTIFIANTS = { QONTO_LOGIN: 'organisation-inventee', QONTO_SECRET_KEY: 'cle-inventee-0123456789' };

/** Un faux Qonto à un seul compte et une seule opération, qui ne répond que lorsqu'on le libère. */
function qontoLent(): { recuperer: typeof fetch; appels: string[]; liberer: () => void } {
  const appels: string[] = [];
  let liberer = (): void => undefined;
  const barriere = new Promise<void>((ok) => (liberer = ok));
  const json = (corps: unknown): Response => new Response(JSON.stringify(corps), { status: 200, headers: { 'content-type': 'application/json' } });
  const recuperer = async (adresse: string | URL | Request): Promise<Response> => {
    const url = new URL(String(adresse));
    appels.push(url.pathname);
    if (url.pathname === '/v2/bank_accounts') {
      await barriere;
      return json({ bank_accounts: [{ id: 'compte-1', status: 'active', balance: 10, name: 'Compte' }] });
    }
    if (url.pathname === '/v2/transactions') {
      return json({ transactions: [{ id: 'tx-1', side: 'debit', amount: 12.5, settled_at: '2026-03-02T10:00:00.000Z', label: 'FRAIS' }], meta: { next_page: null } });
    }
    return json({ supplier_invoices: [], meta: { next_page: null } });
  };
  return { recuperer: recuperer as typeof fetch, appels, liberer: () => liberer() };
}

const attendre = async (condition: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !condition(); i++) await new Promise((ok) => setTimeout(ok, 10));
};

describe('tâches de fond', () => {
  let appli: Appli | null = null;

  afterEach(async () => {
    await appli?.fermer();
    appli = null;
  });

  it('à l’arrêt du serveur, la tâche en cours va au bout avant que la base ne ferme', async () => {
    appli = await Appli.demarrer(IDENTIFIANTS);
    const faux = qontoLent();
    appli.reseau.recuperer = faux.recuperer;
    await appli.taches.lancer('qonto', 'synchro', { full: false });
    await attendre(() => faux.appels.length > 0);
    expect(faux.appels).toEqual(['/v2/bank_accounts']);

    // le serveur s'arrête pendant que Qonto répond
    const arret = appli.fermer();
    appli = null;
    setTimeout(faux.liberer, 150);
    await arret;
    expect(faux.appels).toEqual(['/v2/bank_accounts', '/v2/transactions', '/v2/supplier_invoices']);

    // au redémarrage, tout ce que la tâche avait à écrire est là
    appli = await Appli.demarrer(IDENTIFIANTS, true);
    const admin = await appli.admin();
    const banque = ((await admin.get('/societes/main/dossier').expect(200)).body as { banque: { id: string; montant: number }[] }).banque;
    expect(banque).toMatchObject([{ id: 'qtx-1', montant: -12.5 }]);
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toMatchObject({ enCours: false, error: '', dernier: { nouvelles: 1 } });
  });

  it('une demande qui attend trop longtemps rend la main ; la tâche, elle, continue', async () => {
    appli = await Appli.demarrer(IDENTIFIANTS);
    const admin = await appli.admin();
    const faux = qontoLent();
    appli.reseau.recuperer = faux.recuperer;
    const erreur = await appli.taches.executer('qonto', 'synchro', { full: false }, 150).then(
      () => null,
      (e: unknown) => e,
    );
    expect(erreur).toBeInstanceOf(ErreurApi);
    expect((erreur as ErreurApi).getStatus()).toBe(504);
    expect((erreur as ErreurApi).getResponse()).toEqual({ error: 'timeout', message: MESSAGE_TROP_LONG });

    expect((await admin.get('/societes/main/qonto').expect(200)).body).toMatchObject({ enCours: true });
    faux.liberer();
    for (let i = 0; i < 300; i++) {
      const etat = (await admin.get('/societes/main/qonto')).body as { enCours: boolean; lastSync?: string };
      if (!etat.enCours && etat.lastSync) break;
      await new Promise((ok) => setTimeout(ok, 10));
    }
    expect((await admin.get('/societes/main/qonto').expect(200)).body).toMatchObject({ enCours: false, error: '', dernier: { nouvelles: 1 } });
  });
});
