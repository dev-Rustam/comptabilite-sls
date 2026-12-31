import { describe, expect, it } from 'vitest';
import {
  type Collection,
  type ConfigSociete,
  type Dossier,
  type Droits,
  MAXIMUM_CLIENT,
  PROFILS_CABINET,
  PROFILS_CLIENT,
  REFUS_DROITS,
  RUBRIQUES,
  type Rubrique,
  accueil,
  ajouter,
  annualData,
  ca3,
  checks,
  dossierVide,
  dossierVisible,
  ecranBalance,
  ecranBanque,
  ecranBilan,
  ecranFinAnnee,
  ecranImmos,
  ecranResultat,
  ecranSimple,
  ecranStock,
  ecranTva,
  espaceClient,
  ficheSocietePermise,
  fichiersVisibles,
  journal,
  lireDroits,
  listeAchats,
  listeClients,
  listeDevis,
  listeFactures,
  modifier,
  num,
  permet,
  plafonner,
  profilDe,
  profilParmi,
  profilsSousCompte,
  refusModification,
  regler,
  reglerTvaCarburant,
  relances,
  supprimer,
  stockAt,
  tresorerie,
  tvaQ,
  tvaRows,
} from '../src';
import { jeuComplet } from './v1/jeux';

const JOUR = '2026-09-15';
const RIEN = lireDroits({});
const avec = (o: Partial<Droits>): Droits => ({ ...RIEN, ...o });
const { essentiel, suivi, autonome } = PROFILS_CLIENT;
const DOSSIERS = Array.from({ length: 12 }, (_, i) => jeuComplet(i + 1));

/** Le journal, compte par compte : ses textes citent les salariés, dont le nom ne sort pas. */
const parCompte = (L: { c: string; de: number; cr: number }[]): Record<string, number> => {
  const T: Record<string, number> = {};
  for (const e of L) T[e.c] = Math.round(((T[e.c] ?? 0) + e.de - e.cr) * 100) / 100;
  return T;
};

/** Ce que calcule chaque écran, et la rubrique qui l'ouvre. */
const ECRANS: Partial<Record<Rubrique, (d: Dossier) => unknown>> = {
  ventes: (d) => [
    listeFactures(d, 2026, 0, JOUR),
    listeDevis(d, 2026, JOUR),
    listeClients(d, 2026),
    relances(d, JOUR),
    // le formulaire prévient quand il n'y a plus assez de stock
    Object.values(stockAt(d, '9999-12-31')).map((m) => [m.p.id, m.p.nom, m.stock]),
  ],
  banque: (d) => [ecranBanque(d, 2026, 0).lignes.map((l) => l.b.id)],
  achats: (d) => listeAchats(d, 2026, 0),
  stock: (d) => ecranStock(d),
  resultat: (d) => [
    ecranTva(d, 2026, 0),
    ca3(tvaQ(d, 2026, 2)),
    tvaRows(d, 2026),
    ecranResultat(d, 2026, JOUR),
    tresorerie(d, JOUR),
    ecranBilan(d, 2026),
    ecranBalance(d, 2026),
    parCompte(journal(d, 2026, 0) as never),
    ecranImmos(d, 2026),
    ecranFinAnnee(d, 2026),
    annualData(d, 2026, 2026),
  ],
};

