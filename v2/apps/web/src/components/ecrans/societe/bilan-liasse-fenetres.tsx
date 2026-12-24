'use client';

import {
  type Associe,
  type ChampDepart,
  type DocumentLu,
  type LectureStatuts,
  type MoyenLecture,
  type PropositionDepart,
  type ReponseLue,
  type SaisieAssocie,
  type SaisieCapital,
  type SoldeTiers,
  type SourceFiscale,
  CLOTURES,
  capitalConnu,
  clotureLisible,
  controleDepart,
  enregistrerAssocie,
  enregistrerCapital,
  enregistrerDepart,
  enregistrerNouvelle,
  enregistrerStatuts,
  eur,
  ficheAssocie,
  ficheCapital,
  frDate,
  manqueAssocie,
  messagesAssocie,
  natureDe,
  nomAssocie,
  num,
  ouvYear,
  pourcentage,
  proposerStatuts,
  reponsesEnClair,
  retirerAssocie,
  sansAssocies,
  versementCapital,
} from '@compta/engine';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { Actions, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';

/** « Lu par l'IA », « Lu sur une photo » : plus la lecture est incertaine, plus il faut vérifier. */
const CONSEIL: Readonly<Record<MoyenLecture, string>> = {
  texte: 'Voici ce qui a été lu. Vérifie, corrige si besoin, puis enregistre.',
  ocr: 'Voici ce qui a été lu sur ton document scanné : il peut y avoir des erreurs, vérifie chaque ligne avant d’enregistrer.',
  ia: 'Voici ce que l’IA a lu dans ton document : vérifie chaque ligne avant d’enregistrer.',
};

/** Un envoi à la fois : le bouton est grisé pendant l'enregistrement. */
export function useEnvoi(): [boolean, (travail: () => Promise<unknown>) => void] {
  const [envoi, setEnvoi] = useState(false);
  return [
    envoi,
    (travail) => {
      setEnvoi(true);
      void travail().finally(() => setEnvoi(false));
    },
  ];
}

// ───────────── Capital et exercice ─────────────

function ChampsCapital({
  saisie,
  changer,
  avant = {},
}: {
  saisie: SaisieCapital;
  changer: (s: SaisieCapital) => void;
  avant?: Partial<Record<keyof SaisieCapital, string>>;
}) {
  const champ = (
    k: keyof SaisieCapital,
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => changer({ ...saisie, [k]: e.target.value }),
  });
  const ancien = (k: keyof SaisieCapital): ReactNode =>
    avant[k] && <span className="aide mt-1 block font-normal">Avant : {avant[k]}</span>;
  const autreJour = saisie.cloture && !CLOTURES.some(([v]) => v === saisie.cloture);
  return (
    <Grille colonnes={2}>
      <Champ libelle="Forme de la société (SAS, SARL…)">
        <Input
          required
          maxLength={200}
          value={saisie.forme}
          onChange={(e) => {
            const forme = e.target.value;
            // une SAS a des actions, une SARL des parts : le choix suit la forme
            changer({ ...saisie, forme, nature: natureDe(forme) });
          }}
        />
      </Champ>
      <Champ libelle="Capital social (€)">
        <Input inputMode="decimal" placeholder="ex. 5 000" {...champ('capital')} />
        {ancien('capital')}
      </Champ>
      {!sansAssocies(saisie.forme) && (
        <>
          <Champ libelle="Le capital est divisé en">
            <Select {...champ('nature')}>
              <option value="actions">actions (SAS, SASU, SA)</option>
              <option value="parts">parts sociales (SARL, EURL, SCI…)</option>
            </Select>
          </Champ>
          <Champ
            libelle={saisie.nature === 'parts' ? 'Nombre total de parts' : "Nombre total d'actions"}
          >
            <Input inputMode="numeric" placeholder="ex. 500" {...champ('parts')} />
            {ancien('parts')}
          </Champ>
        </>
      )}
      <Champ libelle="Clôture de l'exercice, chaque année">
        <Select {...champ('cloture')}>
          <option value="">à choisir</option>
          {CLOTURES.map(([v, texte]) => (
            <option key={v} value={v}>
              {texte}
            </option>
          ))}
          {autreJour && <option value={saisie.cloture}>{clotureLisible(saisie.cloture)}</option>}
        </Select>
        {ancien('cloture')}
      </Champ>
      <Champ libelle="Fin du premier exercice (si la société est récente)">
        <Input type="date" {...champ('premierExercice')} />
      </Champ>
    </Grille>
  );
}

