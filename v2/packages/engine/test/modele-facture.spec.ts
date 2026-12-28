import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import {
  type Devis,
  type Dossier,
  EXEMPLES_MODELE,
  type Facture,
  LOGO_COTE_MAX,
  type ModeleEnregistre,
  type SaisieVente,
  autreModele,
  avertissementMention,
  completerModele,
  contraste,
  dessinerFacture,
  documentApercu,
  devisToFacture,
  dossierVide,
  encreModele,
  encreSur,
  enregistrerClient,
  enregistrerModele,
  enregistrerVente,
  facturePdf,
  garderClassique,
  lireLogo,
  messagesModele,
  modeleAChoisir,
  modeleActif,
  prendreModele,
  refusModele,
  refusModeles,
  remplirClient,
  rvb,
  suivreExemple,
} from '../src';
import { appliquer } from './appliquer';
import { fabrique } from './v1/pdf';

// société, client et montants inventés
const CFG = {
  nom: 'Atelier Exemple',
  forme: 'SAS',
  siret: '00000001800012',
  iban: 'FR76 0000 0000 0000 0000 0000 000',
};
const FACTURE: Facture = {
  id: 'f1',
  numero: 'F-2026-0001',
  client: 'Menuiserie Exemple',
  clientAdr: '4 place du Test\n00200 Bourg-Essai',
  date: '2026-03-12',
  echeance: '2026-04-11',
  taux: 20,
  lignes: [
    { desc: 'Vanne essai', qte: 3, pu: 33.33 },
    { desc: 'Pose', qte: 1.5, pu: 40 },
  ],
};
const dossier = (o: Partial<Dossier> = {}): Dossier => ({ ...dossierVide(), cfg: CFG, ...o });

/** Un PNG transparent d'un point. */
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
);

/** Tous les textes écrits dans le PDF, dans l'ordre, et le nombre de pages. */
function lire(journal: readonly string[]): { textes: string[]; pages: number; images: number } {
  const appels = journal.map((l) => JSON.parse(l) as [string, unknown[]]);
  return {
    textes: appels.filter(([n]) => n === 'text').flatMap(([, a]) => a[0] as string | string[]),
    pages: 1 + appels.filter(([n]) => n === 'addPage').length,
    images: appels.filter(([n]) => n === 'addImage').length,
  };
}
function dessiner(
  m: ModeleEnregistre,
  f: Facture | Devis = FACTURE,
  o: { isDev?: boolean; cfg?: object; logo?: Uint8Array } = {},
) {
  const journal: string[] = [];
  const r = dessinerFacture(fabrique(journal), {
    cfg: o.cfg ?? CFG,
    modele: completerModele(m),
    f,
    isDev: o.isDev,
    logo: o.logo ? lireLogo(o.logo) : null,
  });
  return { ...lire(journal), zones: r.zones, nom: r.nom, tout: lire(journal).textes.join('\n') };
}

const SAISIE: SaisieVente = {
  client: 'Menuiserie Exemple',
  clientAdr: '',
  clientTva: '',
  clientSiret: '',
  date: '2026-03-12',
  fin: '2026-04-11',
  taux: 20,
  lignes: [{ desc: 'Vanne essai', qte: 1, pu: 10, pid: null }],
};
const creer = (d: Dossier, o: Partial<SaisieVente> = {}, genre?: 'devis'): Dossier => {
  const r = enregistrerVente(d, null, { ...SAISIE, ...o }, genre);
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};
const modeler = (d: Dossier, m: ModeleEnregistre): Dossier => {
  const r = enregistrerModele(d, m);
  if (!r.ok) throw new Error(r.message);
  return appliquer(d, r.modifications);
};