describe('ce que lit un compte limité', () => {
  it('chaque écran ouvert seul donne les mêmes montants que sur le dossier complet', () => {
    for (const d of DOSSIERS)
      for (const [r, ecran] of Object.entries(ECRANS))
        for (const niveau of ['voir', 'faire'] as const)
          expect(ecran(dossierVisible(d, avec({ [r]: niveau }))), r).toEqual(ecran(d));
  });

  it('les profils tout prêts aussi', () => {
    for (const d of DOSSIERS)
      for (const { droits } of Object.values(PROFILS_CLIENT))
        for (const [r, ecran] of Object.entries(ECRANS))
          if (permet(droits, r as Rubrique, 'voir'))
            expect(ecran(dossierVisible(d, droits)), r).toEqual(ecran(d));
  });

  it('sans autorisations, le dossier est entier : une entreprise seule, un comptable, un administrateur', () => {
    const d = DOSSIERS[0] as Dossier;
    expect(dossierVisible(d, null)).toBe(d);
  });

  it('tout fermé : il ne reste que la fiche de la société, sans le solde ni les règles de la banque', () => {
    for (const d of DOSSIERS) {
      const v = dossierVisible({ ...d, cfg: { ...d.cfg, soldeBanque: 12345.67 } }, RIEN);
      for (const [cle, valeur] of Object.entries(v))
        if (Array.isArray(valeur)) expect(valeur, cle).toHaveLength(0);
      expect(v.cfg.nom).toBe(d.cfg.nom);
      expect(v.cfg).not.toHaveProperty('soldeBanque');
      expect(v.cfg).not.toHaveProperty('regles');
      expect([v.ouv, v.fiscal, v.soc, v.taux, v.modeles]).toEqual([{}, {}, {}, {}, {}]);
    }
  });

  it('Essentiel : ni achats, ni salaires, et de la banque seulement les paiements de ses factures', () => {
    for (const d of DOSSIERS) {
      const v = dossierVisible(d, essentiel.droits);
      expect(v.achats).toHaveLength(0);
      expect(v.paie).toHaveLength(0);
      expect(v.salaries).toHaveLength(0);
      expect(v.documents).toHaveLength(0);
      expect(v.banque.every((b) => b.lien?.type === 'inv')).toBe(true);
      // un article se choisit dans une facture : son prix de vente se voit, pas son coût
      for (const p of v.produits) expect(p).not.toHaveProperty('coutInit');
    }
  });

  it('le résultat ouvert ne donne ni le nom ni le numéro de sécurité sociale des salariés', () => {
    for (const d of DOSSIERS) {
      const v = dossierVisible(d, suivi.droits);
      const texte = JSON.stringify([v.paie, v.salaries]);
      for (const s of d.salaries) {
        if (s.nom) expect(texte).not.toContain(s.nom);
        if (s.secu) expect(texte).not.toContain(s.secu);
      }
    }
  });

  it('la banque seule sait quels virements sont des salaires, sans aucun montant de paie', () => {
    const paie = [
      { id: 'p1', mois: '2026-03', salarie: 'Dupont Marie', net: 1500, virements: ['b1'] },
      { id: 'p2', mois: '2026-04', salarie: 'Dupont Marie', net: 1510 },
    ];
    const d: Dossier = { ...DOSSIERS[0], paie } as Dossier;
    expect(dossierVisible(d, avec({ banque: 'faire' })).paie).toEqual([
      { id: 'p1', virements: ['b1'] },
    ]);
    expect(dossierVisible(d, avec({ ventes: 'faire' })).paie).toEqual([]);
  });

  it('un fichier se voit quand un écran ouvert le montre', () => {
    const d = {
      ...(DOSSIERS[0] as Dossier),
      factures: [{ id: 'f1', fichier: { id: 'vente.pdf' } }],
      achats: [{ id: 'a1', justif: { id: 'achat.pdf' } }],
      pieces: [{ id: 'p1', fileId: 'ticket.pdf' }],
      documents: [{ id: 'x1', fichier: { id: 'statuts.pdf' } }],
      banque: [],
      modeles: {},
    };
    const vus = (droits: Droits): string[] => [...fichiersVisibles(d, droits)].sort();
    expect(vus(RIEN)).toEqual([]);
    expect(vus(essentiel.droits)).toEqual(['ticket.pdf', 'vente.pdf']);
    // la comptabilité cite les achats, sans ouvrir leurs fichiers
    expect(vus(avec({ resultat: 'voir' }))).toEqual(['vente.pdf']);
    expect(vus(autonome.droits)).toEqual(['achat.pdf', 'statuts.pdf', 'ticket.pdf', 'vente.pdf']);
  });
});

