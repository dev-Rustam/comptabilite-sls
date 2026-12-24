'use client';

import {
  type BlocTableau,
  type CelluleTableau,
  type Filiale,
  type LettreTableau,
  type LigneTableau,
  type LiasseComplete,
  type QuestionFiscale,
  type ReponseDonnee,
  type SaisieFiliale,
  type TableauLiasse,
  LIBELLE_ORIGINE,
  TABLEAUX_LIASSE,
  casesDeLaQuestion,
  corrigerCase,
  enregistrerFiliale,
  eur,
  ficheFiliale,
  liasseComplete,
  messagesLiasseComplete,
  messagesQuestion,
  montantLiasse,
  nomFiliale,
  num,
  r2,
  repondre,
  retirerFiliale,
  saisirCase,
  somme,
  tableauxLiasse,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { Actions, LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { cn } from '@/lib/utils';
import { useEnvoi } from './bilan-liasse-fenetres';

// ───────────── Les tableaux ─────────────

/** Une case cliquée : elle-même, et le nom de sa ligne. */
interface CaseOuverte {
  c: CelluleTableau;
  libelle: string;
}

/** Le montant d'une case et son numéro ; un bouton quand la case s'ouvre. */
function Montant({
  c,
  libelle,
  ouvrir,
}: {
  c: CelluleTableau;
  libelle: string;
  ouvrir?: (o: CaseOuverte) => void;
}) {
  const contenu = (
    <>
      <span className="text-[11px] opacity-65">{c.no}</span>
      <span className={cn('min-w-[3ch]', c.source === 'tape' && 'font-bold underline')}>
        {c.texte || '–'}
      </span>
    </>
  );
  const forme = 'inline-flex items-baseline justify-end gap-2 tabular-nums';
  if (!ouvrir || !c.cle) return <span className={forme}>{contenu}</span>;
  return (
    <button
      type="button"
      onClick={() => ouvrir({ c, libelle })}
      aria-label={`${c.no ? `Case ${c.no}, ` : ''}${libelle} : ${c.texte || 'vide'}`}
      className={cn(
        forme,
        'focus-visible:outline-ring hover:border-foreground cursor-pointer border-b border-dotted border-current/50 bg-transparent outline-none focus-visible:outline-[3px]',
      )}
    >
      {contenu}
    </button>
  );
}

/** Un bloc du formulaire. Les cases « dont » vides sont cachées, sauf si on demande tout. */
function Bloc({
  bloc,
  toutes,
  ouvrir,
}: {
  bloc: BlocTableau;
  toutes: boolean;
  ouvrir?: (o: CaseOuverte) => void;
}) {
  const seule = bloc.colonnes.length === 1;
  const utile = (l: LigneTableau): boolean =>
    toutes || l.genre !== 'dont' || l.cellules.some((c) => !!c?.texte);
  return (
    <section className="mb-6 last:mb-0">
      <h3 className="mb-1">{bloc.titre}</h3>
      <Table empile={bloc.colonnes.length > 2}>
        <thead>
          <tr>
            <Th>Rubrique</Th>
            {bloc.colonnes.map((c) => (
              <Th key={c} droite>
                {c}
              </Th>
            ))}
            {seule && <Th className="max-tel:hidden">D&apos;où ça vient</Th>}
          </tr>
        </thead>
        <tbody>
          {bloc.lignes.filter(utile).map((l, i) => {
            const Ligne = l.genre === 'total' ? LigneTotal : 'tr';
            return (
              <Ligne key={`${l.libelle}-${i}`}>
                <Td
                  className={cn(
                    l.genre === 'dont' && 'text-muted-foreground pl-6 text-[13px]',
                    // en fiche sur téléphone, le nom de la ligne sert de titre, à gauche
                    bloc.colonnes.length > 2 &&
                      'max-tel:justify-start! max-tel:text-left! max-tel:before:hidden!',
                  )}
                >
                  {bloc.colonnes.length > 2 ? (
                    <b className="font-medium">{l.libelle}</b>
                  ) : (
                    l.libelle
                  )}
                </Td>
                {l.cellules.map((c, k) => (
                  <Td
                    key={k}
                    droite
                    titre={bloc.colonnes[k]}
                    className={cn(!c && 'max-tel:hidden')}
                  >
                    {c && (
                      <Montant
                        c={c}
                        libelle={
                          l.libelle + (bloc.colonnes.length > 1 ? `, ${bloc.colonnes[k]}` : '')
                        }
                        ouvrir={ouvrir}
                      />
                    )}
                  </Td>
                ))}
                {seule && (
                  <Td className="text-muted-foreground max-tel:hidden w-[150px] text-[13px]">
                    {l.cellules[0]?.source ? LIBELLE_ORIGINE[l.cellules[0].source] : ''}
                  </Td>
                )}
              </Ligne>
            );
          })}
        </tbody>
      </Table>
    </section>
  );
}

/** Un tableau de la liasse, comme sur le formulaire. */
export function TableauDeLiasse({
  t,
  toutes = false,
  ouvrir,
}: {
  t: TableauLiasse;
  toutes?: boolean;
  ouvrir?: (o: CaseOuverte) => void;
}) {
  if (t.dispense) return <p className="aide m-0">{t.dispense}</p>;
  return (
    <>
      {t.neant && (
        <p className="aide">
          Rien à y mettre : sur le formulaire, il suffit de cocher « Néant » en haut du tableau.
        </p>
      )}
      {t.blocs.map((b) => (
        <Bloc key={b.titre} bloc={b} toutes={toutes} ouvrir={ouvrir} />
      ))}
      {t.fiches.map((f, i) => (
        <section key={i} className="border-border mt-4 border-t pt-3">
          <h3>{f.titre}</h3>
          <dl className="max-tel:grid-cols-1 m-0 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {f.champs.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="m-0 text-right break-words">{v || '–'}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

/** Ce qu'il y a dans une case, et comment la corriger. */
function FenetreCase({
  ouverte,
  L,
  questions,
  repondre: ouvrirQuestion,
  aller,
  fermer,
}: {
  ouverte: CaseOuverte;
  L: LiasseComplete;
  questions: readonly QuestionFiscale[];
  repondre?: (q: QuestionFiscale) => void;
  aller: (lettre: LettreTableau) => void;
  fermer: () => void;
}) {
  const { d, valider } = useDossier();
  const { c, libelle } = ouverte;
  const x = L.cases.get(c.cle);
  const [saisie, setSaisie] = useState(() =>
    x && (x.montant || x.source === 'tape') ? String(x.montant).replace('.', ',') : '',
  );
  const [envoi, envoyer] = useEnvoi();
  if (!x) return null;
  const siennes = questions.filter((q) => casesDeLaQuestion(q).includes(c.cle));
  const fixe = x.source === 'total' || x.source === 'reprise';
  const exact = somme(x.detail);
  const source = x.de.match(/^2033-([A-G])/)?.[1] as LettreTableau | undefined;
  return (
    <Fenetre titre={(c.no ? `Case ${c.no} · ` : '') + libelle} ouverte fermer={fermer}>
      <p className="font-display mb-3 text-3xl" data-testid="case-montant">
        {montantLiasse(x.montant)}
        {!c.cle.startsWith('E') && ' €'}{' '}
        <Badge className="align-middle">{LIBELLE_ORIGINE[x.source]}</Badge>
      </p>
      {x.source === 'total' && <p className="aide">C&apos;est un total : corrige ses cases.</p>}
      {x.source === 'reprise' && (
        <p className="aide">
          Cette case reprend le tableau {x.de}. Pour la changer, corrige l&apos;autre.
        </p>
      )}
      {x.detail.length > 0 && (
        <Table data-testid="case-detail">
          <thead>
            <tr>
              <Th>{x.source === 'tape' ? 'Le calcul, avant ta correction' : 'Le calcul'}</Th>
              <Th droite>Montant</Th>
            </tr>
          </thead>
          <tbody>
            {x.detail.map((l, i) => (
              <tr key={i}>
                <Td>{l.libelle}</Td>
                <Td droite>{eur(l.montant)}</Td>
              </tr>
            ))}
            {x.detail.length > 1 && (
              <LigneTotal>
                <Td>Total</Td>
                <Td droite>{eur(exact)}</Td>
              </LigneTotal>
            )}
          </tbody>
        </Table>
      )}
      {!fixe && Math.abs(x.calcule - exact) > 0.005 && x.detail.length > 0 && (
        <p className="note">La liasse se remplit en euros entiers, sans les centimes.</p>
      )}
      {!fixe && !x.detail.length && !x.montant && !siennes.length && (
        <p className="aide">
          Rien dans tes comptes pour cette case. Le plus souvent, elle reste vide.
        </p>
      )}
      {siennes.map((q) => (
        <p key={q.cle + q.annee} className="aide mt-3 flex flex-wrap items-center gap-2.5">
          {q.question}
          {ouvrirQuestion && (
            <Button size="sm" variant="outline" onClick={() => ouvrirQuestion(q)}>
              {q.reponse ? 'Modifier la réponse' : 'Répondre'}
            </Button>
          )}
        </p>
      ))}
      {!fixe && ouvrirQuestion ? (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            envoyer(async () => {
              if (await valider(saisirCase(d, L.annee, c.cle, saisie))) fermer();
            });
          }}
        >
          <Champ libelle="Mettre un autre montant" className="max-w-[260px]">
            <Input
              inputMode="decimal"
              className="text-right"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
            />
          </Champ>
          <BoutonsFenetre>
            <Button type="submit" disabled={envoi}>
              Enregistrer
            </Button>
            {x.source === 'tape' && (
              <Button
                variant="outline"
                disabled={envoi}
                onClick={() =>
                  envoyer(async () => {
                    const modifications = [corrigerCase(d, L.annee, c.cle, null)];
                    if (
                      await valider({ ok: true, modifications, message: messagesQuestion.calculee })
                    )
                      fermer();
                  })
                }
              >
                Remettre le montant calculé ({montantLiasse(x.calcule)})
              </Button>
            )}
            <Button variant="outline" onClick={fermer}>
              Annuler
            </Button>
          </BoutonsFenetre>
        </form>
      ) : (
        <BoutonsFenetre>
          {source && (
            <Button
              onClick={() => {
                aller(source);
                fermer();
              }}
            >
              Voir le tableau {source}
            </Button>
          )}
          <Button variant="outline" onClick={fermer}>
            Fermer
          </Button>
        </BoutonsFenetre>
      )}
    </Fenetre>
  );
}

/** La liasse de l'année : un tableau à la fois, chaque case s'ouvre d'un clic. */
export function TableauxLiasse({
  questions,
  repondre: ouvrirQuestion,
}: {
  questions: readonly QuestionFiscale[];
  /** Absent en lecture seule. */
  repondre?: (q: QuestionFiscale) => void;
}) {
  const { d, y } = useDossier();
  const telecharger = useTelechargement();
  const [lettre, setLettre] = useState<LettreTableau>('A');
  const [toutes, setToutes] = useState(false);
  const [ouverte, setOuverte] = useState<CaseOuverte | null>(null);
  const L = useMemo(() => liasseComplete(d, y), [d, y]);
  const T = useMemo(() => (L ? tableauxLiasse(d, L) : []), [d, L]);
  const t = T.find((x) => x.lettre === lettre);
  if (!L || !t) return <p className="aide mt-4">{messagesLiasseComplete.avant}</p>;
  const exporter = (format: 'pdf' | 'csv'): void =>
    void telecharger(`/exports/liasse?format=${format}&annee=${y}`, `liasse-${y}.${format}`);
  const cachees = t.blocs.some((b) =>
    b.lignes.some((l) => l.genre === 'dont' && l.cellules.every((c) => !c?.texte)),
  );
  return (
    <Card data-testid="liasse-complete">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0">Les 7 tableaux de la liasse {y}</h3>
        <div className="flex flex-wrap gap-2.5">
          <Button onClick={() => exporter('pdf')}>Télécharger en PDF</Button>
          <Button variant="outline" onClick={() => exporter('csv')}>
            CSV
          </Button>
        </div>
      </div>
      <p className="aide">
        Clique sur un montant pour voir d&apos;où il vient
        {ouvrirQuestion ? ', ou pour le corriger' : ''}.
      </p>
      {L.alertes.map((a) => (
        <p key={a} className="aide alerte">
          {a}
        </p>
      ))}
      {L.notes.map((n) => (
        <p key={n} className="note">
          {n}
        </p>
      ))}
      <Segments
        libelle="Tableau de la liasse"
        choix={TABLEAUX_LIASSE.map(([l, nom]) => [l, `${l} · ${nom}`] as const)}
        valeur={lettre}
        choisir={setLettre}
        className="mt-4"
      />
      <h3 className="mt-5 mb-3">
        2033-{t.lettre} · {t.titre}
      </h3>
      <div data-testid={'tableau-' + t.lettre}>
        <TableauDeLiasse t={t} toutes={toutes} ouvrir={setOuverte} />
      </div>
      {!t.dispense && cachees && (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setToutes((x) => !x)}>
          {toutes ? 'Cacher les cases vides' : 'Afficher toutes les cases'}
        </Button>
      )}
      {ouverte && (
        <FenetreCase
          key={ouverte.c.cle}
          ouverte={ouverte}
          L={L}
          questions={questions}
          repondre={
            ouvrirQuestion &&
            ((q) => {
              setOuverte(null);
              ouvrirQuestion(q);
            })
          }
          aller={setLettre}
          fermer={() => setOuverte(null)}
        />
      )}
    </Card>
  );
}

// ───────────── Les questions ─────────────

const enSaisie = (r: ReponseDonnee | null): Record<string, string> =>
  Object.fromEntries(
    Object.entries(r?.montants ?? {}).map(([k, v]) => [
      k,
      v ? String(r2(v)).replace('.', ',') : '',
    ]),
  );

export function FenetreQuestion({
  question: q,
  filiale,
  fermer,
}: {
  question: QuestionFiscale;
  /** Ouvre l'ajout d'une société détenue. */
  filiale: () => void;
  fermer: () => void;
}) {
  const { d, valider } = useDossier();
  const depart = q.reponse ?? q.proposition;
  const [choix, setChoix] = useState(
    depart?.choix ?? (q.choix.length === 1 ? (q.choix[0]?.[0] ?? '') : ''),
  );
  const [saisie, setSaisie] = useState(() => enSaisie(depart));
  const [envoi, envoyer] = useEnvoi();
  const demande = q.avecMontants.includes(choix) ? q.montants : [];
  // « oui » à cette question, c'est donner la société
  const vaAjouter = q.cle === 'filiales' && choix === 'oui' && !d.fiscal.filiales?.length;
  return (
    <Fenetre titre={q.question} ouverte fermer={fermer}>
      <p className="aide">{q.aide}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (vaAjouter) return filiale();
          envoyer(async () => {
            if (await valider(repondre(d, q, choix, saisie))) fermer();
          });
        }}
      >
        {q.choix.length > 1 && (
          <fieldset className="m-0 mb-3 border-0 p-0">
            <legend className="sr-only">Ta réponse</legend>
            {q.choix.map(([v, texte]) => (
              <ChampCase key={v} className="mb-2">
                <input
                  type="radio"
                  name="choix"
                  required
                  className="size-[18px] shrink-0 accent-[var(--foreground)]"
                  checked={choix === v}
                  onChange={() => setChoix(v)}
                />
                {texte}
              </ChampCase>
            ))}
          </fieldset>
        )}
        {demande.length > 0 && (
          <div
            className={cn(demande.length > 1 && 'max-tel:grid-cols-1 grid grid-cols-2 gap-x-3.5')}
          >
            {demande.map((m) => (
              <Champ
                key={m.cle}
                libelle={m.libelle + (m.genre === 'montant' ? ' (€)' : '')}
                className={cn(demande.length === 1 && 'max-w-[320px]')}
              >
                <Input
                  inputMode="decimal"
                  className="text-right"
                  value={saisie[m.cle] ?? ''}
                  onChange={(e) => setSaisie((s) => ({ ...s, [m.cle]: e.target.value }))}
                />
              </Champ>
            ))}
          </div>
        )}
        <p className="note">
          {q.proposition && !q.reponse && `Proposé d'après : ${q.proposition.pourquoi}. `}
          Va dans : {q.cases}.
        </p>
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi || !choix}>
            {vaAjouter ? 'Ajouter la société' : 'Enregistrer'}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

// ───────────── Sociétés détenues ─────────────

export function TableFiliales({
  filiales,
  ouvrir,
}: {
  filiales: readonly Filiale[];
  ouvrir?: (rang: number) => void;
}) {
  return (
    <Table empile data-testid="liste-filiales">
      <thead>
        <tr>
          <Th>Société</Th>
          <Th>SIREN</Th>
          <Th droite>Part détenue</Th>
          {ouvrir && <Th />}
        </tr>
      </thead>
      <tbody>
        {filiales.map((f, i) => (
          <tr key={i}>
            <Td titre="Société">{nomFiliale(f)}</Td>
            <Td titre="SIREN">{f.siren || '–'}</Td>
            <Td titre="Part détenue" droite>
              {montantLiasse(num(f.pourcentage))} %
            </Td>
            {ouvrir && (
              <Td actions>
                <Actions>
                  <Button size="sm" variant="outline" onClick={() => ouvrir(i)}>
                    Modifier
                  </Button>
                </Actions>
              </Td>
            )}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function FenetreFiliale({ rang, fermer }: { rang: number | null; fermer: () => void }) {
  const { d, valider, enregistrer } = useDossier();
  const [saisie, setSaisie] = useState<SaisieFiliale>(() =>
    ficheFiliale(rang === null ? undefined : d.fiscal.filiales?.[rang]),
  );
  const [envoi, envoyer] = useEnvoi();
  const champ = (
    k: keyof SaisieFiliale,
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });
  return (
    <Fenetre
      titre={rang === null ? 'Ajouter une société' : 'Société détenue'}
      ouverte
      fermer={fermer}
    >
      <p className="aide">
        Chaque société dont la tienne a au moins 10 % du capital, pour le tableau 2033-G.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(async () => {
            if (await valider(enregistrerFiliale(d, rang, saisie))) fermer();
          });
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="Nom de la société">
            <Input required maxLength={200} {...champ('nom')} />
          </Champ>
          <Champ libelle="Forme juridique">
            <Input maxLength={60} placeholder="ex. SARL" {...champ('forme')} />
          </Champ>
          <Champ libelle="SIREN">
            <Input inputMode="numeric" {...champ('siren')} />
          </Champ>
          <Champ libelle="Part détenue (%)">
            <Input required inputMode="decimal" {...champ('pourcentage')} />
          </Champ>
          <Champ libelle="Numéro">
            <Input maxLength={20} {...champ('numero')} />
          </Champ>
          <Champ libelle="Rue">
            <Input maxLength={200} {...champ('voie')} />
          </Champ>
          <Champ libelle="Code postal">
            <Input maxLength={10} {...champ('cp')} />
          </Champ>
          <Champ libelle="Ville">
            <Input maxLength={200} {...champ('commune')} />
          </Champ>
          <Champ libelle="Pays">
            <Input maxLength={100} {...champ('pays')} />
          </Champ>
        </Grille>
        <BoutonsFenetre
          droite={
            rang !== null && (
              <BoutonSupprimer
                supprimer={async () => {
                  await enregistrer([retirerFiliale(d, rang)]);
                  fermer();
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            Enregistrer
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}