describe('le modèle de facture', () => {
  it('sans modèle, la facture reste exactement celle d’avant', () => {
    const [avant, apres]: [string[], string[]] = [[], []];
    facturePdf(fabrique(avant), dossier(), FACTURE);
    // un modèle existe, mais cette facture a été faite avant lui
    const d = modeler(dossier({ factures: [FACTURE] }), { couleur: '#123456' });
    facturePdf(fabrique(apres), d, d.factures[0] as Facture);
    expect(apres).toEqual(avant);
  });

  it('une nouvelle facture prend le modèle, les anciennes gardent le leur', () => {
    let d = modeler(dossier(), { couleur: '#111111' });
    expect(d.modeles).toEqual({ actif: 'm1', versions: [{ couleur: '#111111', cle: 'm1' }] });
    // tant qu'aucun document ne la suit, la version est corrigée sur place
    d = modeler(d, { couleur: '#222222' });
    expect(d.modeles.versions).toEqual([{ couleur: '#222222', cle: 'm1' }]);
    d = creer(d);
    expect(d.factures[0]?.modele).toBe('m1');
    d = modeler(d, { couleur: '#333333' });
    expect(d.modeles.actif).toBe('m2');
    expect(d.modeles.versions?.map((v) => [v.cle, v.couleur])).toEqual([
      ['m1', '#222222'],
      ['m2', '#333333'],
    ]);
    // une version que plus personne ne suit s'en va
    d = modeler({ ...d, factures: [] }, { couleur: '#444444' });
    expect(d.modeles.versions).toEqual([{ couleur: '#444444', cle: 'm2' }]);
  });

  it('modifier une facture garde son modèle, sauf si on demande le nouveau', () => {
    let d = creer(modeler(dossier(), { couleur: '#111111' }));
    d = modeler(d, { couleur: '#222222' });
    const f = d.factures[0] as Facture;
    expect(autreModele(d, f)).toBe(true);
    const reprendre = (nouveauModele: boolean): string | undefined => {
      const r = enregistrerVente(d, f, { ...SAISIE, nouveauModele });
      return r.ok ? appliquer(d, r.modifications).factures[0]?.modele : r.message;
    };
    expect(reprendre(false)).toBe('m1');
    expect(reprendre(true)).toBe('m2');
    const apres = appliquer(d, [prendreModele(d, 'factures', f.id)]);
    expect(apres.factures[0]?.modele).toBe('m2');
    expect(autreModele(apres, apres.factures[0] as Facture)).toBe(false);
    // une facture importée montre son fichier, jamais un modèle
    expect(autreModele(d, { ...f, fichier: { id: 'x' } })).toBe(false);
  });

  it('un devis suit le modèle, et sa facture prend celui du jour', () => {
    let d = creer(modeler(dossier(), {}), { clientGenre: 'particulier' }, 'devis');
    const dv = d.devis[0] as Devis;
    expect([dv.modele, dv.clientGenre]).toEqual(['m1', 'particulier']);
    d = modeler(d, { couleur: '#222222' });
    d = appliquer(d, devisToFacture(d, dv, '2026-03-20').modifications);
    expect(d.devis[0]?.modele).toBe('m1');
    expect(d.factures[0]).toMatchObject({ modele: 'm2', clientGenre: 'particulier' });
  });

  it('garder la présentation actuelle est un choix, qu’on peut changer', () => {
    let d = dossier();
    expect(modeleAChoisir(d)).toBe(true);
    const r = garderClassique(d);
    expect(r).toMatchObject({ ok: true, message: messagesModele.garde });
    d = appliquer(d, r.ok ? r.modifications : []);
    expect([modeleAChoisir(d), modeleActif(d)]).toEqual([false, null]);
    expect(creer(d).factures[0]).not.toHaveProperty('modele');
    expect(modeleActif(modeler(d, {}))?.cle).toBe('m1');
  });

  it('refuse un réglage impossible, sans se fier à l’écran', () => {
    expect(refusModele({ couleur: '#12345' })).toMatch(/couleur/);
    expect(refusModele({ couleur: 'red;}' })).toMatch(/couleur/);
    expect(refusModele({ police: 'comic' })).toMatch(/n’existe pas/);
    expect(refusModele({ logoLargeur: 500 })).toMatch(/entre 15 et 80 mm/);
    expect(refusModele({ titres: { qte: ' ' } })).toMatch(/Donne un titre à la colonne « Qté »/);
    expect(refusModele({ titres: { pu: 'x'.repeat(25) } })).toMatch(/trop long/);
    expect(refusModele({ penalites: { texte: 'x'.repeat(601) } })).toMatch(/Pénalités de retard/);
    expect(refusModeles({ actif: 'm1', versions: [{ cle: 'm1', couleur: '#ffffff' }] })).toBeNull();
    expect(refusModeles({ versions: [{ cle: '../x' }] })).toMatch(/version/);
    expect(refusModeles({ versions: 'x' })).toMatch(/versions/);
    expect(refusModeles({ versions: [null] })).toMatch(/non valable/);
    for (const e of EXEMPLES_MODELE) expect(refusModele(e.style), e.nom).toBeNull();
  });
});