describe('ce qu’écrit un compte limité', () => {
  const COLLECTIONS: Collection[] = [
    'factures',
    'devis',
    'clients',
    'achats',
    'banque',
    'produits',
    'pieces',
    'documents',
    'immos',
    'odinv',
    'paie',
    'salaries',
    'banqueBis',
  ];
  const permises = (droits: Droits | null): string[] =>
    COLLECTIONS.filter((c) => refusModification(droits, ajouter(c, {})) === null);

  it('chaque liste demande sa rubrique « à faire » ; « voir » ne suffit pas', () => {
    expect(permises(null)).toEqual(COLLECTIONS);
    expect(permises(RIEN)).toEqual([]);
    expect(permises(essentiel.droits)).toEqual(['factures', 'devis', 'clients']);
    expect(permises(suivi.droits)).toEqual(['factures', 'devis', 'clients']);
    // un document s'envoie par le dépôt ; ce qu'on y a lu est au comptable, sauf pour qui tient ses achats
    expect(refusModification(essentiel.droits, supprimer('pieces', 'p'))).toBeNull();
    expect(refusModification(essentiel.droits, modifier('pieces', 'p', {}))).toBe(
      REFUS_DROITS.rien('achats'),
    );
    expect(
      refusModification(PROFILS_CLIENT.autonome.droits, modifier('pieces', 'p', {})),
    ).toBeNull();
    expect(refusModification(suivi.droits, modifier('banque', 'b', {}))).toBe(
      REFUS_DROITS.voir('banque'),
    );
    expect(refusModification(essentiel.droits, modifier('banque', 'b', {}))).toBe(
      REFUS_DROITS.rien('banque'),
    );
  });

  it('un client ne crée jamais de bulletin, quoi que son comptable ait choisi', () => {
    const tout = lireDroits(Object.fromEntries(RUBRIQUES.map((r) => [r, 'faire'])));
    expect(tout).toEqual(MAXIMUM_CLIENT);
    expect(tout.bulletins).toBe('voir');
    for (const m of [ajouter('paie', {}), ajouter('salaries', {}), regler('taux', {})])
      expect(refusModification(tout, m)).toBe(REFUS_DROITS.paie);
  });

  it('la fiche de la société : une facture avance son compteur, le reste garde sa valeur', () => {
    const reelle = { nom: 'Atelier', iban: 'FR00', next: 4, soldeBanque: 900, regles: [] };
    const envoyee = { nom: 'Autre nom', iban: 'FR99', next: 5 };
    expect(refusModification(essentiel.droits, regler('societe', envoyee))).toBeNull();
    expect(ficheSocietePermise(essentiel.droits, reelle, envoyee)).toEqual({ ...reelle, next: 5 });
    // qui règle la société change tout, sauf ce qu'il ne voit pas
    expect(ficheSocietePermise(avec({ societe: 'faire' }), reelle, envoyee)).toEqual({
      ...envoyee,
      soldeBanque: 900,
      regles: [],
    });
    expect(refusModification(avec({ stock: 'faire' }), regler('societe', envoyee))).toBe(
      REFUS_DROITS.rien('societe'),
    );
    expect(ficheSocietePermise(null, reelle, envoyee)).toBe(envoyee);
    // les couleurs du camembert se règlent avec la banque
    const couleurs = { carburant: 'fixe' };
    expect(
      ficheSocietePermise(avec({ banque: 'faire' }), reelle, { ...envoyee, couleurs }),
    ).toEqual({ ...reelle, couleurs });
    expect(ficheSocietePermise(essentiel.droits, { ...reelle, couleurs }, envoyee)).toEqual({
      ...reelle,
      couleurs,
      next: 5,
    });
  });

  it('la part de TVA du carburant se règle avec la banque, dans les deux sens', () => {
    const banque = avec({ banque: 'faire' });
    const reelle = { nom: 'Atelier', iban: 'FR00' };
    const regle = (cfg: ConfigSociete, part: 80 | 100): ConfigSociete => {
      const r = reglerTvaCarburant({ ...dossierVide(), cfg }, part);
      const [m] = r.ok ? r.modifications : [];
      return ficheSocietePermise(banque, cfg, m?.op === 'regler' ? m.donnees : {});
    };
    const utilitaires = regle(reelle, 100);
    expect(utilitaires).toEqual({ ...reelle, tvaCarburant: 100 });
    expect(num(regle(utilitaires, 80).tvaCarburant)).not.toBe(100);
  });
});

