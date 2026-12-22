import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUCUNE_FACTURE,
  AUCUNE_RELANCE,
  AUCUN_CLIENT,
  CLIENT_A_COMPLETER,
  DST,
  aucunDevis,
  changerEtatDevis,
  clientACompleter,
  clientStats,
  clientsConnus,
  compteurRelances,
  delierBanque,
  designerLigne,
  devisToFacture,
  enregistrerClient,
  enregistrerVente,
  eur,
  frDate,
  listeClients,
  listeDevis,
  listeFactures,
  marquerPayee,
  messagesRelance,
  noterRelance,
  nouvelleVente,
  relances,
  remplirClient,
  tauxVente,
  texteRelance,
  titresVente,
  type Devis,
  type Dossier,
  type Facture,
  type GenreVente,
  type LigneVente,
  type SaisieVente,
} from '../../src';
import { AUJOURDHUI, chargerV1, type V1 } from './charger';
import { copieJson, hasard, jeu } from './jeux';
import { casesV1, enV1, laisserFinir, suivreMessages } from './modifs';

/** Le jeu d'essai de base, avec un carnet de clients plus complet et des devis facturés. */
function dossierVentes(graine: number): Dossier {
  const d = copieJson(jeu(graine));
  const h = hasard(graine + 4000);
  d.clients.forEach((c, i) => {
    if (i % 2 === 0) {
      c.adresse = i + ' rue du Carnet\n5900' + i + ' Ville Inventée';
      c.tva = 'FR0000000000' + i;
      c.siret = '0000000' + (10 + i) + '00017';
      c.email = 'contact' + i + '@exemple.test';
    }
    if (i === 1) c.tel = '00 00 00 00 01';
  });
  d.cfg.prefDevis = h.choix(['D', 'DEV', undefined]);
  d.cfg.nextDevis = h.choix([7, '12', undefined, 0]);
  d.devis.forEach((x) => {
    if (x.statut === 'facture') x.factureNum = 'F-2026-00' + h.entier(10, 99);
    if (h.chance(0.3)) x.clientAdr = '2 rue du Devis\n59000 Lille';
  });
  // une facture sans taux, une au taux lu sur le document, une à compléter
  const [a, b, c] = d.factures;
  if (a) delete a.taux;
  if (b) b.taux = 8.5;
  if (c) c.client = CLIENT_A_COMPLETER;
  return d;
}

type Geste = ['ajouter'] | ['retirer', number] | ['taper', number, 'desc' | 'qte' | 'pu', string];

interface Scenario {
  id: string | null;
  genre: GenreVente;
  champs: Omit<SaisieVente, 'lignes'>;
  gestes: Geste[];
}

function scenario(
  h: ReturnType<typeof hasard>,
  d: Dossier,
  genre: GenreVente,
  f: Facture | Devis | null,
): Scenario {
  const noms = d.clients.map((c) => c.nom as string);
  const nbLignes = f ? (f.lignes || []).length : 1;
  const gestes: Geste[] = [];
  let n = nbLignes;
  for (let i = h.entier(0, 2); i > 0; i--) {
    gestes.push(['ajouter']);
    n++;
  }
  for (let i = 0; i < n; i++) {
    if (h.chance(0.7)) {
      gestes.push([
        'taper',
        i,
        'desc',
        h.choix(['Produit 1', 'Produit 2 ', ' Produit 3', 'Prestation libre', '', 'produit 1']),
      ]);
    }
    if (h.chance(0.7)) gestes.push(['taper', i, 'qte', h.choix(['1', '2,5', '100000', '', '3'])]);
    if (h.chance(0.5))
      gestes.push(['taper', i, 'pu', h.choix(['', '12,50', '100', '0', '1 250,005'])]);
  }
  if (h.chance(0.3)) gestes.push(['retirer', h.entier(0, n)]);
  const options = tauxVente(f ? f.taux : 20).options.map((o) => o.valeur);
  return {
    id: f ? f.id : null,
    genre,
    champs: {
      client: h.choix([
        ...noms,
        ...noms.map((x) => '  ' + x.toUpperCase()),
        'Nouveau Client ' + h.entier(1, 3),
        CLIENT_A_COMPLETER,
        f?.client ?? 'Client Fidèle',
      ]),
      clientSiret: h.choix(['', '000 000 026 00013', '00000002600013']),
      clientTva: h.choix(['', ' FR00000000026 ']),
      clientAdr: h.choix(['', ' 1 rue Inventée\n59000 Lille ']),
      date: h.date(2025, 2027),
      fin: h.choix(['', h.date(2026, 2027)]),
      taux: h.chance(0.6) ? tauxVente(f ? f.taux : 20).choisi : h.choix(options),
      numero: h.choix([
        '',
        '',
        d.factures[3]?.numero ?? '',
        'FA-MANUEL-' + h.entier(1, 99),
        '  FA-ESPACES  ',
      ]),
    },
    gestes,
  };
}

