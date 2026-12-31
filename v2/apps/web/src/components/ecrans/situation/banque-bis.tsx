'use client';

import {
  type LigneBis,
  type LigneEcranBis,
  MOIS,
  compteVente,
  ecranBis,
  enregistrerBis,
  eur,
  frDate,
  messagesBis,
  mimeJustificatif,
  modifier,
  num,
  numeroCompte,
  partBis,
  r2,
  remettreBis,
  retirerBis,
  texteCompte,
  validerBis,
  validerComme,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { OngletsBoite } from '@/components/boite/boite-documents';
import { MenuActions } from '@/components/boite/menu-actions';
import { ChoixCompte } from '@/components/choix-compte';
import { ImporterReleve } from '@/components/ecrans/banque/transactions';
import { ACCEPTE_JUSTIFICATIFS } from '@/components/ecrans/justificatifs/depot';
import { Liste } from '@/components/liste';
import { BarreTitre } from '@/components/outils';
import { Tuiles } from '@/components/phrase';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Checkbox, Select } from '@/components/ui/input';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, envoyerFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { changerPart, enPart, lirePart } from '@/lib/saisie-bis';
import { adressePage } from '@/lib/types';
import { cn } from '@/lib/utils';
import { FenetreLigne } from './fenetre-ligne';
import { PassageComplet } from './passage';
import { useImportBis, useReprise } from './reprise';
import { SaisieRapide } from './saisie';

type Vue = 'toutes' | 'a-valider' | 'validees' | 'retirees';

/** La vue choisie, gardée tant que la page reste ouverte. */
let vueChoisie: Vue = 'toutes';

const ETATS = {
  validee: { nom: 'Validée', variante: 'ok' },
  sur: { nom: 'Sûr', variante: 'default' },
  verifier: { nom: 'À vérifier', variante: 'default' },
  inconnu: { nom: 'Inconnu', variante: 'no' },
} as const;

/** Les lignes d'un même nom, dans le même sens. */
const cleNom = (x: LigneEcranBis): string => (x.enseigne ? (x.m < 0 ? '-' : '+') + x.enseigne : '');

/** Ce que la ligne donne en TVA : le montant qui compte, ou pourquoi il n'y en a pas. */
function celluleTva(x: LigneEcranBis): { texte: string; rendu?: ReactNode } {
  const V = x.parts.map(partBis);
  const tva = r2(V.reduce((s, v) => s + v.tva, 0));
  const auto = r2(V.reduce((s, v) => s + v.auto, 0));
  const perdue = x.parts.some((p) => p.tva && !compteVente(p.compte) && p.recup === 'non');
  const detail = auto
    ? 'autoliquidée'
    : perdue
      ? tva
        ? 'en partie récupérée'
        : 'non récupérée'
      : x.parts.some((p) => p.recup === '80' && p.tva)
        ? '80 %'
        : '';
  const texte = tva || auto ? eur(tva || auto) : '';
  if (!detail) return { texte };
  return {
    texte,
    rendu: (
      <>
        {texte && <span className="block">{texte}</span>}
        <span className="text-muted-foreground block text-[12px]">{detail}</span>
      </>
    ),
  };
}

/** La liste d'un mois à imprimer, pour cocher les papiers. */
function ListeDuMois() {
  const { d, y } = useDossier();
  const telecharger = useTelechargement();
  const mois = useMemo(
    () =>
      [
        ...new Set(
          d.banqueBis.flatMap((l) =>
            !l.retiree && l.date?.startsWith(String(y)) ? [l.date.slice(0, 7)] : [],
          ),
        ),
      ].sort(),
    [d, y],
  );
  const [choisi, setChoisi] = useState('');
  const m = mois.includes(choisi) ? choisi : (mois.at(-1) ?? '');
  if (!m) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Select
        aria-label="Mois de la liste des pièces"
        className="w-auto px-2 py-1.5 text-sm"
        value={m}
        onChange={(e) => setChoisi(e.target.value)}
      >
        {mois.map((x) => (
          <option key={x} value={x}>
            {MOIS[Number(x.slice(5)) - 1]} {x.slice(0, 4)}
          </option>
        ))}
      </Select>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void telecharger(`/situation/liste?mois=${m}`, `pieces-${m}.pdf`)}
      >
        Imprimer la liste des pièces
      </Button>
    </span>
  );
}

