'use client';

import {
  AIDE_BULLETIN_SIMPLE,
  AIDE_TAUX,
  AUCUN_SALARIE,
  type Bulletin,
  COLONNES_APERCU,
  type ImportDsn,
  type Nombre,
  type Salarie,
  type SuiviPaie,
  apercuBulletin,
  aucunBulletin,
  bulletinDuMois,
  bulletinExiste,
  calcBulletin,
  coutEmployeur,
  dsnTexte,
  ecranPaie,
  endOfMonth,
  enregistrerBulletinComplet,
  enregistrerBulletinSimple,
  enregistrerDsn,
  enregistrerTaux,
  eur,
  ficheTaux,
  heuresPayees,
  importDsn,
  imposable,
  listeSalaries,
  messagesPaie,
  nomsSalaries,
  nouveauBulletinSimple,
  parseDsn,
  proposerVirements,
  relierVirements,
  remettreTauxParDefaut,
  resumeImportDsn,
  resumeSuivi,
  suiviPaie,
  supprimer,
  tauxInfo,
  tauxLisible,
  variablesSaisies,
  virementsBulletin,
  virementsPossibles,
} from '@compta/engine';
import { useId, useMemo, useState } from 'react';
import { ChoixPaiements } from '@/components/choix-paiements';
import { Liste } from '@/components/liste';
import {
  BarreTitre,
  BoutonFichiers,
  BoutonSupprimer,
  Etiquette,
  Grille,
} from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions, LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { nouvelId } from '@/lib/client/dates';
import { useDossier } from '@/lib/client/dossier';
import { enTexte } from '@/lib/client/saisie';
import { useTelechargement } from '@/lib/client/telechargement';
import { estAdministrateur } from '@/lib/types';
import { FicheSalarie } from './fiche-salarie';

/**
 * Le bulletin d'un salarié (`bulForm` de la v1) : les variables du mois,
 * l'aperçu du calcul ligne par ligne, puis l'enregistrement et le PDF.
 */
