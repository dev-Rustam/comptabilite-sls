import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUCUN_DOCUMENT,
  DOCUMENTS_A_JOUR,
  DOC_CAT,
  SHORT,
  TITRE_ALERTES_DOCUMENTS,
  aideDocument,
  alertesDocuments,
  apresDepot,
  apresLectureIa,
  apresRelecture,
  creerAchatDePiece,
  docCompteur,
  ecranPieces,
  enregistrerDocument,
  enregistrerPiece,
  eur,
  ficheDocument,
  finProposee,
  frDate,
  messagesDepot,
  messagesDocument,
  nouvellePiece,
  num,
  paiementsProposes,
  phraseLecture,
  rappelSansTexte,
  rattacherPiece,
  remplacer,
  retirerPiece,
  supprimerDocument,
  textesPieces,
  type Dossier,
  type LecturePiece,
  type OuvertureDocument,
  type Piece,
  type SaisiePiece,
} from '../../src';
import { chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, hasard, jeuComplet } from './jeux';
import { enV1, laisserFinir, suivreMessages } from './modifs';

const AUJOURDHUI = '2026-06-15';

describe('documents : alertes et formulaire, v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
    v1.executer(`assets = { upload: async (f) => ({ id: 'f'.repeat(32) }) };
      globalThis.__lireDoc = () => { const $ = (q) => document.querySelector(q); return {
        titre: [...document.querySelectorAll('h2')].pop().textContent, type: $('#d_t').value, nom: $('#d_n').value,
        dateDoc: $('#d_d').value, expire: $('#d_e').value, note: $('#d_no').value, avecFichier: !!$('#d_f'), supprimable: !!$('#d_del'), aide: $('#d_h').textContent }; }`);
  });
  afterAll(() => v1?.fermer());

  const json = <T>(code: string): T => JSON.parse(v1.executer(code) as string) as T;

  it.each([1, 2, 3, 4])('encadré « À mettre à jour » et compteur, jeu complet n° %i', (graine) => {
    const d = copieJson(jeuComplet(graine));
    for (const docs of [d.documents, d.documents.slice(0, 2), []]) {
      const dd: Dossier = { ...d, documents: docs };
      v1.definir({ ...dd, Y: 2026, Q: 0 });
      v1.executer('renderDocs()');
      const A = alertesDocuments(dd, AUJOURDHUI);
      if (A.length) {
        expect(v1.lire('document.querySelector("#docAlert h3").textContent')).toBe(
          TITRE_ALERTES_DOCUMENTS,
        );
        expect(
          json<[string, string, string | null, string | null][]>(
            `JSON.stringify([...document.querySelectorAll('#docAlert li')].map((li) => [li.textContent, li.querySelector('b') ? li.querySelector('b').textContent : '', li.querySelector('a').dataset.dnew || null, li.querySelector('a').dataset.dadd || null]))`,
          ),
        ).toEqual(
          A.map((a) => [
            a.gras + a.texte + a.action,
            a.gras,
            'remplace' in a ? a.remplace : null,
            'type' in a ? a.type : null,
          ]),
        );
      } else {
        expect(v1.lire('document.querySelector("#docAlert").textContent')).toBe(DOCUMENTS_A_JOUR);
      }
      expect(v1.lire('document.querySelector("#docCount").textContent')).toBe(docCompteur(dd));
      if (!docs.length) {
        expect(v1.lire('document.querySelector("#docList .empty").textContent')).toBe(
          AUCUN_DOCUMENT.titre + AUCUN_DOCUMENT.texte,
        );
      }
    }
  });

  it.each([1, 2, 3, 4])(
    'formulaire d’un document : ouverture, date de fin proposée, enregistrement, jeu complet n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 1700);
      v1.definir({ ...d, Y: 2026, Q: 0 });
      const types = DOC_CAT.flatMap(([, , L]) => L.map(([k]) => k));
      const cas = new Set<string>();
      for (let i = 0; i < 36; i++) {
        const genre = h.choix(['neuf', 'type', 'version', 'modif']);
        const doc = d.documents.length ? h.choix(d.documents) : null;
        if ((genre === 'version' || genre === 'modif') && !doc) continue;
        const o: OuvertureDocument =
          genre === 'type'
            ? { type: h.choix(types) }
            : genre === 'version'
              ? { remplace: doc?.id }
              : genre === 'modif'
                ? { modifie: doc?.id }
                : {};
        const s = {
          type: h.choix([null, ...types]),
          dateDoc: h.choix([null, '', '2026-01-31', '2025-08-30']),
          nom: h.choix([null, ' Attestation inventée ']),
          expire: h.choix([null, '', '2027-12-31']),
          note: h.choix(['', ' à renouveler ']),
          fichier: h.chance(0.85),
        };
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ o, s });
        type Vu = ReturnType<typeof ficheDocument>;
        const vu = json<{
          depart: Vu;
          groupes: [string, [string, string][]][];
          apresType: Vu;
          apresDate: Vu;
          avantEnvoi: Vu;
          maintenant: string;
        }>(
          `{ const { o, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          const changer = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
          docForm({ type: o.type, replace: o.remplace, edit: o.modifie });
          const depart = __lireDoc();
          const groupes = [...$('#d_t').querySelectorAll('optgroup')].map((g) => [g.label, [...g.querySelectorAll('option')].map((x) => [x.value, x.textContent])]);
          if (s.type) changer($('#d_t'), s.type);
          const apresType = __lireDoc();
          if (s.dateDoc !== null) changer($('#d_d'), s.dateDoc);
          const apresDate = __lireDoc();
          if (s.nom !== null) $('#d_n').value = s.nom;
          if (s.expire !== null) $('#d_e').value = s.expire;
          $('#d_no').value = s.note;
          if ($('#d_f') && s.fichier) Object.defineProperty($('#d_f'), 'files', { value: [new File(['contenu'], 'piece inventee.pdf', { type: 'application/pdf' })] });
          const avantEnvoi = __lireDoc();
          const maintenant = new Date().toISOString();
          $('#fDoc').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ depart, groupes, apresType, apresDate, avantEnvoi, maintenant }); }`,
        );
        await laisserFinir();
        await laisserFinir();
        const F = ficheDocument(d, o, AUJOURDHUI);
        const { nomSuitLeType, ...visible } = F;
        expect(visible, JSON.stringify(o)).toEqual(vu.depart);
        expect(DOC_CAT.map(([, lab, L]) => [lab, L.map(([k, l]) => [k, l])])).toEqual(vu.groupes);
        // changer le type : le nom suit (document neuf), la date de fin est proposée (sauf modification)
        if (s.type) {
          expect(vu.apresType.aide).toBe(aideDocument(s.type, true));
          expect(vu.apresType.expire).toBe(
            F.avecFichier ? finProposee(s.type, F.dateDoc) : F.expire,
          );
          if (nomSuitLeType)
            expect(vu.apresType.nom).toBe(
              DOC_CAT.flatMap(([, , L]) => L).find(([k]) => k === s.type)?.[1],
            );
          else expect(vu.apresType.nom).toBe(F.nom);
        }
        if (s.dateDoc !== null) {
          expect(vu.apresDate.aide).toBe(aideDocument(vu.apresDate.type, true));
          expect(vu.apresDate.expire).toBe(
            F.avecFichier ? finProposee(vu.apresDate.type, s.dateDoc) : F.expire,
          );
        }
        const saisie = {
          type: vu.avantEnvoi.type,
          nom: vu.avantEnvoi.nom,
          dateDoc: vu.avantEnvoi.dateDoc,
          expire: vu.avantEnvoi.expire,
          note: vu.avantEnvoi.note,
        };
        const fichier =
          F.avecFichier && s.fichier
            ? { id: 'f'.repeat(32), name: 'piece inventee.pdf', type: 'application/pdf', size: 7 }
            : null;
        const R = enregistrerDocument(d, o, saisie, fichier, vu.maintenant, AUJOURDHUI);
        expect(R.ok ? enV1(R.modifications) : [], JSON.stringify({ o, s })).toEqual(v1.ecritures());
        expect(R.message ? [R.message] : []).toEqual(messages());
        cas.add(genre + (R.ok ? '' : ' refusé'));
      }
      expect(cas.size).toBeGreaterThanOrEqual(5);
      expect([...cas].some((c) => c.endsWith('refusé'))).toBe(true);

      // suppression depuis la fiche (sans confirmation, comme en v1)
      const doc = d.documents[0];
      if (doc) {
        v1.fenetre.__id = doc.id;
        v1.executer('docForm({ edit: __id }); document.querySelector("#d_del").click()');
        await laisserFinir();
        const R = supprimerDocument(doc);
        expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
        expect([messagesDocument.supprime]).toEqual(messages());
      }
    },
  );
});

