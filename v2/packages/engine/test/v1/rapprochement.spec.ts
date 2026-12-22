import { afterAll, describe, expect, it } from 'vitest';
import {
  GENERIC,
  STOP,
  attachPiece,
  badName,
  bankJustified,
  checks,
  daysBetween,
  justifResume,
  learnedWords,
  matchBank,
  matchBankTous,
  needsJustif,
  num,
  pieceToAchat,
  piecesTriees,
  reprendrePaiement,
  scoreBank,
  suggestPayments,
  wordsOf,
  type Dossier,
  type PaiementCandidat,
  SHORT,
} from '../../src';
import { AUJOURDHUI, chargerV1, type Ecriture, type V1 } from './charger';
import { copieJson, jeuComplet } from './jeux';

const GRAINES = [1, 2, 3, 4, 5, 6, 7, 8];
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const court = (c: PaiementCandidat | null): unknown => c && [c.b.id, c.s, c.why];

describe('rapprochement : mots et règles de la v1', () => {
  let v1: V1;
  afterAll(() => v1?.fermer());

  it('mots ignorés, mots utiles, écart entre deux dates, noms douteux', () => {
    v1 = chargerV1();
    expect([...GENERIC]).toEqual(v1.lire('[...GENERIC]'));
    expect([...STOP]).toEqual(v1.lire('[...STOP]'));
    const textes = [
      'Total TTC 120,00 € — Leroy Merlin Montévrain, matériel électrique',
      'ÉLECTRICITÉ de France abonnement ABONNEMENT facture n°12',
      '',
      null,
      'abc de fg hijk',
      'Hôtel Ibis Budget Marne-la-Vallée péage autoroute',
    ];
    expect(textes.map(wordsOf)).toEqual(v1.appeler('__map', 'wordsOf', textes));
    const dates: [unknown, unknown][] = [
      ['2026-03-05', '2026-03-01'],
      ['2026-03-01', '2026-03-05'],
      ['2026-03-29', '2026-03-28'],
      ['2026-10-25', '2026-10-24'],
      ['2026-01-01', ''],
      ['', '2026-01-01'],
    ];
    expect(dates.map(([a, b]) => daysBetween(a, b))).toEqual(
      v1.lire(`${JSON.stringify(dates)}.map(([a,b])=>daysBetween(a,b))`),
    );
    expect(daysBetween(undefined, '2026-01-01')).toBe(
      v1.appelerBrut('daysBetween', undefined, '2026-01-01'),
    );
    const noms = [
      '',
      'Document 12',
      'Facture',
      'Leroy Merlin',
      '12345 67',
      'page 2',
      'A1B2C3D4',
      'Société Écran',
    ];
    expect(noms.map(badName)).toEqual(v1.appeler('__map', 'badName', noms));
  });
});