describe('factures et devis : formulaire identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
    v1.executer(`globalThis.__vente = (id, genre, champs, gestes) => {
      const $ = (q) => document.querySelector(q);
      const f = id ? (genre === 'devis' ? S.dev : S.inv).find((x) => x.id === id) : undefined;
      invForm(f, genre);
      $('#i_cl').value = champs.client; $('#i_si').value = champs.clientSiret;
      $('#i_tv').value = champs.clientTva; $('#i_ad').value = champs.clientAdr;
      $('#i_d').value = champs.date; $('#i_e').value = champs.fin; $('#i_t').value = String(champs.taux);
      if ($('#i_num')) $('#i_num').value = champs.numero;
      for (const [geste, i, k, valeur] of gestes) {
        if (geste === 'ajouter') $('#i_add').click();
        else if (geste === 'retirer') { const b = $('[data-rm="' + i + '"]'); if (b) b.click(); }
        else {
          const champ = $('[data-k="' + k + '"][data-i="' + i + '"]');
          champ.value = valeur;
          champ.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      globalThis.__total = $('#i_tot').textContent;
      $('#fInv').dispatchEvent(new Event('submit', { cancelable: true }));
    }`);
  });
  afterAll(() => v1?.fermer());

  /** Rejoue le scénario dans le moteur. */
  function jouer(d: Dossier, s: Scenario) {
    const f = s.id
      ? ((s.genre === 'devis' ? d.devis : d.factures).find((x) => x.id === s.id) ?? null)
      : null;
    let lignes: LigneVente[] = (f ? f.lignes || [] : nouvelleVente(d, AUJOURDHUI).lignes).map(
      (l) => ({ ...l }),
    );
    for (const [geste, i, k, valeur] of s.gestes) {
      if (geste === 'ajouter') lignes.push({ desc: '', qte: 1, pu: '' });
      else if (geste === 'retirer') {
        if (lignes.length > 1 && i < lignes.length) lignes.splice(i, 1);
      } else if (k === 'desc')
        lignes = lignes.map((l, j) => (j === i ? designerLigne(d, l, valeur) : l));
      else lignes = lignes.map((l, j) => (j === i ? { ...l, [k]: valeur } : l));
    }
    return enregistrerVente(d, f, { ...s.champs, lignes }, s.genre);
  }

  it.each([1, 2, 3, 4, 5, 6])('enregistrements tirés au hasard, jeu n° %i', async (graine) => {
    const d = dossierVentes(graine);
    const h = hasard(graine + 77);
    const vu = { alerte: 0, refus: 0, client: 0, totaux: 0, numeroManuel: 0, auto: 0 };
    const liste: Scenario[] = [];
    for (let i = 0; i < 30; i++) {
      const genre: GenreVente = h.chance(0.3) ? 'devis' : 'facture';
      const source = genre === 'devis' ? d.devis : d.factures;
      liste.push(scenario(h, d, genre, h.chance(0.5) ? h.choix<Facture | Devis>(source) : null));
    }
    // cas choisis : aucune ligne ; facture importée dont le HT ne change pas ; numéro déjà pris
    liste.push({
      id: null,
      genre: 'facture',
      champs: { ...liste[0]!.champs, numero: '' },
      gestes: [],
    });
    for (const f of d.factures.filter((x) => x.totaux).slice(0, 4)) {
      liste.push({
        id: f.id,
        genre: 'facture',
        champs: {
          client: f.client ?? '',
          clientSiret: '',
          clientTva: '',
          clientAdr: '',
          date: f.date ?? '',
          fin: '',
          taux: tauxVente(f.taux).choisi,
        },
        // la première ligne porte tout le HT lu, les autres ne comptent plus
        gestes: (f.lignes || []).flatMap((_, i): Geste[] =>
          i === 0
            ? [
                ['taper', 0, 'qte', '1'],
                ['taper', 0, 'pu', String(f.totaux?.ht).replace('.', ',')],
              ]
            : [['taper', i, 'qte', '0']],
        ),
      });
    }
    liste.push({
      id: null,
      genre: 'facture',
      champs: { ...liste[1]!.champs, numero: d.factures[0]?.numero ?? '' },
      gestes: [
        ['taper', 0, 'desc', 'Produit 1'],
        ['taper', 0, 'qte', '999999'],
      ],
    });

    for (const s of liste) {
      v1.definir(d);
      v1.ecritures();
      messages();
      v1.fenetre.__s = JSON.stringify(s);
      v1.executer('{ const s = JSON.parse(__s); __vente(s.id, s.genre, s.champs, s.gestes); }');
      await laisserFinir();
      const R = jouer(d, s);
      const ecrit = v1.ecritures();
      const dits = messages();
      if (R.ok) {
        expect(enV1(R.modifications), JSON.stringify(s)).toEqual(ecrit);
        expect(R.alerte ? [R.alerte, R.message] : [R.message]).toEqual(dits);
        if (R.alerte) vu.alerte++;
        if (R.modifications.some((m) => m.op === 'ajouter' && m.collection === 'clients'))
          vu.client++;
        if (R.modifications.some((m) => 'donnees' in m && 'totaux' in m.donnees)) vu.totaux++;
        if (R.modifications.some((m) => m.op === 'regler')) vu.auto++;
        else if (!s.id) vu.numeroManuel++;
      } else {
        expect(ecrit).toEqual([]);
        expect(R.message).toBe(dits.at(-1));
        vu.refus++;
      }
      v1.executer('close()');
    }
    expect(vu.alerte).toBeGreaterThan(0);
    expect(vu.refus).toBeGreaterThan(1);
    expect(vu.client).toBeGreaterThan(0);
    expect(vu.auto).toBeGreaterThan(0);
    expect(vu.numeroManuel).toBeGreaterThan(0);
    if (d.factures.some((x) => x.totaux)) expect(vu.totaux).toBeGreaterThan(0);
  });

  it('ouverture du formulaire : valeurs par défaut, clients proposés, taux de TVA', () => {
    for (const graine of [1, 2, 3]) {
      const d = dossierVentes(graine);
      v1.definir(d);
      interface Ouverture {
        titre: string;
        bouton: string;
        date: string;
        fin: string;
        taux: string;
        options: [string, string][];
        clients: string[];
        nom: string;
        aCompleter: boolean;
        lignes: number;
      }
      const lire = (): Ouverture =>
        JSON.parse(
          v1.executer(`JSON.stringify({
            titre: document.querySelector('#panel h2').textContent,
            bouton: document.querySelector('#fInv button[type=submit]').textContent,
            date: document.querySelector('#i_d').value, fin: document.querySelector('#i_e').value,
            taux: document.querySelector('#i_t').value,
            options: [...document.querySelector('#i_t').options].map((o) => [o.value, o.textContent]),
            clients: [...document.querySelectorAll('#dlCl option')].map((o) => o.value),
            nom: document.querySelector('#i_cl').value,
            aCompleter: !!document.querySelector('#fInv label .bad'),
            lignes: document.querySelectorAll('#i_lines .ln').length,
          })`) as string,
        ) as Ouverture;
      for (const genre of ['facture', 'devis'] as const) {
        v1.executer(`invForm(undefined, ${JSON.stringify(genre)})`);
        const vue = lire();
        const neuf = nouvelleVente(d, AUJOURDHUI);
        expect(vue.titre).toBe(titresVente(null, genre).titre);
        expect(vue.bouton).toBe(titresVente(null, genre).bouton);
        expect(vue.date).toBe(neuf.date);
        expect(vue.fin).toBe(genre === 'devis' ? neuf.validite : neuf.echeance);
        expect(vue.taux).toBe(tauxVente(neuf.taux).choisi);
        expect(vue.clients).toEqual(clientsConnus(d));
        expect(vue.lignes).toBe(neuf.lignes.length);
        const source: (Facture | Devis)[] = genre === 'devis' ? d.devis : d.factures;
        for (const f of source.slice(0, 12)) {
          v1.fenetre.__id = f.id;
          v1.executer(
            `invForm((${genre === 'devis' ? 'S.dev' : 'S.inv'}).find((x) => x.id === __id), ${JSON.stringify(genre)})`,
          );
          const v = lire();
          const t = tauxVente(f.taux);
          expect(v.titre).toBe(titresVente(f, genre).titre);
          expect(v.bouton).toBe(titresVente(f, genre).bouton);
          expect(v.taux, 'taux ' + String(f.taux)).toBe(t.choisi);
          expect(v.options).toEqual(t.options.map((o) => [o.valeur, o.libelle]));
          expect(v.nom).toBe(clientACompleter(f.client) ? '' : f.client);
          expect(v.aCompleter).toBe(clientACompleter(f.client) && !!f.client);
        }
      }
      v1.executer('close()');
    }
    expect(tauxVente(8.5)).toEqual({
      options: [
        { valeur: '20', libelle: '20 %' },
        { valeur: '10', libelle: '10 %' },
        { valeur: '5.5', libelle: '5,5 %' },
        { valeur: '0', libelle: '0 % (export, autoliquidation, exonéré)' },
        { valeur: '8.5', libelle: '8,5 % (lu sur la facture)' },
      ],
      choisi: '8.5',
    });
  });

  it('client reconnu : champs complétés, ou remplacés quand il est choisi dans la liste', () => {
    const d = dossierVentes(2);
    v1.definir(d);
    const noms = [...clientsConnus(d), 'inconnu au carnet', ''];
    const h = hasard(5);
    let reconnus = 0;
    for (let i = 0; i < 60; i++) {
      const nom = h.choix(noms);
      const tape = h.choix([
        nom,
        nom.toUpperCase(),
        nom.normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
        ' ' + nom + ' ',
      ]);
      const champs = {
        client: tape,
        clientAdr: h.choix(['', 'adresse déjà tapée']),
        clientTva: h.choix(['', 'FR-DEJA']),
        clientSiret: h.choix(['', '111']),
      };
      const force = h.chance(0.4) && clientsConnus(d).includes(nom);
      v1.fenetre.__c = JSON.stringify({ ...champs, force, nom });
      const vue = JSON.parse(
        v1.executer(`(() => {
          const c = JSON.parse(__c); const $ = (q) => document.querySelector(q);
          invForm();
          $('#i_ad').value = c.clientAdr; $('#i_tv').value = c.clientTva; $('#i_si').value = c.clientSiret;
          if (c.force) { $('#i_pick').value = c.nom; $('#i_pick').dispatchEvent(new Event('change', { bubbles: true })); }
          else { $('#i_cl').value = c.client; $('#i_cl').dispatchEvent(new Event('change', { bubbles: true })); }
          return JSON.stringify({ client: $('#i_cl').value, clientAdr: $('#i_ad').value, clientTva: $('#i_tv').value, clientSiret: $('#i_si').value, choix: $('#i_pick').value });
        })()`) as string,
      ) as Record<string, string>;
      const R = remplirClient(d, force ? { ...champs, client: nom } : champs, force);
      if (R) {
        reconnus++;
        expect(R).toEqual(vue);
      } else expect(vue).toEqual({ ...champs, choix: '' });
    }
    expect(reconnus).toBeGreaterThan(20);
    v1.executer('close()');
  });
});

