'use client';

import {
  type LigneEcranBanque,
  type LigneBanque,
  type OperationLue,
  type OperationPdf,
  type Suivi,
  aucuneLigneBancaire,
  bankTva,
  bankSale,
  bankJustified,
  declasserBanque,
  ecranBanque,
  estRelevePdf,
  eur,
  frDate,
  linkBank,
  messagesBanque,
  messagesImport,
  needsJustif,
  num,
  parseCsv,
  recuperationBanque,
  texteCsv,
  validerPropositions,
  ventilationBanque,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import {
  BoutonExporter,
  OngletsBoite,
  actionsRangement,
  useRangement,
} from '@/components/boite/boite-documents';
import { MontantTva } from '@/components/boite/compte-ligne';
import { MenuActions } from '@/components/boite/menu-actions';
import { ChoixCompte } from '@/components/choix-compte';
import { ACCEPTE_JUSTIFICATIFS, useDepot } from '@/components/ecrans/justificatifs/depot';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonFichiers } from '@/components/outils';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, cheminSociete, envoyerOctets } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { ApercuReleve, ConnexionQonto, useImportBanque } from './import-banque';
import { FenetreVentilation } from './ventilation-banque';

/** Import d'un relevé CSV ou PDF : le bouton, et la vérification des lignes d'un PDF. */
export function ImporterReleve({
  vers,
}: {
  /** Où vont les opérations lues ; par défaut, dans Banque. */
  vers?: (lignes: readonly OperationLue[]) => Promise<void>;
}) {
  const { societeId, moi, y } = useDossier();
  const dire = useMessage();
  const dansBanque = useImportBanque();
  const importer = vers ?? dansBanque;
  const [apercu, setApercu] = useState<{ nom: string; operations: OperationPdf[] } | null>(null);
  const [lecture, setLecture] = useState(false);

  const choisir = async (f: File): Promise<void> => {
    if (estRelevePdf(f.name, f.type)) {
      dire(messagesImport.lecturePdf);
      setLecture(true);
      try {
        const r = await envoyerOctets<{ operations: OperationPdf[] }>(
          cheminSociete(societeId, `/banque/releve?annee=${y}`),
          f,
          'application/pdf',
        );
        setApercu({ nom: f.name, operations: r.operations });
      } catch (e) {
        dire(e instanceof ErreurApi ? e.message : messagesImport.pdfIllisible(''));
      } finally {
        setLecture(false);
      }
      return;
    }
    const lignes = parseCsv(texteCsv(new Uint8Array(await f.arrayBuffer())));
    if (!lignes?.length) {
      dire(messagesImport.csvNonReconnu);
      return;
    }
    await importer(lignes);
  };

  if (moi.lecture) return null;
  return (
    <>
      <BoutonFichiers
        accept=".csv,text/csv,.pdf,application/pdf"
        choisir={(f) => f[0] && void choisir(f[0])}
        disabled={lecture}
        nom="import-banque"
      >
        Importer un relevé (CSV ou PDF)
      </BoutonFichiers>
      {apercu && (
        <ApercuReleve
          nom={apercu.nom}
          operations={apercu.operations}
          fermer={() => setApercu(null)}
          importer={(lignes) => void importer(lignes)}
        />
      )}
    </>
  );
}

type Vue = 'boite' | 'archives' | 'tout';

/** La vue choisie, gardée tant que la page reste ouverte. */
let vueChoisie: Vue = 'boite';

const dansVue = (b: LigneBanque, vue: Vue): boolean =>
  vue === 'tout' || (vue === 'archives') === (b.suivi === 'archive');

/**
 * Les opérations de la banque : leur rapprochement, leur compte (proposé, à
 * confirmer d'un clic), leur facture, et « Ventiler » pour les répartir sur
 * plusieurs comptes.
 */