describe('la facture dessinée avec un modèle', () => {
  it('porte les mêmes montants que la présentation d’origine', () => {
    const { tout, nom, pages } = dessiner({});
    // 3 × 33,33 + 1,5 × 40 = 159,99 ; TVA 32,00 ; TTC 191,99
    for (const t of ['99,99 €', '60,00 €', '159,99 €', '32,00 €', '191,99 €', 'TVA 20 %'])
      expect(tout).toContain(t);
    for (const t of ['FACTURE', 'N° F-2026-0001', 'Date : 12/03/2026', 'Échéance : 11/04/2026'])
      expect(tout).toContain(t);
    expect([nom, pages]).toEqual(['Facture F-2026-0001.pdf', 1]);
  });

  it('active ou non chaque phrase, selon le client', () => {
    const pro = dessiner({ conditions: { actif: true, texte: 'Payable sous 15 jours.' } });
    for (const t of ['Payable sous 15 jours.', 'IBAN FR76', 'pénalités', "Pas d'escompte"])
      expect(pro.tout).toContain(t);
    expect(pro.tout).not.toContain('Merci');
    const particulier: Facture = { ...FACTURE, clientGenre: 'particulier' };
    const chez = dessiner(
      { conditions: { actif: true, texte: 'Payable sous 15 jours.' } },
      particulier,
    );
    expect(chez.tout).toContain('Payable sous 15 jours.');
    expect(chez.tout).not.toMatch(/pénalités|escompte/);
    // chaque phrase obéit à son bouton, y compris pour les particuliers
    expect(dessiner({ penalites: { actif: false }, iban: { actif: false } }).tout).not.toMatch(
      /pénalités|IBAN/,
    );
    expect(dessiner({ penalites: { particuliers: true } }, particulier).tout).toContain(
      'pénalités',
    );
  });

  it('sans modèle non plus, un particulier ne voit pas les pénalités', () => {
    const textes = (f: Facture): string => {
      const journal: string[] = [];
      facturePdf(fabrique(journal), dossier(), f);
      return lire(journal).textes.join('\n');
    };
    expect(textes(FACTURE)).toContain('pénalités');
    expect(textes({ ...FACTURE, clientGenre: 'particulier' })).not.toContain('pénalités');
  });

  it('un devis a sa validité et sa signature, mais ni échéance ni pénalités', () => {
    const { tout, nom } = dessiner(
      {},
      { id: 'd', numero: 'D-2026-0001', validite: '2026-04-11', taux: 20, lignes: FACTURE.lignes },
      { isDev: true },
    );
    for (const t of ['DEVIS', "Valable jusqu'au 11/04/2026", 'Bon pour accord'])
      expect(tout).toContain(t);
    expect(tout).not.toMatch(/Échéance|pénalités|escompte/);
    expect(nom).toBe('Devis D-2026-0001.pdf');
  });

  it('l’exonération de TVA reste écrite, quoi qu’on désactive', () => {
    const rien = { actif: false };
    const { tout } = dessiner(
      { penalites: rien, escompte: rien, iban: rien },
      { ...FACTURE, taux: 0 },
    );
    expect(tout).toContain('Exonération de TVA, article 262 I du CGI');
    expect(tout).toContain('Atelier Exemple · SAS · SIRET 00000001800012');
  });

  it('une longue facture se suit d’une page à l’autre, sans rien perdre ni recouvrir', () => {
    const lignes = Array.from({ length: 90 }, (_, i) => ({
      desc: `Article ${i + 1} ` + 'détail '.repeat(i % 4 ? 2 : 30),
      qte: 1,
      pu: 1,
    }));
    for (const e of EXEMPLES_MODELE) {
      const journal: string[] = [];
      const r = dessinerFacture(fabrique(journal), {
        cfg: CFG,
        modele: completerModele({ ...e.style, colonneTva: true }),
        f: { ...FACTURE, lignes },
      });
      const { textes, pages } = lire(journal);
      expect(pages, e.nom).toBeGreaterThan(3);
      for (let i = 1; i <= 90; i++)
        expect(
          textes.some((t) => t.startsWith(`Article ${i} `)),
          `${e.nom} ${i}`,
        ).toBe(true);
      expect(textes.filter((t) => t === 'Désignation')).toHaveLength(
        r.zones.filter((z) => z.zone === 'tableau').length,
      );
      expect(textes).toContain(`Page ${pages}/${pages}`);
      // rien ne sort de la page, et deux zones ne se recouvrent pas
      for (const z of r.zones) {
        expect(z.y + z.h, `${e.nom} ${z.zone}`).toBeLessThanOrEqual(287);
        for (const autre of r.zones) {
          if (z === autre || z.page !== autre.page) continue;
          const separees =
            z.x + z.l <= autre.x + 2 ||
            autre.x + autre.l <= z.x + 2 ||
            z.y + z.h <= autre.y + 1.5 ||
            autre.y + autre.h <= z.y + 1.5;
          expect(separees, `${e.nom} : ${z.zone} et ${autre.zone}`).toBe(true);
        }
      }
    }
  });

  it('le logo va où on l’a mis, et une image abîmée n’empêche rien', () => {
    const m = { logo: { id: 'x' }, logoLargeur: 30 };
    const place = (logoPlace: string): number =>
      dessiner({ ...m, logoPlace }, FACTURE, { logo: PNG }).zones.find((z) => z.zone === 'logo')
        ?.x as number;
    expect([place('gauche'), place('centre'), place('droite')]).toEqual([15, 90, 165]);
    // sans logo choisi dans le modèle, l'image n'est pas dessinée
    expect(dessiner({}, FACTURE, { logo: PNG }).images).toBe(0);
    const abime = PNG.slice(0, 40);
    const r = dessinerFacture((o) => new jsPDF(o), {
      cfg: CFG,
      modele: completerModele(m),
      f: FACTURE,
      logo: lireLogo(abime),
    });
    expect(r.ok).toBe(true);
    expect(r.zones.some((z) => z.zone === 'totaux')).toBe(true);
  });

  it('un caractère que la police ne connaît pas ne casse rien', () => {
    const { tout } = dessiner(
      { message: { actif: true, texte: 'Merci 🙏 et à bientôt → demain' } },
      { ...FACTURE, client: 'Łódź SARL' },
    );
    expect(tout).toContain('Merci ? et à bientôt -> demain');
  });
});