describe.each(GRAINES)('rapprochement du jeu d’essai n° %i : v2 identique à la v1', (graine) => {
  let v1: V1;
  let d: Dossier;
  const charger = (): void => {
    if (v1) return;
    v1 = chargerV1();
    d = copieJson(jeuComplet(graine));
    v1.definir({ ...d, Y: 2026 });
  };
  afterAll(() => v1?.fermer());

  it('dépenses à justifier, dépenses justifiées et mots appris', () => {
    charger();
    expect(d.banque.map((b) => [needsJustif(b), bankJustified(d, b)])).toEqual(
      v1.lire('S.bank.map(b=>[needsJustif(b),bankJustified(b)])'),
    );
    expect(Object.fromEntries(learnedWords(d))).toEqual(v1.appeler('learnedWords'));
  });

  it('note de chaque paiement pour chaque justificatif', () => {
    charger();
    const appris = learnedWords(d);
    const depenses = d.banque.filter((b) => num(b.montant) < 0);
    expect(d.pieces.map((p) => depenses.map((b) => court(scoreBank(d, p, b, appris))))).toEqual(
      v1.lire(
        'S.pieces.map(p=>S.bank.filter(b=>num(b.montant)<0).map(b=>{const r=scoreBank(p,b);return r&&[r.b.id,r.s,r.why]}))',
      ),
    );
  });

  it('paiement retrouvé tout seul, candidats et propositions', () => {
    charger();
    expect(
      d.pieces.map((p) => [matchBank(d, p)?.id ?? null, matchBankTous(d, p)?.map(court) ?? null]),
    ).toEqual(
      v1.lire(
        'S.pieces.map(p=>{const b=matchBank(p),c=matchBank(p,true);return[b?b.id:null,c?c.map(r=>[r.b.id,r.s,r.why]):null]})',
      ),
    );
    for (const filtre of [null, '2026-03-15', '2025-11-02']) {
      expect(
        d.pieces.map((p) => suggestPayments(d, p, filtre).map(court)),
        String(filtre),
      ).toEqual(
        v1.lire(
          `S.pieces.map(p=>suggestPayments(p,${JSON.stringify(filtre)}).map(r=>[r.b.id,r.s,r.why]))`,
        ),
      );
    }
  });

  it('rattachement à un paiement et création de l’achat', async () => {
    charger();
    v1.ecritures();
    const depenses = d.banque.filter((b) => num(b.montant) < 0).slice(0, 12);
    for (const [i, p] of d.pieces.entries()) {
      const b = depenses[i % depenses.length];
      if (!b) continue;
      await v1.executer(
        `attachPiece({...S.pieces[${i}]},S.bank.find(b=>b.id===${JSON.stringify(b.id)}))`,
      );
      const r = attachPiece(p, b);
      const attendu: Ecriture[] = [
        ['update', 'pieces/' + p.id, r.piece],
        ['update', 'banque/' + b.id, r.banque],
      ];
      expect(json(attendu), p.id).toEqual(v1.ecritures());

      await v1.executer(`pieceToAchat({...S.pieces[${i}]})`);
      const a = pieceToAchat(p, AUJOURDHUI);
      const ecrit: Ecriture[] = a
        ? [
            ['set', 'achats/' + a.id, a.achat],
            ['update', 'pieces/' + p.id, a.piece],
            ...(a.banque
              ? [['update', 'banque/' + a.banque.id, { lien: a.banque.lien }] as Ecriture]
              : []),
          ]
        : [];
      expect(json(ecrit), p.id).toEqual(v1.ecritures());
    }
  });

  it.each([2025, 2026, 2027])('contrôles de cohérence %i et bandeau « ce qui manque »', (y) => {
    charger();
    v1.definir({ ...d, Y: y });
    const K = checks(d, y, AUJOURDHUI);
    expect(K).toEqual(v1.appeler('checks'));
    v1.executer('renderPieces()');
    const R = justifResume(d, y, AUJOURDHUI);
    expect(R.pct + ' %').toBe(v1.lire(`document.querySelector('#pcNum').textContent`));
    expect(R.texte).toBe(v1.lire(`document.querySelector('#pcSub').textContent`));
    expect(R.K.C.map((c) => [c.txt, c.go, c.lvl === 'bad' ? 'bad' : ''])).toEqual(
      v1.lire(
        `[...document.querySelectorAll('#pcChecks li a')].map(a=>[a.textContent,a.dataset.go,a.parentNode.className])`,
      ),
    );
    expect(R.manquantes.slice(0, 200).map((b) => b.id)).toEqual(
      v1.lire(`[...document.querySelectorAll('#pcMiss input[data-jb]')].map(i=>i.dataset.jb)`),
    );
    expect(piecesTriees(d).map((p) => p.id)).toEqual(
      v1.lire(
        `[...document.querySelectorAll('#pcList button[data-pedit]')].map(b=>b.dataset.pedit)`,
      ),
    );
  });

  it('fenêtre de correction : le paiement choisi remplit la fiche', () => {
    charger();
    v1.definir({ ...d, Y: 2026 });
    let essais = 0;
    for (const [i, p] of d.pieces.entries()) {
      const propositions = suggestPayments(d, p, null);
      const premier = propositions[0];
      if (!premier || essais >= 25) continue;
      essais++;
      v1.executer(`pieceForm(S.pieces[${i}])`);
      const avant = v1.lire<{ tva: string; categorie: string }>(
        `({tva:document.querySelector('#q_t').value,categorie:document.querySelector('#q_c').value})`,
      );
      v1.executer(
        `document.querySelector('#q_sug [data-pick2]').dispatchEvent(new window.Event('click',{bubbles:true}))`,
      );
      expect(reprendrePaiement(premier.b, avant.tva, avant.categorie), p.id).toEqual(
        v1.lire(
          `({fournisseur:document.querySelector('#q_f').value,date:document.querySelector('#q_d').value,ttc:document.querySelector('#q_ttc').value,tva:document.querySelector('#q_t').value,ht:document.querySelector('#q_h').value,categorie:document.querySelector('#q_c').value})`,
        ),
      );
      expect(SHORT.includes(avant.categorie) || avant.categorie === '').toBe(true);
    }
    expect(essais).toBeGreaterThan(5);
  });
});