export function Transactions() {
  const { societeId, d, y, q, moi, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const { enCours, deposer } = useDepot();
  const rangerIds = useRangement('banque');
  const E = useMemo(() => ecranBanque(d, y, q), [d, y, q]);
  const [vue, setVue] = useState<Vue>(vueChoisie);
  const [manquantes, setManquantes] = useState(false);
  const [coches, setCoches] = useState<ReadonlySet<string>>(new Set());
  const [ventilee, setVentilee] = useState('');
  /** Ce qui est tapé dans la recherche de compte de chaque ligne. */
  const [saisies, setSaisies] = useState<Record<string, string>>({});
  /** Ce qui est choisi dans la liste des factures et achats de chaque ligne. */
  const [listes, setListes] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState(false);
  const occupees = useRef(new Set<string>());
  const vide = aucuneLigneBancaire(q);

  const compte = (l: LigneEcranBanque): string => saisies[l.b.id] ?? l.propose;
  const liste = (l: LigneEcranBanque): string =>
    listes[l.b.id] ?? (l.propositionListe ? (E.sug[l.b.id] ?? '') : '');
  /** Ce que l'écran montre pour une ligne : la liste d'abord, sinon le compte. */
  const affiche = (id: string): string => {
    const l = E.lignes.find((x) => x.b.id === id);
    return l ? liste(l) || compte(l) : '';
  };

  const classer = async (id: string, val: string): Promise<void> => {
    if (occupees.current.has(id)) return;
    occupees.current.add(id);
    try {
      await valider(linkBank(d, id, val));
    } finally {
      occupees.current.delete(id);
    }
  };

  const validerTout = async (): Promise<void> => {
    const R = validerPropositions(d, E.sug, affiche);
    setValidation(true);
    try {
      if (await enregistrer(R.modifications)) dire(R.message);
    } finally {
      setValidation(false);
    }
  };

  const sansFacture = (b: LigneBanque): boolean => needsJustif(b) && !bankJustified(d, b);
  const compter = (v: Vue): number => E.lignes.filter((l) => dansVue(l.b, v)).length;
  const nManquantes = E.lignes.filter((l) => dansVue(l.b, vue) && sansFacture(l.b)).length;
  const montrees = E.lignes.filter((l) => dansVue(l.b, vue) && (!manquantes || sansFacture(l.b)));
  const choisies = montrees.filter((l) => coches.has(l.b.id)).map((l) => l.b.id);
  const ranger = (s: Suivi): void =>
    void rangerIds(choisies, s).then((ok) => ok && setCoches(new Set()));
  const ouverte = d.banque.find((b) => b.id === ventilee);

  /** Les comptes d'une ligne classée, et ce qui permet d'en changer. */
  const celluleCompte = (l: LigneEcranBanque) => {
    const { b, classement, candidats, suggestion } = l;
    if (classement) {
      return (
        <span key="c" className="flex flex-wrap items-center gap-1.5">
          <Badge variant="ok">{classement}</Badge>
          {!moi.lecture && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void enregistrer(declasserBanque(d, b))}
            >
              Changer
            </Button>
          )}
        </span>
      );
    }
    if (moi.lecture) return <Badge key="c">À classer</Badge>;
    return (
      <div key="c" className="flex flex-wrap items-center gap-1.5">
        {candidats.length > 0 && (
          <Select
            aria-label={`Facture ou achat pour ${b.libelle ?? ''}`}
            className="m-0 w-auto max-w-full"
            value={liste(l)}
            onChange={(e) => {
              const v = e.target.value;
              setListes((L) => ({ ...L, [b.id]: v }));
              if (v) void classer(b.id, v);
            }}
          >
            <option value="">{messagesBanque.choisir}</option>
            {candidats.map((c) => (
              <option key={c.type + c.id} value={c.type + '|' + c.id}>
                {c.lab}
              </option>
            ))}
          </Select>
        )}
        <ChoixCompte
          libelle={`Compte pour ${b.libelle ?? ''}`}
          valeur={compte(l)}
          propose={!!suggestion && !l.propositionListe}
          className="min-w-[12em]"
          changer={(v) => setSaisies((S) => ({ ...S, [b.id]: v }))}
          valider={(v) => void classer(b.id, v)}
        />
        {suggestion && (
          <>
            <Button size="sm" onClick={() => void classer(b.id, affiche(b.id))}>
              OK
            </Button>
            <Badge>{suggestion.why}</Badge>
          </>
        )}
      </div>
    );
  };

  /** Le client ou le fournisseur d'une opération reliée à une facture ou à un achat. */
  const tiers = (b: LigneBanque): { texte: string; adresse: string } | null => {
    if (b.lien?.type === 'inv') {
      const f = d.factures.find((x) => x.id === b.lien?.id);
      return (
        (f && {
          texte: `411 · ${f.client ?? ''}`,
          adresse: adressePage(societeId, 'ventes', 'facture', f.id),
        }) ??
        null
      );
    }
    if (b.lien?.type === 'buy') {
      const a = d.achats.find((x) => x.id === b.lien?.id);
      return (
        (a && {
          texte: `401 · ${a.fournisseur ?? ''}`,
          adresse: adressePage(societeId, 'achats', 'achat', a.id),
        }) ??
        null
      );
    }
    return null;
  };

  /** La TVA comptée sur l'opération et son compte, ou la raison pour laquelle rien n'est déduit. */
  const tva = (b: LigneBanque): { montant: number; compte: string } => {
    if (num(b.montant) > 0) return { montant: bankSale(b)?.tva ?? 0, compte: '44571' };
    const V = ventilationBanque(d, b);
    const immo = V ? V.some((l) => l.tva && l.compte.startsWith('2')) : /^2/.test(b.lien?.id ?? '');
    const montant = bankTva(d, b);
    if (!montant && recuperationBanque(d, b).lue) return { montant, compte: 'non récupérable' };
    return { montant, compte: immo ? '44562' : '44566' };
  };

  return (
    <>
      <BarreTitre titre="Transactions">
        <BoutonFichiers
          accept={ACCEPTE_JUSTIFICATIFS}
          plusieurs
          choisir={(F) => void deposer(F)}
          disabled={enCours > 0}
          nom="ajouter-documents"
        >
          {enCours ? 'Lecture en cours…' : 'Ajouter des documents'}
        </BoutonFichiers>
        <ImporterReleve />
      </BarreTitre>
      <ConnexionQonto />
      {E.lignes.length === 0 ? (
        <Vide titre={vide.titre}>{vide.texte}</Vide>
      ) : (
        <>
          <OngletsBoite<Vue>
            onglets={[
              { cle: 'boite', nom: 'Boîte de réception', n: compter('boite') },
              { cle: 'archives', nom: 'Archives', n: compter('archives') },
              { cle: 'tout', nom: 'Tout', n: compter('tout') },
            ]}
            valeur={vue}
            choisir={(v) => {
              vueChoisie = v;
              setVue(v);
              setCoches(new Set());
            }}
          />
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <BoutonExporter document="banque" />
            {!moi.lecture && E.boutonValider && (
              <Button size="sm" disabled={validation} onClick={() => void validerTout()}>
                {validation ? 'Validation…' : `Accepter les correspondances (${E.propositions})`}
              </Button>
            )}
            <Button
              variant={manquantes ? 'default' : 'outline'}
              size="sm"
              aria-pressed={manquantes}
              onClick={() => setManquantes((m) => !m)}
            >
              Factures manquantes ({nManquantes})
            </Button>
            {!moi.lecture && (
              <MenuActions
                disabled={!choisies.length}
                actions={actionsRangement(ranger).slice(2)}
              />
            )}
            <span className="aide m-0" data-testid="phrase-banque">
              {E.phraseClassement}
            </span>
          </div>
          {montrees.length ? (
            <Liste
              nom="banque"
              boutonsFixes
              selection={moi.lecture ? undefined : { choisies: coches, changer: setCoches }}
              colonnes={[
                { titre: 'Rapprochement' },
                { titre: 'Date' },
                { titre: 'Libellé', className: 'min-[600px]:min-w-[170px]' },
                { titre: 'Débit', droite: true },
                { titre: 'Crédit', droite: true },
                { titre: 'Compte' },
                { titre: 'Client ou fournisseur' },
                { titre: 'TVA', droite: true },
                { titre: 'Facture' },
                { titre: '' },
              ]}
              lignes={montrees.map((l) => {
                const { b, m, voir, classement, suggestion } = l;
                const etat = classement
                  ? 'Rapproché'
                  : suggestion
                    ? 'Correspondance'
                    : 'À rapprocher';
                const t = tva(b);
                const qui = tiers(b);
                const manque = sansFacture(b);
                const perdue = t.compte === 'non récupérable';
                return {
                  cle: b.id,
                  cases: [
                    etat,
                    frDate(b.date),
                    b.libelle,
                    m < 0 ? eur(-m) : '',
                    m > 0 ? eur(m) : '',
                    classement ?? compte(l),
                    qui?.texte ?? '',
                    t.montant ? eur(t.montant) : perdue ? t.compte : '',
                    voir ? 'Voir la facture' : manque ? 'Manquante' : '',
                    '',
                  ],
                  rendu: [
                    <Badge key="r" variant={classement ? 'ok' : suggestion ? 'default' : 'no'}>
                      {etat}
                    </Badge>,
                    undefined,
                    <Link key="l" href={adressePage(societeId, 'banque', 'operation', b.id)}>
                      {b.libelle || 'Opération'}
                    </Link>,
                    undefined,
                    <b key="cr">{m > 0 ? eur(m) : ''}</b>,
                    celluleCompte(l),
                    qui ? (
                      <Link key="q" href={qui.adresse}>
                        {qui.texte}
                      </Link>
                    ) : undefined,
                    t.montant ? (
                      <MontantTva key="t" montant={t.montant} compte={t.compte} />
                    ) : perdue ? (
                      <span key="t" className="text-muted-foreground text-xs">
                        {t.compte}
                      </span>
                    ) : undefined,
                    voir ? (
                      <a
                        key="v"
                        className={badgeVariants({ variant: 'ok' })}
                        href={adresseFichier(voir.id)}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={voir.name ?? ''}
                      >
                        Voir la facture
                      </a>
                    ) : manque && !moi.lecture ? (
                      <BoutonFichiers
                        key="v"
                        petit
                        accept={ACCEPTE_JUSTIFICATIFS}
                        choisir={(F) => void deposer(F, b.id)}
                        nom={`joindre-${b.id}`}
                      >
                        Joindre
                      </BoutonFichiers>
                    ) : undefined,
                    <Actions key="a">
                      <Button variant="outline" size="sm" onClick={() => setVentilee(b.id)}>
                        Ventiler
                      </Button>
                    </Actions>,
                  ],
                };
              })}
            />
          ) : (
            <Vide titre="Rien à montrer ici">
              Change d&apos;onglet pour voir les autres opérations.
            </Vide>
          )}
          <p className="note">
            {messagesBanque.aide.replace(' ci-dessous.', ' ici ou dans Justificatifs.')}
          </p>
        </>
      )}
      {ouverte && <FenetreVentilation b={ouverte} fermer={() => setVentilee('')} />}
    </>
  );
}