describe('les phrases et les couleurs', () => {
  it('signale en rouge une mention obligatoire désactivée', () => {
    const m = completerModele();
    expect(avertissementMention('penalites', m.penalites, CFG)).toBe('');
    expect(avertissementMention('penalites', { ...m.penalites, actif: false }, CFG)).toMatch(
      /L441-9/,
    );
    expect(avertissementMention('escompte', { actif: true, texte: ' ' }, CFG)).toMatch(/L441-9/);
    expect(avertissementMention('message', { actif: false }, CFG)).toBe('');
    expect(avertissementMention('iban', m.iban, {})).toMatch(/Société › Infos/);
    expect(m.penalites.particuliers).toBe(false);
  });

  it('le texte reste lisible sur n’importe quelle couleur', () => {
    for (const hex of ['#ffffff', '#b8f5d0', '#ffd43b', '#1f4e79', '#000000', '#777777']) {
      const c = rvb(hex);
      expect(contraste(encreSur(c), c), hex).toBeGreaterThanOrEqual(4.5);
      expect(contraste(encreModele(c), [255, 255, 255]), hex).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('un exemple change le style sans toucher au logo ni aux phrases', () => {
    const m = completerModele({
      logo: { id: 'x' },
      titres: { pu: 'Prix' },
      message: { actif: true, texte: 'À bientôt' },
    });
    const [, bandeau] = EXEMPLES_MODELE;
    if (!bandeau) throw new Error('exemple absent');
    expect(suivreExemple(m, bandeau)).toMatchObject({
      entete: 'bandeau',
      logo: { id: 'x' },
      titres: { pu: 'Prix', qte: 'Qté' },
      message: { actif: true, texte: 'À bientôt' },
    });
  });

  it('un logo est reconnu à son contenu et limité en taille', () => {
    expect(lireLogo(PNG)).toMatchObject({ format: 'PNG', largeur: 1, hauteur: 1 });
    expect(lireLogo(new TextEncoder().encode('<svg onload="x"/>'))).toBeNull();
    expect(lireLogo(new Uint8Array())).toBeNull();
    const geant = PNG.slice();
    new DataView(geant.buffer).setUint32(16, LOGO_COTE_MAX + 1);
    expect(lireLogo(geant)).toBeNull();
    // un JPEG de 3 × 2 points : ses dimensions sont dans le bloc SOF0
    const jpeg = [
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 17, 0,
    ];
    expect(lireLogo(new Uint8Array(jpeg))).toMatchObject({
      format: 'JPEG',
      largeur: 3,
      hauteur: 2,
    });
  });
});

describe('professionnel ou particulier', () => {
  it('se retient sur la fiche du client et revient sur la facture suivante', () => {
    const d = creer(dossier(), { client: 'Camille Essai', clientGenre: 'particulier' });
    expect(d.factures[0]?.clientGenre).toBe('particulier');
    expect(d.clients[0]?.genre).toBe('particulier');
    const vide = { client: 'camille essai', clientAdr: '', clientTva: '', clientSiret: '' };
    expect(remplirClient(d, vide, false)?.clientGenre).toBe('particulier');
    const r = enregistrerClient(d.clients[0], {
      nom: 'Camille Essai',
      siret: '',
      tva: '',
      email: '',
      tel: '',
      adresse: '',
      genre: 'pro',
    });
    expect(appliquer(d, r.ok ? r.modifications : []).clients[0]?.genre).toBe('pro');
  });

  it('montre la dernière facture faite ici, sinon un exemple', () => {
    const vide = documentApercu(dossier(), false, '2026-05-02');
    expect(vide).toMatchObject({ client: 'Client exemple', echeance: '2026-06-01' });
    expect(documentApercu(dossier(), true, '2026-05-02')).toMatchObject({
      numero: 'D-2026-0001',
      validite: '2026-06-01',
    });
    const importee = { ...FACTURE, id: 'f3', date: '2026-04-30', fichier: { id: 'x', name: 'x' } };
    const recente = { ...FACTURE, id: 'f2', date: '2026-04-01' };
    const d = dossier({ factures: [FACTURE, importee, recente] as Facture[] });
    expect(documentApercu(d, false, '2026-05-02').id).toBe('f2');
  });
});