export function FenetreCapital({ fermer }: { fermer: () => void }) {
  const { d, valider } = useDossier();
  const [saisie, setSaisie] = useState(() => ficheCapital(d));
  const [envoi, envoyer] = useEnvoi();
  return (
    <Fenetre titre="Capital et exercice" ouverte fermer={fermer}>
      <p className="aide">
        Tout est écrit dans tes statuts. Le capital est repris sur tes factures et dans ton bilan.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(async () => {
            if (await valider(enregistrerCapital(d, saisie))) fermer();
          });
        }}
      >
        <ChampsCapital saisie={saisie} changer={setSaisie} />
        <BoutonsFenetre>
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

// ───────────── Associés ─────────────

export function FenetreAssocie({ rang, fermer }: { rang: number | null; fermer: () => void }) {
  const { d, aujourdhui, valider } = useDossier();
  const [saisie, setSaisie] = useState<SaisieAssocie>(() =>
    ficheAssocie(rang === null ? undefined : d.fiscal.associes?.[rang]),
  );
  const [envoi, envoyer] = useEnvoi();
  const champ = (
    k: keyof SaisieAssocie,
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });
  const societe = saisie.genre === 'societe';
  const mot = d.fiscal.nature === 'parts' ? 'parts' : "d'actions";
  return (
    <Fenetre titre={rang === null ? 'Ajouter un associé' : 'Associé'} ouverte fermer={fermer}>
      <p className="aide">
        La liasse demande l&apos;identité complète de chaque associé qui a au moins 10 % du capital.
        En dessous, le nom et le nombre de {mot.replace("d'", '')} suffisent.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(async () => {
            if (await valider(enregistrerAssocie(d, rang, saisie, aujourdhui))) fermer();
          });
        }}
      >
        <Segments
          libelle="Type d'associé"
          choix={[
            ['personne', 'Une personne'],
            ['societe', 'Une société'],
          ]}
          valeur={societe ? 'societe' : 'personne'}
          choisir={(genre) => setSaisie((s) => ({ ...s, genre }))}
        />
        <Grille colonnes={2}>
          {societe ? (
            <>
              <Champ libelle="Nom de la société">
                <Input required maxLength={200} {...champ('nom')} />
              </Champ>
              <Champ libelle="Forme juridique">
                <Input maxLength={60} placeholder="ex. SARL" {...champ('forme')} />
              </Champ>
              <Champ libelle="SIREN">
                <Input inputMode="numeric" {...champ('siren')} />
              </Champ>
            </>
          ) : (
            <>
              <Champ libelle="Civilité">
                <Select {...champ('titre')}>
                  <option value="M">M.</option>
                  <option value="MME">Mme</option>
                </Select>
              </Champ>
              <Champ libelle="Nom de naissance">
                <Input required maxLength={200} {...champ('nom')} />
              </Champ>
              <Champ libelle="Prénom">
                <Input maxLength={200} {...champ('prenom')} />
              </Champ>
              <Champ libelle="Nom d'usage (s'il est différent)">
                <Input maxLength={200} {...champ('nomUsage')} />
              </Champ>
              <Champ libelle="Date de naissance">
                <Input type="date" {...champ('naissance')} />
              </Champ>
              <Champ libelle="Ville de naissance">
                <Input maxLength={200} {...champ('naissanceCommune')} />
              </Champ>
              <Champ libelle="Département de naissance">
                <Input maxLength={5} placeholder="ex. 69" {...champ('naissanceDep')} />
              </Champ>
              <Champ libelle="Pays de naissance">
                <Input maxLength={100} {...champ('naissancePays')} />
              </Champ>
            </>
          )}
          <Champ libelle={`Nombre ${mot === 'parts' ? 'de parts' : mot}`}>
            <Input required inputMode="numeric" {...champ('parts')} />
          </Champ>
        </Grille>
        <Grille colonnes={2}>
          <Champ libelle="Numéro dans la rue">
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
                texte="Retirer cet associé"
                confirmer="Confirmer le retrait"
                supprimer={async () => {
                  const ok = await valider({
                    ok: true,
                    modifications: [retirerAssocie(d, rang)],
                    message: messagesAssocie.supprime,
                  });
                  if (ok) fermer();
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

/** Les associés, leur part du capital et ce qui manque pour la liasse. */
export function TableAssocies({
  associes,
  parts,
  ouvrir,
  nom,
}: {
  associes: readonly Associe[];
  parts: number;
  ouvrir?: (rang: number) => void;
  nom: string;
}) {
  return (
    <Table empile data-testid={nom}>
      <thead>
        <tr>
          <Th>Associé</Th>
          <Th droite>Parts ou actions</Th>
          <Th droite>Part du capital</Th>
          <Th>Pour la liasse</Th>
          {ouvrir && <Th />}
        </tr>
      </thead>
      <tbody>
        {associes.map((a, i) => {
          const manque = manqueAssocie(a, parts);
          const p = pourcentage(a, parts);
          return (
            <tr key={i}>
              <Td titre="Associé">
                <b>{nomAssocie(a) || 'Sans nom'}</b>
              </Td>
              <Td droite titre="Parts ou actions">
                {num(a.parts).toLocaleString('fr-FR')}
              </Td>
              <Td droite titre="Part du capital">
                {p === null ? '' : p.toLocaleString('fr-FR') + ' %'}
              </Td>
              <Td titre="Pour la liasse" className={manque.length ? 'text-destructive' : ''}>
                {manque.length ? 'Il manque : ' + manque.join(', ') : 'Complet'}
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
          );
        })}
      </tbody>
    </Table>
  );
}

// ───────────── Statuts lus ─────────────

export function FenetreStatuts({
  lecture,
  moyen,
  doc,
  fermer,
}: {
  lecture: LectureStatuts;
  moyen: MoyenLecture;
  doc: DocumentLu;
  fermer: () => void;
}) {
  const { d, valider } = useDossier();
  const [P] = useState(() => proposerStatuts(d, lecture));
  const [saisie, setSaisie] = useState(P.saisie);
  const deja = d.fiscal.associes?.length ?? 0;
  // des associés déjà enregistrés (et peut-être complétés) ne sont remplacés que si on le demande
  const [prendre, setPrendre] = useState(deja === 0);
  const [envoi, envoyer] = useEnvoi();
  const n = lecture.associes.length;
  return (
    <Fenetre titre="Ce que disent tes statuts" ouverte fermer={fermer} large>
      <p className="aide">{CONSEIL[moyen]}</p>
      {P.absents.length > 0 && (
        <p className="aide alerte" data-testid="statuts-absents">
          Pas trouvé dans le document : {P.absents.join(', ')}. Complète-le si tu le connais.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(async () => {
            const associes = prendre ? lecture.associes : null;
            if (await valider(enregistrerStatuts(d, saisie, associes, doc))) fermer();
          });
        }}
      >
        <ChampsCapital saisie={saisie} changer={setSaisie} avant={P.avant} />
        {n > 0 && !sansAssocies(saisie.forme) && (
          <>
            <h3 className="mt-2 mb-2">{n > 1 ? `${n} associés trouvés` : '1 associé trouvé'}</h3>
            <TableAssocies
              associes={lecture.associes}
              parts={num(saisie.parts)}
              nom="associes-trouves"
            />
            <ChampCase className="mt-3">
              <Checkbox checked={prendre} onChange={(e) => setPrendre(e.target.checked)} />
              {deja
                ? `Remplacer ${deja > 1 ? `les ${deja} associés déjà enregistrés` : "l'associé déjà enregistré"}`
                : 'Enregistrer ces associés (tu pourras les compléter ensuite)'}
            </ChampCase>
          </>
        )}
        <p className="aide">Le document sera aussi rangé dans l&apos;onglet Documents.</p>
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            Tout enregistrer
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

// ───────────── Bilan de départ ─────────────

export function FenetreDepart({
  proposition,
  origine,
  tiers,
  reponses,
  doc,
  conseil,
  fermer,
}: {
  proposition: PropositionDepart;
  origine: SourceFiscale;
  tiers: readonly SoldeTiers[];
  /** Ce que le document répond aux questions de la liasse. */
  reponses: readonly ReponseLue[];
  doc: DocumentLu | null;
  conseil: string;
  fermer: () => void;
}) {
  const { d, valider } = useDossier();
  const [annee, setAnnee] = useState(String(proposition.annee));
  const [saisie, setSaisie] = useState<Partial<Record<ChampDepart, string>>>(() =>
    Object.fromEntries(proposition.champs.map((c) => [c.cle, c.valeur])),
  );
  const [envoi, envoyer] = useEnvoi();
  const an = Number(annee) || proposition.annee;
  const controle = controleDepart(d, an, saisie);
  const lu = proposition.champs.some((c) => c.detail);
  // après une lecture, seules les lignes qui portent un montant sont montrées d'abord
  const [toutes, setToutes] = useState(!lu);
  const lignes = proposition.champs.filter((c) => toutes || c.valeur || c.avant);
  const clients = tiers.filter((t) => t.compte === '411').length;
  const fournisseurs = tiers.filter((t) => t.compte === '401').length;
  const compte = (n: number, mot: string): string => `${n} ${mot}${n > 1 ? 's' : ''}`;
  return (
    <Fenetre titre="Bilan de départ" ouverte fermer={fermer} large>
      <p className="aide">{conseil}</p>
      {proposition.alertes.map((a) => (
        <p key={a} className="aide alerte">
          {a}
        </p>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          envoyer(async () => {
            if (await valider(enregistrerDepart(d, origine, an, saisie, tiers, doc, reponses)))
              fermer();
          });
        }}
      >
        <Champ libelle="Premier exercice suivi ici : au 1er janvier" className="max-w-[320px]">
          <Input
            type="number"
            min={2000}
            max={2100}
            required
            value={annee}
            onChange={(e) => setAnnee(e.target.value)}
          />
        </Champ>
        <Table data-testid="depart-montants">
          <thead>
            <tr>
              <Th>Ligne du bilan</Th>
              <Th>Montant (€)</Th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((c) => (
              <tr key={c.cle} className="[&>td]:py-1.5 [&>td]:align-middle">
                <Td>
                  <label htmlFor={'depart-' + c.cle}>{c.libelle}</label>
                  {(c.detail || c.avant) && (
                    <span className="text-muted-foreground block text-[13px]">
                      {[c.detail, c.avant && `avant : ${c.avant}`].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </Td>
                <Td className="max-tel:w-[130px] w-[190px]">
                  <Input
                    id={'depart-' + c.cle}
                    inputMode="decimal"
                    className="text-right"
                    value={saisie[c.cle] ?? ''}
                    onChange={(e) => setSaisie((s) => ({ ...s, [c.cle]: e.target.value }))}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        {lignes.length < proposition.champs.length && (
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setToutes(true)}>
            Afficher les lignes vides
          </Button>
        )}
        <p
          className={controle.equilibre ? 'aide mt-3' : 'aide alerte mt-3'}
          data-testid="controle-depart"
        >
          {controle.texte}
        </p>
        {tiers.length > 0 && (
          <p className="aide">
            Aussi repris : ce que te doivent {compte(clients, 'client')} et ce que tu dois à{' '}
            {compte(fournisseurs, 'fournisseur')}.
          </p>
        )}
        {reponses.length > 0 && (
          <p className="aide" data-testid="depart-reponses">
            Aussi repris pour la liasse : {reponsesEnClair(reponses).join(', et ')}.
          </p>
        )}
        <BoutonsFenetre>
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

/** Les façons de remplir le bilan de départ, quand il est encore vide. */
export function FenetreChoix({ boutons, fermer }: { boutons: ReactNode; fermer: () => void }) {
  return (
    <Fenetre titre="Ton bilan de départ" ouverte fermer={fermer}>
      <p className="aide">
        C&apos;est la photo de ta société le jour où le logiciel commence à compter : ce
        qu&apos;elle a, et ce qu&apos;elle doit. Choisis ce que tu as sous la main.
      </p>
      <div className="mb-4 flex flex-wrap gap-2.5">{boutons}</div>
      <BoutonsFenetre>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}

/** Société créée cette année : une seule question, avec la réponse déjà proposée. */
export function FenetreNouvelle({ capital, fermer }: { capital: () => void; fermer: () => void }) {
  const { d, y, valider } = useDossier();
  const [annee, setAnnee] = useState(() =>
    /^\d{4}/.test(String(d.cfg.creation ?? ''))
      ? String(d.cfg.creation).slice(0, 4)
      : String(ouvYear(d, y)),
  );
  const an = Number(annee) || y;
  const V = versementCapital(d, an);
  const deja = d.ouv.nouvelle === 'oui';
  const [choix, setChoix] = useState<'oui' | 'non' | ''>(
    deja ? (num(d.ouv.capitalNonVerse) ? 'oui' : 'non') : '',
  );
  const reponse = choix || (V ? 'oui' : 'non');
  const [envoi, envoyer] = useEnvoi();
  const montant = capitalConnu(d);
  return (
    <Fenetre titre="Société qui vient d'être créée" ouverte fermer={fermer}>
      <p className="aide">
        Pas besoin d&apos;ancien bilan : au départ, ta société n&apos;a que son capital.
      </p>
      {!montant ? (
        <>
          <p>Il me faut d&apos;abord le capital de ta société. Il est écrit dans tes statuts.</p>
          <BoutonsFenetre>
            <Button onClick={capital}>Taper le capital</Button>
            <Button variant="outline" onClick={fermer}>
              Annuler
            </Button>
          </BoutonsFenetre>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            envoyer(async () => {
              if (await valider(enregistrerNouvelle(d, an, reponse === 'oui'))) fermer();
            });
          }}
        >
          <Champ libelle="Année de création" className="max-w-[220px]">
            <Input
              type="number"
              min={2000}
              max={2100}
              required
              value={annee}
              onChange={(e) => setAnnee(e.target.value)}
            />
          </Champ>
          <p className="mb-2 text-sm font-medium">
            Vois-tu l&apos;arrivée du capital ({eur(montant)}) dans les relevés de banque importés
            ici ?
          </p>
          <Segments
            libelle="Capital visible en banque"
            choix={[
              ['oui', 'Oui'],
              ['non', 'Non'],
            ]}
            valeur={reponse}
            choisir={setChoix}
          />
          <p className="aide" data-testid="versement-capital">
            {V
              ? `J'ai trouvé ${eur(V.montant)} reçus le ${frDate(V.date)}.`
              : `Je ne vois pas ce versement dans tes opérations de ${an}.`}{' '}
            {reponse === 'oui'
              ? "Dans Banque, cette opération doit être classée en « Apport ou retrait d'associé »."
              : 'Le capital sera compté comme déjà en banque au départ.'}
          </p>
          <BoutonsFenetre>
            <Button type="submit" disabled={envoi}>
              Enregistrer
            </Button>
            <Button variant="outline" onClick={fermer}>
              Annuler
            </Button>
          </BoutonsFenetre>
        </form>
      )}
    </Fenetre>
  );
}