function BulletinSalarie({ salarie, fermer }: { salarie: Salarie; fermer: () => void }) {
  const { d, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const telecharger = useTelechargement();
  /** Un mois déjà fait rouvre avec ce qui y était tapé. */
  const remplir = (mois: string) => {
    const { variables: v, conges } = bulletinDuMois(d, salarie, mois);
    const n = (x: Nombre): string => String(x ?? 0).replace('.', ',');
    return {
      mois,
      hs25: n(v.hs25),
      hs50: n(v.hs50),
      prime: n(v.prime),
      absence: n(v.absence),
      datePaie: v.datePaie,
      acquis: n(conges.acquis),
      pris: n(conges.pris),
    };
  };
  const [saisie, setSaisie] = useState(() => remplir(aujourdhui.slice(0, 7)));
  /** Premier clic sur un mois déjà fait : le bouton demande confirmation. */
  const [confirme, setConfirme] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const v = useMemo(() => variablesSaisies(saisie), [saisie]);
  const apercu = useMemo(
    () => apercuBulletin(calcBulletin(salarie, v, d.taux)),
    [salarie, v, d.taux],
  );
  const { acquis, pris } = saisie;
  const suivi = useMemo(
    () =>
      v.mois
        ? suiviPaie(
            d,
            salarie,
            enregistrerBulletinComplet(d, salarie, v, { acquis, pris }).bulletin,
          )
        : null,
    [d, salarie, v, acquis, pris],
  );
  const changer = (cle: keyof typeof saisie, valeur: string): void =>
    setSaisie((s) => ({ ...s, [cle]: valeur }));

  const valider = async (): Promise<void> => {
    if (bulletinExiste(d, salarie, v.mois) && !confirme) {
      setConfirme(true);
      return;
    }
    setEnvoi(true);
    try {
      const R = enregistrerBulletinComplet(d, salarie, v, { acquis, pris });
      const m = R.modifications[0];
      const ids = await enregistrer(R.modifications);
      if (!ids || !m) return;
      const id = ids[0] ?? (m.op === 'remplacer' ? m.id : null);
      fermer();
      dire(R.message);
      if (id) await telecharger(`/bulletins/${encodeURIComponent(id)}/pdf`, 'bulletin.pdf');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre={`Bulletin de paie · ${salarie.nom ?? ''}`} ouverte fermer={fermer} large>
      <Grille colonnes={3}>
        <Champ libelle="Mois">
          <Input
            type="month"
            value={saisie.mois}
            onChange={(e) => {
              const mois = e.target.value;
              setConfirme(false);
              if (mois === saisie.mois) return;
              // un mois neuf garde ce qui est déjà tapé, un mois déjà fait reprend son bulletin
              setSaisie((s) =>
                mois && !bulletinExiste(d, salarie, mois) && !bulletinExiste(d, salarie, s.mois)
                  ? { ...s, mois, datePaie: endOfMonth(mois) }
                  : remplir(mois),
              );
            }}
          />
        </Champ>
        <Champ libelle="Heures sup à 25 %">
          <Input
            inputMode="decimal"
            value={saisie.hs25}
            onChange={(e) => changer('hs25', e.target.value)}
          />
        </Champ>
        <Champ libelle="Heures sup à 50 %">
          <Input
            inputMode="decimal"
            value={saisie.hs50}
            onChange={(e) => changer('hs50', e.target.value)}
          />
        </Champ>
        <Champ libelle="Prime (€ brut)">
          <Input
            inputMode="decimal"
            value={saisie.prime}
            onChange={(e) => changer('prime', e.target.value)}
          />
        </Champ>
        <Champ libelle="Retenue absence (€)">
          <Input
            inputMode="decimal"
            value={saisie.absence}
            onChange={(e) => changer('absence', e.target.value)}
          />
        </Champ>
        <Champ libelle="Date de paiement">
          <Input
            type="date"
            value={saisie.datePaie}
            onChange={(e) => changer('datePaie', e.target.value)}
          />
        </Champ>
        <Champ libelle="Congés acquis (jours)">
          <Input
            inputMode="decimal"
            value={saisie.acquis}
            onChange={(e) => changer('acquis', e.target.value)}
          />
        </Champ>
        <Champ libelle="Congés pris (jours)">
          <Input
            inputMode="decimal"
            value={saisie.pris}
            onChange={(e) => changer('pris', e.target.value)}
          />
        </Champ>
      </Grille>
      {suivi && <SuiviBulletin suivi={suivi} />}
      <div className="mt-2 max-h-[48vh] overflow-auto" data-testid="apercu-bulletin">
        <Table>
          <thead>
            <tr>
              {COLONNES_APERCU.map((c, i) => (
                <Th key={c} droite={i > 0}>
                  {c}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {apercu.map((l, i) => {
              const Ligne = l.total ? LigneTotal : 'tr';
              return (
                <Ligne key={i}>
                  {l.cases.map((c, k) => (
                    <Td key={k} droite={k > 0}>
                      {c}
                    </Td>
                  ))}
                </Ligne>
              );
            })}
          </tbody>
        </Table>
      </div>
      <BoutonsFenetre>
        <Button disabled={envoi} onClick={() => void valider()}>
          {confirme ? messagesPaie.remplacer : 'Enregistrer et télécharger le bulletin'}
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}

/** Le numéro, les congés et les cumuls qui seront imprimés sur le bulletin. */
function SuiviBulletin({ suivi }: { suivi: SuiviPaie }) {
  return (
    <>
      <dl
        className="border-border my-2 grid grid-cols-4 gap-x-4 gap-y-2 border p-3 text-sm max-[760px]:grid-cols-2"
        data-testid="suivi-bulletin"
      >
        {resumeSuivi(suivi, eur).map(([titre, valeur]) => (
          <div key={titre}>
            <dt className="text-muted-foreground text-xs">{titre}</dt>
            <dd className="num m-0 font-semibold">{valeur}</dd>
          </div>
        ))}
      </dl>
      {suivi.conges.caisse && (
        <p className="aide">
          Ta convention confie les congés à une caisse (CIBTP) : c&apos;est son compteur qui fait
          foi, celui-ci est indicatif.
        </p>
      )}
      {suivi.aCompleter.length > 0 && (
        <p className="aide alerte">
          Il manque le net imposable ou les heures d&apos;un bulletin recopié (
          {suivi.aCompleter.map((m) => `${m.slice(5)}/${m.slice(0, 4)}`).join(', ')}) : ajoute-les
          avec « Modifier » dans la liste de la paie, sinon ce cumul est marqué « non connu ».
        </p>
      )}
    </>
  );
}

/** Un bulletin recopié du TESE, ou la correction d'un bulletin (`payForm` de la v1). */
function BulletinSimple({ bulletin, fermer }: { bulletin: Bulletin | null; fermer: () => void }) {
  const { d, aujourdhui, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const liste = useId();
  const [saisie, setSaisie] = useState(() => {
    const x = bulletin ?? nouveauBulletinSimple(d, aujourdhui);
    return {
      mois: x.mois ?? '',
      salarie: x.salarie ?? '',
      brut: enTexte(bulletin?.brut),
      net: enTexte(bulletin?.net),
      pas: enTexte(bulletin?.pas),
      cotSal: enTexte(bulletin?.cotSal),
      cotPat: enTexte(bulletin?.cotPat),
      netImp: enTexte(bulletin && imposable(bulletin)),
      heures: enTexte(bulletin && heuresPayees(bulletin)),
      congesAcquis: enTexte(bulletin?.congesAcquis),
      congesPris: enTexte(bulletin?.congesPris),
    };
  });
  const [envoi, setEnvoi] = useState(false);
  const champ = (
    k: keyof typeof saisie,
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });

  return (
    <Fenetre
      titre={bulletin ? 'Modifier le bulletin' : 'Ajouter un bulletin'}
      ouverte
      fermer={fermer}
    >
      <p className="aide">{AIDE_BULLETIN_SIMPLE}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          void valider(enregistrerBulletinSimple(bulletin, saisie))
            .then((ok) => {
              if (ok) fermer();
            })
            .finally(() => setEnvoi(false));
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="Mois">
            <Input type="month" required {...champ('mois')} />
          </Champ>
          <Champ libelle="Salarié">
            <Input list={liste} required {...champ('salarie')} />
          </Champ>
          <Champ libelle="Salaire brut">
            <Input inputMode="decimal" required {...champ('brut')} />
          </Champ>
          <Champ libelle="Net payé au salarié">
            <Input inputMode="decimal" required {...champ('net')} />
          </Champ>
          <Champ libelle="Impôt prélevé à la source">
            <Input inputMode="decimal" {...champ('pas')} />
          </Champ>
          <Champ libelle="Cotisations salariales">
            <Input
              inputMode="decimal"
              placeholder="calculé : brut − net − impôt"
              {...champ('cotSal')}
            />
          </Champ>
          <Champ libelle="Cotisations patronales">
            <Input inputMode="decimal" {...champ('cotPat')} />
          </Champ>
          <Champ libelle="Coût total employeur">
            <Input readOnly tabIndex={-1} value={coutEmployeur(saisie.brut, saisie.cotPat)} />
          </Champ>
        </Grille>
        <p className="aide mt-2">
          Facultatif : ces chiffres servent aux cumuls et aux congés des fiches de paie suivantes.
        </p>
        <Grille colonnes={2}>
          <Champ libelle="Net imposable">
            <Input inputMode="decimal" {...champ('netImp')} />
          </Champ>
          <Champ libelle="Heures payées">
            <Input inputMode="decimal" {...champ('heures')} />
          </Champ>
          <Champ libelle="Congés acquis (jours)">
            <Input inputMode="decimal" placeholder="2,5" {...champ('congesAcquis')} />
          </Champ>
          <Champ libelle="Congés pris (jours)">
            <Input inputMode="decimal" placeholder="0" {...champ('congesPris')} />
          </Champ>
        </Grille>
        <datalist id={liste}>
          {nomsSalaries(d).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <BoutonsFenetre
          droite={
            bulletin && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('paie', bulletin.id)])) {
                    dire(messagesPaie.bulletinSupprime);
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            {bulletin ? 'Enregistrer' : 'Ajouter'}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Les taux et paramètres de paie (`tauxForm` de la v1). */
function ParametresPaie({ fermer }: { fermer: () => void }) {
  const { d, valider } = useDossier();
  const [champs] = useState(() => ficheTaux(d.taux));
  const [saisie, setSaisie] = useState<Record<string, string>>(() =>
    Object.fromEntries(champs.map((c) => [c.cle, c.valeur])),
  );
  const [envoi, setEnvoi] = useState(false);
  const envoyer = (resultat: Parameters<typeof valider>[0]): void => {
    setEnvoi(true);
    void valider(resultat)
      .then((ok) => {
        if (ok) fermer();
      })
      .finally(() => setEnvoi(false));
  };

  return (
    <Fenetre titre="Paramètres de paie" ouverte fermer={fermer} large>
      <p className="aide">{AIDE_TAUX}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(enregistrerTaux(saisie));
        }}
      >
        <Grille colonnes={2}>
          {champs.map((c) => (
            <Champ key={c.cle} libelle={c.libelle}>
              <Input
                type={c.type === 'date' ? 'date' : 'text'}
                inputMode={c.type === 'nombre' ? 'decimal' : undefined}
                value={saisie[c.cle] ?? ''}
                onChange={(e) => setSaisie((s) => ({ ...s, [c.cle]: e.target.value }))}
              />
            </Champ>
          ))}
        </Grille>
        <BoutonsFenetre
          droite={
            <Button
              variant="outline"
              disabled={envoi}
              onClick={() => envoyer(remettreTauxParDefaut())}
            >
              Revenir aux valeurs par défaut
            </Button>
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

/** Retrouver le virement d'un salaire quand il n'a pas été trouvé tout seul. */
export function VirementSalaire({ bulletin, fermer }: { bulletin: Bulletin; fermer: () => void }) {
  const { d, valider } = useDossier();
  const V = useMemo(() => virementsBulletin(d, bulletin), [d, bulletin]);
  const depart = useMemo(() => V.lignes.map((b) => b.id), [V]);
  const propositions = useMemo(() => proposerVirements(d, bulletin), [d, bulletin]);
  const possibles = useMemo(() => virementsPossibles(d, bulletin), [d, bulletin]);
  return (
    <ChoixPaiements
      titre={`Virement du salaire · ${bulletin.salarie ?? ''} · ${(bulletin.mois ?? '').split('-').reverse().join('/')}`}
      du={bulletin.net}
      quoi="Net du bulletin"
      propositions={propositions}
      possibles={possibles}
      depart={depart}
      retirable={V.choisis}
      fermer={fermer}
      valider={(ids) => valider(relierVirements(d, bulletin, ids))}
    />
  );
}

type Ouverte =
  | { type: 'salarie'; salarie: Salarie | null }
  | { type: 'bulletin'; salarie: Salarie }
  | { type: 'simple'; bulletin: Bulletin | null }
  | { type: 'virement'; bulletin: Bulletin }
  | { type: 'taux' }
  | { type: 'dsn'; compte: Extract<ImportDsn, { ok: true }> }
  | null;

/** Sous-onglet Paie : les salariés, puis les bulletins de l'année. */
export function Paie() {
  const { d, y, moi, peut, enregistrer } = useDossier();
  const dire = useMessage();
  const telecharger = useTelechargement();
  const [ouverte, setOuverte] = useState<Ouverte>(null);
  const fermer = (): void => setOuverte(null);
  const salaries = useMemo(() => listeSalaries(d), [d]);
  const E = useMemo(() => ecranPaie(d, y), [d, y]);
  const vide = aucunBulletin(y);

  /** Import d'une DSN : les fiches et les bulletins du mois sont créés d'un coup. */
  const importer = async (fichier: File | undefined): Promise<void> => {
    if (!fichier) return;
    const D = parseDsn(dsnTexte(new Uint8Array(await fichier.arrayBuffer())));
    const administrateur = estAdministrateur(moi);
    const R = importDsn(d, D, fichier.name, nouvelId, administrateur);
    if (!R.ok) {
      dire(R.erreur);
      return;
    }
    if (await enregistrer(enregistrerDsn(d, R, administrateur)))
      setOuverte({ type: 'dsn', compte: R });
  };

  return (
    <div>
      <BarreTitre titre="Salariés et bulletins">
        <Button variant="outline" onClick={() => setOuverte({ type: 'taux' })}>
          Paramètres de paie
        </Button>
        <Button onClick={() => setOuverte({ type: 'salarie', salarie: null })}>
          Nouveau salarié
        </Button>
      </BarreTitre>
      <p className="aide" data-testid="taux-info">
        {tauxInfo(d.taux)}
      </p>
      <div className="mb-7">
        {salaries.length ? (
          <Liste
            nom="salaries"
            colonnes={[
              { titre: 'Salarié' },
              { titre: 'Matricule' },
              { titre: 'Emploi' },
              { titre: 'Salaire de base', droite: true },
              { titre: 'Heures', droite: true },
              { titre: "Taux d'impôt", droite: true },
              { titre: '' },
            ]}
            lignes={salaries.map(({ s, salaireBase, heures, impot }) => ({
              cle: s.id,
              cases: [
                s.nom ?? '',
                s.matricule ?? '',
                s.emploi ?? '',
                eur(salaireBase),
                heures,
                impot,
                '',
              ],
              rendu: [
                <b key="n">{s.nom}</b>,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                <Actions key="a">
                  <Button size="sm" onClick={() => setOuverte({ type: 'bulletin', salarie: s })}>
                    Faire le bulletin
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOuverte({ type: 'salarie', salarie: s })}
                  >
                    Modifier
                  </Button>
                </Actions>,
              ],
            }))}
          />
        ) : (
          <Vide titre={AUCUN_SALARIE.titre}>{AUCUN_SALARIE.texte}</Vide>
        )}
      </div>

      <BarreTitre titre={`Paie ${y}`}>
        <BoutonFichiers
          nom="import-dsn"
          variante="default"
          accept=".dsn,.txt,.edi,.xml,text/plain"
          choisir={(F) => void importer(F[0])}
        >
          Importer une DSN
        </BoutonFichiers>
        <Button variant="outline" onClick={() => setOuverte({ type: 'simple', bulletin: null })}>
          Recopier un bulletin du TESE
        </Button>
      </BarreTitre>
      <p className="aide">
        Fais le bulletin depuis la fiche du salarié : les cotisations sont calculées avec les taux
        en vigueur, le bulletin PDF est téléchargé et la paie passe en comptabilité. La DSN reste à
        déclarer (TESE ou net-entreprises). Tu peux aussi importer le fichier de la DSN fait par EBP
        (ou un autre logiciel de paie) : les fiches salariés et les bulletins du mois sont créés
        tout seuls. Ou recopier un bulletin fait dans le TESE.
      </p>
      {E.lignes.length ? (
        <Liste
          nom="paie"
          colonnes={[
            { titre: 'Mois' },
            { titre: 'Salarié' },
            { titre: 'Brut', droite: true },
            { titre: 'Net payé', droite: true },
            { titre: 'Impôt (PAS)', droite: true },
            { titre: 'Charges sal.', droite: true },
            { titre: 'Charges pat.', droite: true },
            { titre: 'Coût total', droite: true },
            { titre: 'Virement' },
            { titre: '' },
          ]}
          lignes={E.lignes.map(({ x, t, mois, virement, etat, ecart }) => ({
            cle: x.id,
            cases: [
              mois,
              x.salarie ?? '',
              eur(t.brut),
              eur(t.net),
              eur(t.pas),
              eur(t.cotSal),
              eur(t.cotPat),
              eur(t.cout),
              etat.texte + (ecart ? ' ' + ecart.texte : ''),
              '',
            ],
            // le mois se trie dans l'ordre du calendrier, pas de l'alphabet
            tri: [x.mois ?? ''],
            rendu: [
              <b key="m">{mois}</b>,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              <b key="c">{eur(t.cout)}</b>,
              <span key="v">
                <Etiquette e={etat} />
                {ecart && (
                  <>
                    {' '}
                    <Badge variant="no">{ecart.texte}</Badge>
                  </>
                )}
              </span>,
              <Actions key="a">
                {x.genere && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void telecharger(`/bulletins/${encodeURIComponent(x.id)}/pdf`, 'bulletin.pdf')
                    }
                  >
                    PDF
                  </Button>
                )}
                {peut('banque') && (
                  <Button
                    size="sm"
                    variant={virement ? 'outline' : 'default'}
                    aria-label={virement ? 'Changer le virement' : undefined}
                    onClick={() => setOuverte({ type: 'virement', bulletin: x })}
                  >
                    {virement ? 'Virement' : 'Chercher le virement'}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setOuverte({ type: 'simple', bulletin: x })}
                >
                  Modifier
                </Button>
              </Actions>,
            ],
          }))}
          pied={
            <LigneTotal>
              <Td>Total {y}</Td>
              <Td />
              {(
                [
                  ['brut', 'Brut'],
                  ['net', 'Net payé'],
                  ['pas', 'Impôt (PAS)'],
                  ['cotSal', 'Charges sal.'],
                  ['cotPat', 'Charges pat.'],
                  ['cout', 'Coût total'],
                ] as const
              ).map(([k, titre]) => (
                <Td key={k} droite titre={titre}>
                  {eur(E.total[k])}
                </Td>
              ))}
              <Td />
              <Td />
            </LigneTotal>
          }
        />
      ) : (
        <Vide titre={vide.titre}>{vide.texte}</Vide>
      )}

      {ouverte?.type === 'salarie' && <FicheSalarie salarie={ouverte.salarie} fermer={fermer} />}
      {ouverte?.type === 'bulletin' && (
        <BulletinSalarie salarie={ouverte.salarie} fermer={fermer} />
      )}
      {ouverte?.type === 'simple' && <BulletinSimple bulletin={ouverte.bulletin} fermer={fermer} />}
      {ouverte?.type === 'virement' && (
        <VirementSalaire bulletin={ouverte.bulletin} fermer={fermer} />
      )}
      {ouverte?.type === 'taux' && <ParametresPaie fermer={fermer} />}
      {ouverte?.type === 'dsn' && (
        <Fenetre titre={ouverte.compte.titre} ouverte fermer={fermer}>
          <p className="aide">
            Les fiches salariés sont mises à jour et les bulletins sont faits d&apos;après la DSN.
            Télécharge chaque bulletin avec le bouton PDF de la liste.
          </p>
          <p className="font-medium" data-testid="resume-dsn">
            {resumeImportDsn(ouverte.compte.lignes)}
          </p>
          {ouverte.compte.tauxAt && (
            <p data-testid="taux-at-dsn">
              Taux accident du travail de la société : {tauxLisible(ouverte.compte.tauxAt.apres)},
              comme dans la DSN (avant : {tauxLisible(ouverte.compte.tauxAt.avant)}).
            </p>
          )}
          <ul className="my-2 list-disc pl-5" data-testid="compte-rendu-dsn">
            {ouverte.compte.lignes.map((l, i) => (
              <li key={i}>
                {l.message}
                {l.avis?.map((a) => (
                  <span key={a} className="aide block">
                    {a}
                  </span>
                ))}
              </li>
            ))}
          </ul>
          <p className="note">
            S&apos;il y a un écart, c&apos;est souvent un taux propre à ta convention ou à ton
            contrat de prévoyance : vérifie-les dans la fiche du salarié et dans les paramètres de
            paie.
          </p>
          <Button onClick={fermer}>Fermer</Button>
        </Fenetre>
      )}
    </div>
  );
}