/**
 * Banque bis : chaque paiement, avec le compte et la TVA proposés d'après le nom. Le comptable valide
 * ou change. Rien n'est à joindre : la facture est présumée être dans le dossier papier.
 */
export function BanqueBis() {
  const { societeId, d, y, q, moi, enregistrer, recharger } = useDossier();
  const dire = useMessage();
  const importer = useImportBis();
  const { recuperer, occupe, qonto } = useReprise();
  const E = useMemo(() => ecranBis(d, y, q), [d, y, q]);
  const [vue, setVue] = useState<Vue>(vueChoisie);
  const [manquants, setManquants] = useState(false);
  const [coches, setCoches] = useState<ReadonlySet<string>>(new Set());
  const [ouverte, setOuverte] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const ecrit = !moi.lecture;

  /** Combien de lignes du même nom attendent encore, sur la période. */
  const groupes = useMemo(() => {
    const G = new Map<string, LigneEcranBis[]>();
    for (const x of E.lignes) {
      const cle = x.etat === 'validee' ? '' : cleNom(x);
      if (cle) G.set(cle, [...(G.get(cle) ?? []), x]);
    }
    return G;
  }, [E]);

  const montrees = E.lignes.filter(
    (x) =>
      (vue === 'toutes' || (vue === 'validees') === (x.etat === 'validee')) &&
      (!manquants || x.l.papierManquant),
  );
  const choisies = montrees.filter((x) => coches.has(x.l.id));
  const sures = E.lignes.filter((x) => x.etat === 'sur');
  const detail = E.lignes.find((x) => x.l.id === ouverte);

  const faire = async (M: Parameters<typeof enregistrer>[0], message: string): Promise<void> => {
    setEnvoi(true);
    if (await enregistrer(M)) {
      dire(message);
      setCoches(new Set());
    }
    setEnvoi(false);
  };
  const validerLignes = (L: readonly LigneEcranBis[]): void => {
    const M = validerBis(
      d,
      L.map((x) => x.l.id),
    );
    if (M.length) void faire(M, messagesBis.validees(M.length));
    else dire(messagesBis.validees(0));
  };
  const joindre = async (l: LigneBis, f: File): Promise<void> => {
    try {
      const envoye = await envoyerFichier(societeId, f);
      await faire(
        [
          modifier('banqueBis', l.id, {
            justif: { id: envoye.id, name: f.name, type: mimeJustificatif(f.type, f.name) },
            papierManquant: false,
          }),
        ],
        'Document joint',
      );
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Envoi impossible : ' + f.name);
    }
  };
  /** Choisir un compte sur une ligne inconnue la range et la valide. */
  const choisirCompte = (x: LigneEcranBis, saisi: string): void => {
    if (!numeroCompte(saisi) || !x.parts[0]) return;
    const r = enregistrerBis(x.l, {
      date: x.l.date ?? '',
      libelle: x.l.libelle ?? '',
      montant: x.m,
      journal: x.journal,
      parts: [lirePart(changerPart(enPart(x.parts[0]), { compte: saisi }, x.l.libelle ?? ''))],
    });
    if (r.ok) void faire(r.modifications, messagesBis.validees(1));
    else dire(r.message);
  };

  const papier = (x: LigneEcranBis): ReactNode => (
    <span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
      {x.l.justif?.id ? (
        <a href={adresseFichier(x.l.justif.id)} target="_blank" rel="noopener noreferrer">
          Voir le document
        </a>
      ) : (
        <>
          <PapierManquant
            key={String(!!x.l.papierManquant)}
            l={x.l}
            changer={(manque) =>
              enregistrer([modifier('banqueBis', x.l.id, { papierManquant: manque })])
            }
          />
          {ecrit && (
            <label className="m-0 cursor-pointer underline underline-offset-2">
              Joindre
              <input
                type="file"
                className="sr-only"
                accept={ACCEPTE_JUSTIFICATIFS}
                aria-label={`Joindre un document à ${x.l.numero ?? x.l.libelle}`}
                onChange={(e) => {
                  const [f] = e.target.files ?? [];
                  if (f) void joindre(x.l, f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </>
      )}
    </span>
  );

  const compte = (x: LigneEcranBis): { texte: string; rendu: ReactNode } => {
    const memes = x.etat === 'validee' ? [] : (groupes.get(cleNom(x)) ?? []);
    const texte =
      x.etat === 'inconnu'
        ? 'Inconnu'
        : x.parts.length > 1
          ? `Réparti sur ${x.parts.length} comptes`
          : texteCompte(x.parts[0]?.compte ?? '');
    return {
      texte,
      rendu: (
        <>
          {x.etat === 'inconnu' && ecrit ? (
            <CompteInconnu x={x} choisir={(v) => choisirCompte(x, v)} />
          ) : (
            <span>{texte}</span>
          )}
          {x.raison && x.etat !== 'inconnu' && (
            <span className="text-muted-foreground block text-[12px]">{x.raison}</span>
          )}
          {ecrit && x.etat !== 'inconnu' && memes.length > 1 && (
            <button
              type="button"
              disabled={envoi}
              className="mt-1 text-left text-[13px] font-semibold underline underline-offset-2 disabled:opacity-40"
              onClick={() =>
                void faire(
                  validerComme(
                    x.parts,
                    memes.map((g) => g.l),
                  ),
                  messagesBis.validees(memes.length),
                )
              }
            >
              Valider les {memes.length} « {x.enseigne} »
            </button>
          )}
        </>
      ),
    };
  };

  const boutons = (x: LigneEcranBis): ReactNode => (
    <Actions className="min-[600px]:flex-col min-[600px]:items-stretch">
      {ecrit && x.etat !== 'validee' && x.etat !== 'inconnu' && (
        <Button size="sm" disabled={envoi} onClick={() => validerLignes([x])}>
          Valider
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={() => setOuverte(x.l.id)}>
        Ventiler
      </Button>
    </Actions>
  );

  return (
    <>
      <BarreTitre
        titre="Banque bis"
        sousTitre={
          'Chaque paiement est présumé avoir sa facture dans le dossier papier : la TVA compte sans rien joindre.' +
          (moi.situation === 'seule'
            ? ''
            : ' Banque bis et Banque sont séparées : changer l’une ne change jamais l’autre.')
        }
      >
        <ImporterReleve vers={importer} />
        {ecrit && (moi.situation !== 'seule' || qonto) && (
          <Button variant="outline" disabled={occupe} onClick={() => void recuperer()}>
            {occupe
              ? 'Récupération…'
              : moi.situation === 'seule'
                ? 'Récupérer les opérations de Qonto'
                : 'Récupérer les opérations de Banque'}
          </Button>
        )}
      </BarreTitre>
      {ecrit && <SaisieRapide />}
      <div className="border-border mb-5 border-t">
        <Tuiles
          tuiles={[
            { libelle: 'Encaissements', valeur: eur(E.encaissements) },
            { libelle: 'Dépenses', valeur: eur(E.depenses) },
            { libelle: 'Lignes à valider', valeur: E.lignes.length - E.etats.validee },
            { libelle: 'Papiers manquants', valeur: E.manquants },
          ]}
        />
      </div>
      <OngletsBoite<Vue>
        onglets={[
          { cle: 'toutes', nom: 'Toutes', n: E.lignes.length },
          { cle: 'a-valider', nom: 'À valider', n: E.lignes.length - E.etats.validee },
          { cle: 'validees', nom: 'Validées', n: E.etats.validee },
          { cle: 'retirees', nom: 'Retirées', n: E.retirees.length },
        ]}
        valeur={vue}
        choisir={(v) => {
          vueChoisie = v;
          setVue(v);
          setCoches(new Set());
        }}
      />
      {vue === 'retirees' ? (
        <Retirees L={E.retirees} remettre={(l) => void faire(remettreBis(l), messagesBis.remise)} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {ecrit && sures.length > 0 && (
              <Button size="sm" disabled={envoi} onClick={() => validerLignes(sures)}>
                Valider les lignes sûres ({sures.length})
              </Button>
            )}
            <Button
              variant={manquants ? 'default' : 'outline'}
              size="sm"
              aria-pressed={manquants}
              onClick={() => setManquants((v) => !v)}
            >
              Papiers manquants ({E.manquants})
            </Button>
            {ecrit && (
              <MenuActions
                disabled={!choisies.length || envoi}
                actions={[
                  { nom: 'Valider', faire: () => validerLignes(choisies) },
                  {
                    nom: 'Noter le papier manquant',
                    faire: () =>
                      void faire(
                        choisies.map((x) =>
                          modifier('banqueBis', x.l.id, { papierManquant: true }),
                        ),
                        'Papiers notés manquants',
                      ),
                  },
                  {
                    nom: 'Retirer',
                    faire: () =>
                      void faire(
                        choisies.flatMap((x) => retirerBis(x.l)),
                        choisies.length > 1 ? 'Lignes retirées' : messagesBis.retiree,
                      ),
                  },
                ]}
              />
            )}
            <ListeDuMois />
            <span className="aide m-0" data-testid="phrase-bis">
              {E.phrase}
            </span>
          </div>
          {montrees.length ? (
            <Liste
              nom="banque-bis"
              boutonsFixes
              selection={ecrit ? { choisies: coches, changer: setCoches } : undefined}
              colonnes={[
                { titre: 'N° de pièce', className: 'min-[600px]:whitespace-nowrap' },
                { titre: 'Date' },
                { titre: 'Nom', className: 'min-[600px]:min-w-[150px]' },
                { titre: 'Débit', droite: true },
                { titre: 'Crédit', droite: true },
                { titre: 'Compte', className: 'min-[600px]:min-w-[190px]' },
                { titre: 'TVA', droite: true },
                { titre: '' },
              ]}
              lignes={montrees.map((x) => {
                const c = compte(x);
                const t = celluleTva(x);
                const e = ETATS[x.etat];
                return {
                  cle: x.l.id,
                  cases: [
                    `${x.l.numero ?? ''} ${e.nom}`,
                    frDate(x.l.date),
                    [x.l.libelle, x.l.note, x.l.papierManquant && 'papier manquant']
                      .filter(Boolean)
                      .join(' '),
                    x.m < 0 ? eur(-x.m) : '',
                    x.m > 0 ? eur(x.m) : '',
                    c.texte,
                    t.texte,
                    '',
                  ],
                  rendu: [
                    <div key="n">
                      <b className="block">{x.l.numero}</b>
                      <Badge variant={e.variante} className="mt-1">
                        {e.nom}
                      </Badge>
                    </div>,
                    undefined,
                    <div key="l" className="break-words">
                      {x.l.libelle}
                      {x.l.note && (
                        <span className="text-muted-foreground block text-[12px]">{x.l.note}</span>
                      )}
                      {papier(x)}
                    </div>,
                    undefined,
                    <b key="c">{x.m > 0 ? eur(x.m) : ''}</b>,
                    <div key="k">{c.rendu}</div>,
                    t.rendu,
                    boutons(x),
                  ],
                };
              })}
            />
          ) : (
            <Vide titre={E.lignes.length ? 'Rien à montrer ici' : 'Banque bis est vide'}>
              {E.lignes.length ? (
                'Change d’onglet pour voir les autres lignes.'
              ) : (
                <>
                  Tape une ligne ci-dessus, importe un relevé
                  {moi.situation === 'seule' && !qonto ? (
                    <>
                      , ou{' '}
                      <Link href={adressePage(societeId, 'societe', 'connexions')}>
                        connecte Qonto
                      </Link>
                    </>
                  ) : (
                    ', ou change la période en haut de l’écran'
                  )}
                  .
                </>
              )}
            </Vide>
          )}
        </>
      )}
      <p className="note">
        Le numéro de pièce est donné dès que la ligne arrive et ne change plus : recopie-le sur le
        papier. BQ est la banque, CA la caisse, et la suite repart à 0001 chaque année. Une ligne
        retirée garde son numéro : il n’est jamais redonné. La TVA proposée vient du nom ; c’est toi
        qui décides.
      </p>
      {ecrit && moi.situation !== 'seule' && <PassageComplet />}
      {detail && (
        <FenetreLigne
          key={detail.l.id}
          ligne={detail.l}
          depart={{
            date: detail.l.date ?? '',
            libelle: detail.l.libelle ?? '',
            montant: detail.m,
            journal: detail.journal,
            numero: detail.l.numero ?? '',
            parts: detail.etat === 'inconnu' ? [] : detail.parts,
            raison: detail.raison,
          }}
          fermer={() => setOuverte('')}
          fait={() => {
            setOuverte('');
            void recharger();
          }}
        />
      )}
    </>
  );
}

/** « papier manquant » : la case se coche tout de suite, l'enregistrement suit. */
function PapierManquant({
  l,
  changer,
}: {
  l: LigneBis;
  changer: (manque: boolean) => Promise<unknown>;
}) {
  const { moi } = useDossier();
  const dire = useMessage();
  const [coche, setCoche] = useState(!!l.papierManquant);
  return (
    <label className={cn('m-0 inline-flex items-center gap-1.5', coche && 'alerte')}>
      <Checkbox
        className="size-[15px]"
        disabled={moi.lecture}
        checked={coche}
        onChange={(e) => {
          const manque = e.target.checked;
          setCoche(manque);
          void changer(manque).then((ok) => {
            if (ok) dire(manque ? 'Papier noté manquant' : 'Papier retrouvé');
            else setCoche(!manque);
          });
        }}
      />
      papier manquant
    </label>
  );
}

/** Le compte d'une ligne que le logiciel ne reconnaît pas : le choisir la valide. */
function CompteInconnu({ x, choisir }: { x: LigneEcranBis; choisir: (v: string) => void }) {
  const [saisi, setSaisi] = useState('');
  return (
    <ChoixCompte
      libelle={`Compte de ${x.l.libelle ?? ''}`}
      exemple="Choisis un compte"
      className="min-w-[12em] px-2 py-1.5 text-sm"
      valeur={saisi}
      changer={setSaisi}
      valider={choisir}
    />
  );
}

/** Les lignes retirées : elles ne comptent plus, mais on peut les remettre. */
function Retirees({ L, remettre }: { L: readonly LigneBis[]; remettre: (l: LigneBis) => void }) {
  const { moi } = useDossier();
  if (!L.length)
    return <Vide titre="Aucune ligne retirée">Une ligne retirée se retrouve ici.</Vide>;
  return (
    <Liste
      nom="banque-bis-retirees"
      colonnes={[
        { titre: 'N° de pièce' },
        { titre: 'Date' },
        { titre: 'Nom' },
        { titre: 'Montant', droite: true },
        { titre: '' },
      ]}
      lignes={L.map((l) => ({
        cle: l.id,
        cases: [l.numero ?? '', frDate(l.date), l.libelle ?? '', eur(num(l.montant)), ''],
        rendu: [
          undefined,
          undefined,
          undefined,
          undefined,
          !moi.lecture && (
            <Actions key="a">
              <Button size="sm" variant="outline" onClick={() => remettre(l)}>
                Remettre
              </Button>
            </Actions>
          ),
        ],
      }))}
    />
  );
}