describe('listes des ventes : v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1();
    messages = suivreMessages(v1);
  });
  afterAll(() => v1?.fermer());

  const periodes: [number, number][] = [
    [2026, 0],
    [2026, 2],
    [2025, 4],
    [2027, 1],
    [2030, 0],
  ];

  it.each([1, 2, 3, 4])('factures, devis, clients et relances, jeu n° %i', (graine) => {
    const d = dossierVentes(graine);
    for (const [Y, Q] of periodes) {
      v1.definir({ ...d, Y, Q });
      v1.executer('renderInv(); renderDevis(); renderClients(); renderRelances()');
      const classes = (selecteur: string): string[] =>
        JSON.parse(
          v1.executer(
            `JSON.stringify([...document.querySelectorAll(${JSON.stringify(selecteur)})].map((e) => e.className))`,
          ) as string,
        ) as string[];
      const titreVide = (id: string): string | null =>
        v1.lire(`(document.querySelector('${id} .empty strong') || {}).textContent ?? null`);

      // factures de la période
      const F = listeFactures(d, Y, Q, AUJOURDHUI);
      expect(
        F.map(({ f, t, etat }) => [
          (f.numero ?? '') + (f.importee ? 'importée' : ''),
          frDate(f.date),
          f.client ?? '',
          eur(t.ht),
          eur(t.tva),
          eur(t.ttc),
          etat.texte,
          (f.fichier ? 'Voir' : 'PDF') + 'Modifier' + (f.payee ? '' : 'Payée'),
        ]),
      ).toEqual(casesV1(v1, '#invList'));
      expect(
        F.map(({ etat }) => ({ ok: 'tag ok', alerte: 'tag no', neutre: 'tag' })[etat.niveau]),
      ).toEqual(classes('#invList td[data-l="Statut"] span'));
      expect(titreVide('#invList')).toBe(F.length ? null : AUCUNE_FACTURE.titre);

      // devis de l'année
      const D = listeDevis(d, Y, AUJOURDHUI);
      expect(
        D.map((x) => [
          x.d.numero ?? '',
          frDate(x.d.date),
          x.d.client ?? '',
          eur(x.t.ht),
          eur(x.t.ttc),
          x.facture ??
            ['envoye', 'accepte', 'refuse'].map((k) => DST[k]).join('') + (x.exp ? ' Expiré' : ''),
          'PDFModifier' + (x.facturable ? 'Facturer' : ''),
        ]),
      ).toEqual(casesV1(v1, '#devList'));
      expect(titreVide('#devList')).toBe(D.length ? null : aucunDevis(Y).titre);

      // carnet de clients
      const C = listeClients(d, Y);
      expect(
        C.map(({ c, s }) => [
          (c.nom ?? '') + (c.adresse || '').split('\n').join(', '),
          c.siret || '—',
          [c.email, c.tel].filter(Boolean).join(' · ') || '—',
          eur(s.ca),
          s.du ? eur(s.du) : '—',
          'Modifier',
        ]),
      ).toEqual(casesV1(v1, '#cliList'));
      for (const c of d.clients)
        expect(clientStats(d, c.nom, Y)).toEqual(v1.appeler('clientStats', c.nom));
      expect(clientStats(d, 'Personne', Y)).toEqual(v1.appeler('clientStats', 'Personne'));

      // relances
      const R = relances(d, AUJOURDHUI);
      expect(
        R.lignes.map((x) => [
          x.f.client ?? '',
          `${x.f.numero} · échéance ${frDate(x.f.echeance)}`,
          eur(x.ttc),
          x.retard,
          x.derniere,
          'Relancer',
        ]),
      ).toEqual(casesV1(v1, '#relList'));
      expect(R.phrase).toBe(
        v1.lire(`(document.querySelector('#relList p.hint') || {}).textContent ?? ''`),
      );
      expect(titreVide('#relList')).toBe(R.lignes.length ? null : AUCUNE_RELANCE.titre);
      // le compteur de l'onglet est posé par `render`, qui redessine tout : les écritures
      // d'inventaire au type inconnu de ce jeu d'essai, que la v1 ne sait pas afficher, sont retirées
      v1.definir({ ...d, odinv: [], Y, Q });
      v1.executer('render()');
      expect(compteurRelances(d, AUJOURDHUI)).toBe(
        v1.lire(`document.querySelector('#relN').textContent`),
      );
    }
    expect(listeClients({ ...d, clients: [] }, 2026)).toEqual([]);
    v1.definir({ ...d, clients: [] });
    v1.executer('renderClients()');
    expect(v1.lire(`document.querySelector('#cliList .empty strong').textContent`)).toBe(
      AUCUN_CLIENT.titre,
    );
  });

  it.each([1, 2, 3])('devis transformé en facture, état d’un devis, jeu n° %i', async (graine) => {
    const d = dossierVentes(graine);
    v1.definir(d);
    for (const dv of d.devis) {
      v1.ecritures();
      messages();
      v1.fenetre.__id = dv.id;
      await (v1.executer('devisToFacture(S.dev.find((x) => x.id === __id))') as Promise<void>);
      const R = devisToFacture(d, dv, AUJOURDHUI);
      expect(enV1(R.modifications)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
    }
    // changement d'état dans la liste
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderDevis()');
    const choix = v1.lire<string | null>(
      `(document.querySelector('[data-dst]') || { dataset: {} }).dataset.dst ?? null`,
    );
    if (choix) {
      v1.ecritures();
      v1.executer(
        `{ const s = document.querySelector('[data-dst]'); s.value = 'accepte'; s.dispatchEvent(new Event('change', { bubbles: true })); }`,
      );
      await laisserFinir();
      expect(enV1([changerEtatDevis(choix, 'accepte')])).toEqual(v1.ecritures());
    }
  });

  it.each([1, 2])('message de relance et relance notée, jeu n° %i', async (graine) => {
    const d = dossierVentes(graine);
    // un client avec email, une facture déjà relancée deux fois, une société sans IBAN pour le second jeu
    if (graine === 2) delete d.cfg.iban;
    v1.definir(d);
    let avecEmail = 0;
    let rappel = 0;
    for (const f of d.factures.slice(0, 25)) {
      v1.ecritures();
      messages();
      v1.fenetre.__id = f.id;
      v1.executer('relForm(S.inv.find((x) => x.id === __id))');
      const T = texteRelance(d, f);
      expect(T.texte).toBe(v1.lire(`document.querySelector('#r_txt').value`));
      expect((T.email ? 'Email du client : ' + T.email + '. ' : '') + messagesRelance.conseil).toBe(
        v1.lire(`document.querySelector('#panel p.hint').textContent`),
      );
      if (T.email) avecEmail++;
      if (T.texte.includes('L441-10')) rappel++;
      v1.executer(`document.querySelector('#r_ok').onclick()`);
      await laisserFinir();
      const N = noterRelance(f, AUJOURDHUI);
      expect(enV1(N.modifications)).toEqual(v1.ecritures());
      expect([N.message]).toEqual(messages());
    }
    expect(avecEmail).toBeGreaterThan(0);
    expect(rappel).toBeGreaterThan(0);
  });

  it('boutons « Payée » et « Changer », fiche d’un client', async () => {
    const d = dossierVentes(3);
    v1.definir({ ...d, Y: 2026, Q: 0 });
    v1.executer('renderInv(); renderBank()');
    // « Payée »
    const impayee = d.factures.find((f) => !f.payee && (f.date ?? '').startsWith('2026'));
    expect(impayee).toBeDefined();
    v1.ecritures();
    v1.executer(`document.querySelector('[data-pay="${impayee?.id}"]').click()`);
    await laisserFinir();
    expect(enV1([marquerPayee(impayee?.id ?? '', AUJOURDHUI)])).toEqual(v1.ecritures());
    // « Changer » : une ligne reliée à une facture, une ligne classée dans un compte
    for (const type of ['inv', 'other']) {
      const b = d.banque.find(
        (x) => x.lien && x.lien.type === type && String(x.date).startsWith('2026'),
      );
      expect(b).toBeDefined();
      if (!b) continue;
      v1.ecritures();
      v1.executer(`document.querySelector('[data-unl="${b.id}"]').click()`);
      await laisserFinir();
      expect(enV1(delierBanque(b))).toEqual(v1.ecritures());
    }
    // fiche d'un client : création et modification
    const saisie = {
      nom: ' Client Saisi ',
      siret: '000 000 026 00013',
      tva: ' FR00 ',
      email: ' a@exemple.test ',
      tel: ' 00 ',
      adresse: ' 1 rue\nVille ',
    };
    for (const c of [null, d.clients[0] ?? null]) {
      v1.ecritures();
      messages();
      v1.fenetre.__c = JSON.stringify({ id: c?.id ?? null, saisie });
      v1.executer(`{ const { id, saisie } = JSON.parse(__c); const $ = (q) => document.querySelector(q);
        cliForm(id ? S.cli.find((x) => x.id === id) : undefined);
        $('#k_nom').value = saisie.nom; $('#k_si').value = saisie.siret; $('#k_tv').value = saisie.tva;
        $('#k_em').value = saisie.email; $('#k_te').value = saisie.tel; $('#k_ad').value = saisie.adresse;
        $('#fCli').dispatchEvent(new Event('submit', { cancelable: true })); }`);
      await laisserFinir();
      const R = enregistrerClient(c, saisie);
      expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
      expect([R.message]).toEqual(messages());
    }
  });
});