describe('justificatifs : écran, correction et actions, v2 identique à la v1', () => {
  let v1: V1;
  let messages: () => string[];
  beforeAll(() => {
    v1 = chargerV1(AUJOURDHUI);
    messages = suivreMessages(v1);
    v1.executer(`assets = { upload: async (f) => ({ id: 'e'.repeat(32) }) };
      globalThis.__clic = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true }));
      globalThis.__lirePiece = () => { const $ = (q) => document.querySelector(q); return {
        fournisseur: $('#q_f').value, numero: $('#q_n').value, date: $('#q_d').value, categorie: $('#q_c').value, ht: $('#q_h').value, tva: $('#q_t').value,
        ttc: $('#q_ttc').value, sens: $('#q_s').value, dateVue: $('#q_fd').value,
        propositions: [...document.querySelectorAll('#q_sug tbody tr')].map((tr) => ({ id: tr.querySelector('[data-pick2]').dataset.pick2, cases: [...tr.cells].slice(0, 3).map((td) => td.textContent), choisi: !!tr.getAttribute('style'), principal: !tr.querySelector('button').classList.contains('g') })),
        vide: $('#q_sug p') ? $('#q_sug p').textContent : null }; }`);
  });
  afterAll(() => v1?.fermer());

  const json = <T>(code: string): T => JSON.parse(v1.executer(code) as string) as T;

  it.each([1, 2, 3, 4, 5])(
    'ce qui manque, ce qui ne concorde pas et les documents déposés, jeu complet n° %i',
    (graine) => {
      const d = copieJson(jeuComplet(graine));
      const etats = new Set<string>();
      for (const Y of [2025, 2026, 2027]) {
        v1.definir({ ...d, Y, Q: 0 });
        v1.executer('renderPieces()');
        const E = ecranPieces(d, Y, AUJOURDHUI);
        expect(E.pct + ' %').toBe(v1.lire('document.querySelector("#pcNum").textContent'));
        expect(E.resume).toBe(v1.lire('document.querySelector("#pcSub").textContent'));
        expect(E.pct + '%').toBe(v1.lire('document.querySelector("#pcBar").style.width'));
        expect(
          json<[string, string][]>(
            `JSON.stringify([...document.querySelectorAll('#pcChecks li')].map((li) => [li.className, li.textContent]))`,
          ),
        ).toEqual(
          E.controles.length
            ? E.controles.map((c) => [c.lvl === 'bad' ? 'bad' : '', c.txt])
            : [['', textesPieces.toutConcorde]],
        );
        // dépenses sans facture
        if (E.manquantes.length) {
          expect(
            json<{ id: string; cases: string[] }[]>(
              `JSON.stringify([...document.querySelectorAll('#pcMiss tbody tr')].map((tr) => ({ id: tr.querySelector('[data-jb]').dataset.jb, cases: [...tr.cells].map((td) => td.textContent) })))`,
            ),
          ).toEqual(
            E.manquantes.map(({ b, classement }) => ({
              id: b.id,
              cases: [
                frDate(b.date),
                String(b.libelle) + (classement ? ' ' + classement : ''),
                eur(num(b.montant)),
                'Joindre la facture',
              ],
            })),
          );
        } else {
          expect(v1.lire('document.querySelector("#pcMiss .empty").textContent')).toBe(
            textesPieces.aucuneManquante.titre + textesPieces.aucuneManquante.texte,
          );
        }
        expect(v1.lire('!!document.querySelector("#pcMiss p.hint")')).toBe(E.manquantesCoupees);
        // documents déposés
        type Vue = {
          nom: string;
          lecture: string;
          fournisseur: string;
          date: string;
          ttc: string;
          tva: string;
          tags: [string, string][];
          options: [string, string][] | null;
          boutons: [string, string][];
        };
        const vues = json<Vue[]>(
          `JSON.stringify([...document.querySelectorAll('#pcList tbody tr')].map((tr) => { const c = tr.cells; const sel = c[5].querySelector('select'); return {
          nom: c[0].querySelector('a').textContent, lecture: c[0].querySelector('div') ? c[0].querySelector('div').textContent : '',
          fournisseur: c[1].textContent, date: c[2].textContent, ttc: c[3].textContent, tva: c[4].textContent,
          tags: [...c[5].querySelectorAll('span.tag')].map((e) => [e.className, e.textContent]),
          options: sel ? [...sel.options].map((x) => [x.value, x.textContent]) : null,
          boutons: [...c[6].querySelectorAll('button')].map((b) => [b.textContent, Object.keys(b.dataset)[0] + (b.classList.contains('g') ? '' : ' principal')]) }; }))`,
        );
        const classe = { ok: 'tag ok', alerte: 'tag no', neutre: 'tag' } as const;
        expect(vues).toEqual(
          E.pieces.map((l): Vue => ({
            nom: String(l.p.name ?? ''),
            lecture: l.lecture,
            fournisseur: l.etat ? l.etat.texte : l.fournisseur + l.numero,
            date: l.date,
            ttc: l.ttc,
            tva: l.tva,
            tags: [
              ...(l.etiquette
                ? [[classe[l.etiquette.niveau], l.etiquette.texte] as [string, string]]
                : []),
              ...(l.achatCree ? [['tag ok', 'Achat créé'] as [string, string]] : []),
            ],
            options: l.candidats.length
              ? [
                  ['', textesPieces.rattacherA],
                  ...l.candidats.map((c) => [c.id, c.texte] as [string, string]),
                ]
              : null,
            boutons: [
              [l.corriger, 'pedit' + (l.aSaisir ? ' principal' : '')],
              ...(l.creerAchat ? [["Créer l'achat", 'pach'] as [string, string]] : []),
              ...(l.relire ? [['Relire', 'pre'] as [string, string]] : []),
              ['Retirer', 'pdel'],
            ],
          })),
        );
        // couleur de l'état de lecture
        expect(
          json<string[]>(
            `JSON.stringify([...document.querySelectorAll('#pcList tbody tr')].map((tr) => { const t = tr.cells[1].querySelector('span.tag'); return t ? t.className : ''; }))`,
          ),
        ).toEqual(E.pieces.map((l) => (l.etat ? classe[l.etat.niveau] : '')));
        E.pieces.forEach((l) =>
          etats.add(
            (l.etat ? l.etat.texte.slice(0, 8) : 'lue') +
              '|' +
              (l.paiement ? 'payé' : l.candidats.length ? 'choix' : l.etiquette?.texte),
          ),
        );
      }
      expect(etats.size).toBeGreaterThan(3);
    },
  );

  it('phrase d’en-tête selon le mode de lecture', () => {
    const d = copieJson(jeuComplet(1));
    v1.definir({ ...d, Y: 2026, Q: 0 });
    for (const [serveur, ia, enCours] of [
      [false, false, 0],
      [true, false, 0],
      [true, true, 0],
      [true, true, 3],
      [false, true, 1],
    ] as [boolean, boolean, number][]) {
      v1.fenetre.__o = JSON.stringify({ serveur, ia, enCours });
      v1.executer(
        '{ const o = JSON.parse(__o); window.__VPS = o.serveur; IA.on = o.ia; reading = o.enCours; renderPieces(); }',
      );
      expect(phraseLecture({ serveur, ia, enCours })).toBe(
        v1.lire('document.querySelector("#pcStatus").textContent'),
      );
    }
    v1.executer('window.__VPS = false; IA.on = false; reading = 0;');
  });

  it('aucun document déposé, plus de 200 dépenses sans facture', () => {
    const d = copieJson(jeuComplet(2));
    const beaucoup: Dossier = {
      ...d,
      pieces: [],
      banque: Array.from({ length: 230 }, (_, i) => ({
        id: 'b' + String(i).padStart(4, '0'),
        date: '2026-03-' + String(1 + (i % 28)).padStart(2, '0'),
        libelle: 'CB FOURNISSEUR ' + i,
        montant: -(10 + i),
        lien: null,
      })),
    };
    v1.definir({ ...beaucoup, Y: 2026, Q: 0 });
    v1.executer('renderPieces()');
    const E = ecranPieces(beaucoup, 2026, AUJOURDHUI);
    expect(E.manquantes.length).toBe(200);
    expect(E.manquantesCoupees).toBe(true);
    expect(v1.lire('document.querySelector("#pcMiss p.hint").textContent')).toBe(
      textesPieces.coupees,
    );
    expect(v1.lire('document.querySelectorAll("#pcMiss tbody tr").length')).toBe(200);
    expect(v1.lire('document.querySelector("#pcList .empty").textContent')).toBe(
      textesPieces.aucunePiece.titre + textesPieces.aucunePiece.texte,
    );
    expect(E.manquantes[0]?.b.montant).toBe(-239);
  });

  it.each([1, 2, 3, 4])(
    'fenêtre de correction : paiements proposés et enregistrement, jeu complet n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 2100);
      v1.definir({ ...d, Y: 2026, Q: 0 });
      const issues = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const p = h.choix(d.pieces);
        const s = {
          dateVue: h.choix([null, '', '2026-03-15', p.date ?? '']),
          ttc: h.choix([null, '', '120,00', '59,9']),
          tva: h.choix([null, '', '20']),
          date: h.choix([null, '', '2026-04-02']),
          choisir: h.choix([null, null, 0, 1]),
          fournisseur: h.choix([null, ' Fournisseur Inventé ']),
          numero: h.choix([null, ' FA-77 ']),
          categorie: h.choix([null, '', SHORT[0] as string, SHORT[3] as string]),
          ht: h.choix([null, '', '100']),
          sens: h.choix([null, 'achat', 'vente', 'autre']),
        };
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ id: p.id, s });
        type Vu = {
          fournisseur: string;
          numero: string;
          date: string;
          categorie: string;
          ht: string;
          tva: string;
          ttc: string;
          sens: string;
          dateVue: string;
          propositions: { id: string; cases: string[]; choisi: boolean; principal: boolean }[];
          vide: string | null;
        };
        const vu = json<{
          rappel: string;
          depart: Vu;
          apresFiltres: Vu;
          choisi: string | null;
          apresChoix: Vu;
          avantEnvoi: Vu;
        }>(
          `{ const { id, s } = JSON.parse(__s); const $ = (q) => document.querySelector(q);
          const changer = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
          pieceForm(S.pieces.find((x) => x.id === id));
          const rappel = $('#fPc').parentElement.querySelector('p.hint').textContent;
          const depart = __lirePiece();
          if (s.ttc !== null) changer($('#q_ttc'), s.ttc);
          if (s.tva !== null) changer($('#q_t'), s.tva);
          if (s.date !== null) changer($('#q_d'), s.date);
          if (s.dateVue !== null) changer($('#q_fd'), s.dateVue);
          const apresFiltres = __lirePiece();
          let choisi = null;
          const boutons = [...document.querySelectorAll('#q_sug [data-pick2]')];
          if (s.choisir !== null && boutons[s.choisir]) { choisi = boutons[s.choisir].dataset.pick2; __clic(boutons[s.choisir]); }
          const apresChoix = __lirePiece();
          if (s.fournisseur !== null) $('#q_f').value = s.fournisseur;
          if (s.numero !== null) $('#q_n').value = s.numero;
          if (s.categorie !== null) $('#q_c').value = s.categorie;
          if (s.ht !== null) $('#q_h').value = s.ht;
          if (s.sens !== null) $('#q_s').value = s.sens;
          const avantEnvoi = __lirePiece();
          $('#fPc').dispatchEvent(new Event('submit', { cancelable: true }));
          JSON.stringify({ rappel, depart, apresFiltres, choisi, apresChoix, avantEnvoi }); }`,
        );
        await laisserFinir();
        await laisserFinir();
        expect('Ouvrir le document' + rappelSansTexte(p)).toBe(vu.rappel);
        // paiements proposés d'après ce qui est tapé et la date regardée
        const proposes = (v: Vu, choisi: string | null): Vu['propositions'] =>
          paiementsProposes(d, p, { ttc: v.ttc, tva: v.tva, date: v.date }, v.dateVue).map(
            ({ c, raison }, k) => ({
              id: c.b.id,
              cases: [frDate(c.b.date), String(c.b.libelle) + raison, eur(num(c.b.montant))],
              choisi: choisi === c.b.id,
              principal: k === 0,
            }),
          );
        expect(proposes(vu.depart, null), p.id).toEqual(vu.depart.propositions);
        expect(proposes(vu.apresFiltres, null), JSON.stringify(s)).toEqual(
          vu.apresFiltres.propositions,
        );
        expect(vu.apresFiltres.propositions.length ? null : textesPieces.aucunPaiement).toBe(
          vu.apresFiltres.vide,
        );
        if (vu.choisi)
          expect(proposes(vu.apresChoix, vu.choisi)).toEqual(vu.apresChoix.propositions);
        const saisie: SaisiePiece = {
          fournisseur: vu.avantEnvoi.fournisseur,
          numero: vu.avantEnvoi.numero,
          date: vu.avantEnvoi.date,
          categorie: vu.avantEnvoi.categorie,
          ht: vu.avantEnvoi.ht,
          tva: vu.avantEnvoi.tva,
          ttc: vu.avantEnvoi.ttc,
          sens: vu.avantEnvoi.sens,
        };
        const R = enregistrerPiece(d, p, saisie, vu.choisi);
        expect(R.ok && enV1(R.modifications), JSON.stringify(s)).toEqual(v1.ecritures());
        expect([...(vu.choisi ? [textesPieces.repris] : []), R.message]).toEqual(messages());
        issues.add(R.message.slice(0, 12));
      }
      expect(issues.size).toBeGreaterThanOrEqual(2);
    },
  );

  it.each([1, 2, 3])(
    'relire, rattacher, créer l’achat, retirer, jeu complet n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 2500);
      v1.definir({ ...d, Y: 2026, Q: 0 });
      v1.executer('renderPieces()');
      const E = ecranPieces(d, 2026, AUJOURDHUI);

      // relire : la nouvelle lecture est donnée par l'application
      const libres = d.banque.filter((b) => num(b.montant) < 0 && !b.justif);
      let rattaches = 0;
      for (const l of E.pieces.filter((x) => x.relire).slice(0, 14)) {
        const cible = h.choix(libres);
        const r: LecturePiece = h.choix<LecturePiece>([
          {
            status: 'lue',
            err: '',
            fournisseur: 'Fournisseur relu',
            date: cible.date,
            ttc: -num(cible.montant),
            tva: 0,
            ht: -num(cible.montant),
            texte: 'texte relu',
            montants: [-num(cible.montant)],
            par: 'OCR',
          },
          { status: 'a_saisir', err: 'Montant non trouvé', texte: '', montants: [] },
          {
            status: 'lue',
            err: '',
            fournisseur: 'Autre',
            date: '2031-01-01',
            ttc: 1.23,
            tva: 0,
            ht: 1.23,
            texte: 'x',
            montants: [1.23],
            iaPaiement: cible.id,
          },
          { status: 'erreur', err: 'Fichier illisible' },
        ]);
        v1.ecritures();
        messages();
        v1.fenetre.__r = JSON.stringify(r);
        v1.fenetre.__id = l.p.id;
        v1.executer(
          `readPiece = async () => JSON.parse(__r); __clic(document.querySelector('#pcList [data-pre="' + __id + '"]'));`,
        );
        await laisserFinir();
        await laisserFinir();
        const R = apresRelecture(d, l.p, r);
        expect(R.ok && enV1(R.modifications), l.p.id).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
        if (R.ok && R.modifications.length > 1) rattaches++;
      }
      expect(rattaches).toBeGreaterThan(0);

      // rattacher au paiement choisi dans la liste
      v1.definir({ ...d, Y: 2026, Q: 0 });
      v1.executer('renderPieces()');
      for (const l of E.pieces.filter((x) => x.candidats.length).slice(0, 6)) {
        const c = h.choix(l.candidats);
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ id: l.p.id, b: c.id });
        v1.executer(
          `{ const { id, b } = JSON.parse(__s); const sel = document.querySelector('#pcList [data-pb="' + id + '"]'); sel.value = b; sel.dispatchEvent(new window.Event('change', { bubbles: true })); }`,
        );
        await laisserFinir();
        const b = d.banque.find((x) => x.id === c.id);
        expect(b).toBeDefined();
        if (!b) continue;
        // la v1 modifie sa fiche en mémoire : on repart d'une copie
        const R = rattacherPiece(copieJson(l.p), b);
        expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
      }

      // créer l'achat
      v1.definir({ ...d, Y: 2026, Q: 0 });
      v1.executer('renderPieces()');
      for (const l of E.pieces.filter((x) => x.creerAchat).slice(0, 6)) {
        v1.ecritures();
        messages();
        v1.fenetre.__id = l.p.id;
        v1.executer(`__clic(document.querySelector('#pcList [data-pach="' + __id + '"]'))`);
        await laisserFinir();
        const R = creerAchatDePiece(d, l.p, AUJOURDHUI);
        expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
      }

      // retirer : confirmation, puis le paiement redevient sans facture
      v1.definir({ ...d, Y: 2026, Q: 0 });
      v1.executer('renderPieces()');
      let liberes = 0;
      for (const l of E.pieces.slice(0, 12)) {
        v1.ecritures();
        messages();
        v1.fenetre.__id = l.p.id;
        const bouton = v1.executer(
          `{ const b = document.querySelector('#pcList [data-pdel="' + __id + '"]'); __clic(b); const t = b.textContent; __clic(b); t; }`,
        );
        await laisserFinir();
        expect(bouton).toBe(textesPieces.confirmer);
        const R = retirerPiece(d, l.p);
        expect(R.ok && enV1(R.modifications)).toEqual(v1.ecritures());
        expect([R.message]).toEqual(messages());
        if (R.ok && R.modifications.length > 1) liberes++;
      }
      expect(liberes).toBeGreaterThanOrEqual(0);
    },
  );

  it.each([1, 2])(
    'dépôt de justificatifs : lecture puis rattachement, jeu complet n° %i',
    async (graine) => {
      const d = copieJson(jeuComplet(graine));
      const h = hasard(graine + 2900);
      const libres = d.banque.filter((b) => num(b.montant) < 0 && !b.justif);
      for (let tour = 0; tour < 8; tour++) {
        v1.definir({ ...d, Y: 2026, Q: 0 });
        const cible = h.choix(libres);
        const bankId = h.chance(0.3) ? h.choix(libres).id : null;
        const r: LecturePiece = h.choix<LecturePiece>([
          {
            status: 'lue',
            err: '',
            fournisseur: 'Fournisseur lu',
            date: cible.date,
            ttc: -num(cible.montant),
            tva: 0,
            ht: -num(cible.montant),
            texte: 'texte lu',
            montants: [-num(cible.montant)],
            par: 'texte du PDF',
          },
          { status: 'a_saisir', err: 'Montant non trouvé', texte: '', montants: [] },
          {
            status: 'lue',
            err: '',
            fournisseur: 'Autre',
            date: '2031-01-01',
            ttc: 1.23,
            tva: 0,
            ht: 1.23,
            texte: 'x',
            montants: [1.23],
            iaPaiement: cible.id,
          },
        ]);
        const fichier = h.choix([
          { nom: 'facture inventee.pdf', type: 'application/pdf' },
          { nom: 'e-facture.xml', type: '' },
          { nom: 'photo.jpg', type: 'image/jpeg' },
        ]);
        v1.ecritures();
        messages();
        v1.fenetre.__s = JSON.stringify({ r, fichier, bankId });
        v1.executer(`{ const { r, fichier, bankId } = JSON.parse(__s); window.__VPS = true; readPiece = async () => JSON.parse(JSON.stringify(r));
        globalThis.__fin = addPieces([new File(['contenu'], fichier.nom, { type: fichier.type })], bankId || undefined); }`);
        for (let k = 0; k < 6; k++) await laisserFinir();
        const ecrit = v1.ecritures();
        const pid = String((ecrit[0] as Ecriture)[1]).replace('pieces/', '');
        expect(pid).toMatch(/^p[0-9a-z]+$/);
        const fiche = nouvellePiece(
          { id: 'e'.repeat(32), nom: fichier.nom, type: fichier.type },
          AUJOURDHUI,
          bankId,
        );
        const A = apresDepot(d, { ...fiche, id: pid }, r, bankId);
        expect(
          enV1([remplacer('pieces', pid, fiche), ...A.modifications]),
          JSON.stringify({ r, bankId }),
        ).toEqual(ecrit);
        expect(messages()).toEqual([
          messagesDepot.enCours(1, 1, A.rattachee ? 1 : 0),
          messagesDepot.fini(A.lue ? 1 : 0, 1, A.rattachee ? 1 : 0),
        ]);
      }
      v1.executer('window.__VPS = false');
      // rien à déposer
      v1.executer('addPieces([new File(["x"], "notes.txt", { type: "text/plain" })])');
      await laisserFinir();
      expect(messages()).toEqual([messagesDepot.aucunFichier]);
    },
  );

  it('lire avec l’IA dans la fenêtre de correction', () => {
    const d = copieJson(jeuComplet(3));
    const p = d.pieces[0] as Piece;
    const b = d.banque.find((x) => num(x.montant) < 0);
    const a: LecturePiece = {
      fournisseur: 'Fournisseur IA',
      numero: 'N-1',
      date: '2026-05-02',
      ttc: 120.5,
      tva: 20.08,
      ht: 100.42,
      categorie: SHORT[1],
      texte: 'texte ia',
      montants: [120.5],
      iaPaiement: b?.id ?? null,
    };
    const R = apresLectureIa(d, p, a);
    expect(R.champs).toEqual({
      fournisseur: 'Fournisseur IA',
      numero: 'N-1',
      date: '2026-05-02',
      ttc: '120,5',
      tva: '20,08',
      ht: '100,42',
      categorie: SHORT[1],
    });
    expect(R.choisi).toBe(b?.id);
    expect(R.dateVue).toBe(b?.date);
    expect(R.piece.texte).toBe((p.texte || '') + ' texte ia');
    expect(R.piece.montants).toEqual([...(p.montants || []), 120.5]);
    expect(R.message).toBe("L'IA a trouvé le paiement correspondant : vérifie et enregistre");
    const R2 = apresLectureIa(d, p, { texte: 't', montants: [], categorie: 'inconnue' });
    expect(R2.champs).toEqual({ categorie: '' });
    expect(R2.choisi).toBeNull();
    expect(R2.message).toBe("L'IA a lu le document, choisis le paiement");
  });
});