describe('les autorisations elles-mêmes', () => {
  it('une valeur illisible ferme la rubrique', () => {
    for (const brut of [null, undefined, 'faire', 3, [], { ventes: 'tout' }, { ventes: true }])
      expect(lireDroits(brut)).toEqual(RIEN);
    expect(lireDroits(JSON.parse('{"__proto__":{"ventes":"faire"}}'))).toEqual(RIEN);
    expect(lireDroits({ ventes: 'voir', inconnue: 'faire' })).toEqual(avec({ ventes: 'voir' }));
  });

  it('on reconnaît un profil, et l’écran simple', () => {
    expect(profilDe(lireDroits(essentiel.droits))).toBe('essentiel');
    expect(profilDe(suivi.droits)).toBe('suivi');
    expect(profilDe(autonome.droits)).toBe('autonome');
    expect(profilDe(avec({ ventes: 'voir' }))).toBeNull();
    expect([null, essentiel.droits, suivi.droits, autonome.droits].map(ecranSimple)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe('l’espace du client', () => {
  it('donne la même TVA et les mêmes tickets manquants que les écrans du comptable', () => {
    for (const d of DOSSIERS) {
      const E = espaceClient(d, essentiel.droits, 2026, 2, JOUR);
      const A = accueil(d, 2026, 2, JOUR);
      expect(E.tva).toEqual({ titre: A.titre, montant: A.tva, echeance: A.echeance });
      expect(new Set(E.tickets?.manquants.map((t) => t.id))).toEqual(
        new Set(checks(d, 2026, JOUR).miss.map((b) => b.id)),
      );
      expect(E.encaisser?.nombre).toBe(d.factures.filter((f) => !f.payee).length);
      expect(E.tickets?.deposes).toHaveLength(d.pieces.filter((p) => p.sens !== 'vente').length);
      expect(E.bulletins).toHaveLength(
        d.paie.filter((x) => x.mois && x.detail && x.variables).length,
      );
    }
  });

  it('ne donne que les rubriques ouvertes', () => {
    const d = DOSSIERS[0] as Dossier;
    expect(espaceClient(d, RIEN, 2026, 0, JOUR)).toEqual({});
    expect(Object.keys(espaceClient(d, avec({ bulletins: 'voir' }), 2026, 0, JOUR))).toEqual([
      'bulletins',
    ]);
  });
});

describe('les équipes', () => {
  const { saisie, paie, revision } = PROFILS_CABINET;

  it('le profil Paie : salariés, bulletins et notes de frais, rien d’autre', () => {
    const d = structuredClone(jeuComplet(7));
    const [achat] = d.achats;
    if (!achat) throw new Error('jeu sans achat');
    d.achats.push({ ...achat, id: 'note', avance: { genre: 'autre', id: '', nom: 'Dupont' } });
    const vu = dossierVisible(d, paie.droits);
    expect(vu.paie).toEqual(d.paie);
    expect(vu.salaries).toEqual(d.salaries);
    expect(vu.taux).toEqual(d.taux);
    expect(vu.achats.every((a) => a.avance)).toBe(true);
    expect(vu.achats.map((a) => a.id)).toContain('note');
    for (const liste of ['factures', 'devis', 'clients', 'produits', 'immos', 'documents'] as const)
      expect(vu[liste], liste).toEqual([]);
    expect(vu.cfg.soldeBanque).toBeUndefined();
  });

  it('le profil Paie écrit les bulletins et les notes de frais, pas les autres achats', () => {
    const avance = { genre: 'autre', id: '', nom: 'Dupont' } as const;
    const permis = [
      ajouter('paie', {}),
      modifier('salaries', 'x', {}),
      regler('taux', {}),
      ajouter('achats', { avance }),
      modifier('pieces', 'p', { achatId: 'note' }),
    ];
    for (const m of permis) expect(refusModification(paie.droits, m), JSON.stringify(m)).toBeNull();
    const refuses = [
      ajouter('achats', {}),
      modifier('achats', 'x', { avance: undefined }),
      modifier('pieces', 'p', { status: 'lue' }),
      ajouter('factures', {}),
      modifier('banque', 'b', {}),
      regler('societe', { nom: 'Autre' }),
    ];
    for (const m of refuses)
      expect(refusModification(paie.droits, m), JSON.stringify(m)).not.toBeNull();
    // la saisie et la révision
    expect(refusModification(saisie.droits, ajouter('achats', {}))).toBeNull();
    expect(refusModification(saisie.droits, ajouter('paie', {}))).toBe(REFUS_DROITS.paie);
    expect(refusModification(revision.droits, ajouter('paie', {}))).toBeNull();
  });

  it('un sous-compte ne dépasse jamais ce que son client ouvre lui-même', () => {
    for (const { droits: plafond } of Object.values(PROFILS_CLIENT))
      for (const { droits } of Object.values(profilsSousCompte(plafond)))
        for (const r of RUBRIQUES)
          expect(permet(plafond, r, droits[r]), `${r} ${droits[r]}`).toBe(true);
    const { associe, assistante, vendeur } = profilsSousCompte(null);
    expect(associe.droits).toEqual({
      ...Object.fromEntries(RUBRIQUES.map((r) => [r, 'voir'])),
      bulletins: 'rien',
    });
    expect(assistante.droits).toEqual(avec({ ventes: 'faire', justificatifs: 'faire' }));
    expect(vendeur.droits).toEqual(avec({ ventes: 'faire' }));
    expect(profilParmi(profilsSousCompte(null), vendeur.droits)).toBe('vendeur');
    expect(plafonner(revision.droits, MAXIMUM_CLIENT).bulletins).toBe('voir');
  });
});
