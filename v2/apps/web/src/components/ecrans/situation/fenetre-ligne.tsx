'use client';

import {
  JOURNAUX_BIS,
  type JournalBis,
  type LigneBis,
  type PartSaisie,
  accLab,
  apercuBis,
  enregistrerBis,
  enseigneDe,
  eur,
  memeEnseigne,
  messagesBis,
  num,
  numeroPris,
  r2,
  retirerBis,
  validerComme,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { type PartTapee, changerPart, enPart, enTexte, lirePart } from '@/lib/saisie-bis';
import { cn } from '@/lib/utils';
import { ChoixRecup, ChoixTaux } from './champs';

/** Ce que la fenêtre montre en s'ouvrant. */
export interface DepartLigne {
  date: string;
  libelle: string;
  montant: number;
  journal: JournalBis;
  numero: string;
  parts: readonly PartSaisie[];
  /** Pourquoi cette répartition est proposée. */
  raison?: string;
}

const NOUVELLE: PartTapee = { compte: '', libelle: '', ttc: '', taux: 0, tva: '', recup: 'oui' };

/** Une ligne de Banque bis : sa répartition sur un ou plusieurs comptes, avec la TVA de chacun. */
export function FenetreLigne({
  ligne,
  depart,
  fermer,
  fait,
}: {
  /** `null` : une ligne à créer. */
  ligne: LigneBis | null;
  depart: DepartLigne;
  fermer: () => void;
  fait: (id: string | null) => void;
}) {
  const { d, moi, enregistrer } = useDossier();
  const dire = useMessage();
  const [date, setDate] = useState(depart.date);
  const [libelle, setLibelle] = useState(depart.libelle);
  const [montant, setMontant] = useState(() => enTexte(Math.abs(depart.montant)));
  const [depense, setDepense] = useState(depart.montant <= 0);
  const [journal, setJournal] = useState<JournalBis>(depart.journal);
  const [numero, setNumero] = useState(depart.numero);
  const [note, setNote] = useState(ligne?.note ?? '');
  const [S, setS] = useState<PartTapee[]>(() =>
    depart.parts.length ? depart.parts.map(enPart) : [NOUVELLE],
  );
  const [memes, setMemes] = useState(false);
  const [garde, setGarde] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const total = r2(Math.abs(num(montant)));
  const seule = S.length === 1;
  const lues = S.map(lirePart);
  const reste = seule ? 0 : r2(total - lues.reduce((s, p) => s + p.ttc, 0));
  const autres = useMemo(() => (ligne ? memeEnseigne(d, ligne) : []), [d, ligne]);

  const saisie = {
    date,
    libelle,
    montant: depense ? -total || 0 : total,
    journal,
    parts: seule ? lues.map((p) => ({ ...p, ttc: total })) : lues,
    numero,
    note,
  };
  const essai = enregistrerBis(ligne, saisie);
  const premiere = essai.ok ? essai.modifications[0] : undefined;
  const donnees = premiere && 'donnees' in premiere ? premiere.donnees : null;
  const cle = JSON.stringify(donnees);
  const ecritures = useMemo(
    () => (donnees ? apercuBis(d, { ...ligne, ...donnees, id: ligne?.id ?? 'apercu' }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `cle` résume ce qui est tapé
    [d, ligne, cle],
  );

  const changer = (i: number, suite: Partial<PartTapee>): void =>
    setS((X) => X.map((p, k) => (k === i ? changerPart(p, suite, libelle) : p)));
  const changerMontant = (texte: string): void => {
    setMontant(texte);
    if (seule) changer(0, { ttc: enTexte(r2(Math.abs(num(texte)))) });
  };

  const enregistrerTout = async (): Promise<void> => {
    if (!essai.ok) {
      setErreur(essai.message);
      return;
    }
    const n = numero.trim();
    const pris = n ? numeroPris(d, n, ligne?.id) : undefined;
    if (pris && garde !== n) {
      setErreur(messagesBis.numeroPris(n, pris));
      setGarde(n);
      return;
    }
    setEnvoi(true);
    const ids = await enregistrer([
      ...essai.modifications,
      ...(memes ? validerComme(saisie.parts, autres) : []),
    ]);
    setEnvoi(false);
    if (!ids) return;
    dire(memes ? messagesBis.validees(1 + autres.length) : messagesBis.enregistree);
    fait(ligne?.id ?? ids[0] ?? null);
  };

  return (
    <Fenetre titre={ligne ? 'Ventiler la ligne' : 'Nouvelle ligne'} ouverte fermer={fermer} large>
      {depart.raison && !ligne?.validee && (
        <p className="aide mt-0" role="status">
          Proposition à valider : {depart.raison}.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrerTout();
        }}
      >
        <fieldset disabled={moi.lecture} className="m-0 border-0 p-0">
          <div className="max-tel:grid-cols-2 grid grid-cols-[160px_minmax(0,1fr)_130px_150px] gap-x-2.5">
            <Champ libelle="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Champ>
            <Champ libelle="Nom" className="max-tel:col-span-2 max-tel:order-first">
              <Input maxLength={500} value={libelle} onChange={(e) => setLibelle(e.target.value)} />
            </Champ>
            <Champ libelle="Montant payé">
              <Input
                inputMode="decimal"
                className="text-right"
                value={montant}
                onChange={(e) => changerMontant(e.target.value)}
              />
            </Champ>
            <Champ libelle="Sens">
              <Select
                value={depense ? 'D' : 'C'}
                onChange={(e) => setDepense(e.target.value === 'D')}
              >
                <option value="D">Dépense</option>
                <option value="C">Encaissement</option>
              </Select>
            </Champ>
          </div>
          <div className="border-border mt-2 border-t pt-4">
            {S.map((p, i) => (
              <div
                key={i}
                data-testid="part"
                className={cn(
                  'max-tel:grid-cols-2 grid gap-x-2.5',
                  seule
                    ? 'grid-cols-[minmax(0,1fr)_90px_100px_170px]'
                    : 'border-border mb-3 grid-cols-[minmax(0,1fr)_110px_90px_100px_170px_auto] border-b',
                )}
              >
                <Champ libelle="Compte" className="max-tel:col-span-2">
                  <ChoixCompte
                    libelle={`Compte de la ligne ${i + 1}`}
                    className="w-full min-w-0"
                    valeur={p.compte}
                    changer={(v) => changer(i, { compte: v })}
                  />
                </Champ>
                {!seule && (
                  <Champ libelle="Montant">
                    <Input
                      inputMode="decimal"
                      className="text-right"
                      aria-label={`Montant de la ligne ${i + 1}`}
                      value={p.ttc}
                      onChange={(e) => changer(i, { ttc: e.target.value })}
                    />
                  </Champ>
                )}
                <Champ libelle="Taux">
                  <ChoixTaux
                    libelle={`Taux de TVA de la ligne ${i + 1}`}
                    valeur={p.taux}
                    changer={(taux) => changer(i, { taux })}
                  />
                </Champ>
                <Champ libelle="TVA">
                  <Input
                    inputMode="decimal"
                    className="text-right"
                    aria-label={`TVA de la ligne ${i + 1}`}
                    value={p.tva}
                    onChange={(e) => changer(i, { tva: e.target.value })}
                  />
                </Champ>
                <Champ libelle="Récupération">
                  <ChoixRecup
                    libelle={`TVA récupérée de la ligne ${i + 1}`}
                    part={p}
                    changer={(recup) => changer(i, { recup })}
                  />
                </Champ>
                {!seule && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="tel:mt-7 mb-3"
                    aria-label={`Retirer la ligne ${i + 1}`}
                    onClick={() => setS((X) => X.filter((_, k) => k !== i))}
                  >
                    ✕
                  </Button>
                )}
                {!seule && (
                  <Champ libelle="Libellé (facultatif)" className="col-span-full">
                    <Input
                      maxLength={300}
                      value={p.libelle}
                      onChange={(e) => changer(i, { libelle: e.target.value })}
                    />
                  </Champ>
                )}
              </div>
            ))}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setS((X) => {
                    const base = seule ? X.map((p) => ({ ...p, ttc: enTexte(total) })) : X;
                    return [...base, { ...NOUVELLE, ttc: enTexte(Math.max(0, reste)) }];
                  })
                }
              >
                Répartir sur un compte de plus
              </Button>
              <span className={cn(reste && 'alerte')} data-testid="reste-bis">
                {reste ? messagesBis.reste(reste) : `${eur(total)} répartis`}
              </span>
            </div>
          </div>
          <Grille colonnes={3}>
            <Champ libelle="N° de pièce">
              <Input
                maxLength={40}
                placeholder="donné tout seul"
                value={numero}
                onChange={(e) => setNumero(e.target.value)}
              />
            </Champ>
            {!ligne && (
              <Champ libelle="Où">
                <Select value={journal} onChange={(e) => setJournal(e.target.value as JournalBis)}>
                  {JOURNAUX_BIS.map(([j, nom]) => (
                    <option key={j} value={j}>
                      {nom}
                    </option>
                  ))}
                </Select>
              </Champ>
            )}
            <Champ libelle="Note (facultative)">
              <Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Champ>
          </Grille>
          {autres.length > 0 && (
            <ChampCase>
              <Checkbox checked={memes} onChange={(e) => setMemes(e.target.checked)} />
              Ranger et valider pareil{' '}
              {autres.length > 1 ? `les ${autres.length} autres lignes` : 'l’autre ligne'} «{' '}
              {enseigneDe(ligne?.libelle)} » pas encore validée{autres.length > 1 ? 's' : ''}
            </ChampCase>
          )}
        </fieldset>
        <h3 className="mt-4 mb-1 text-sm font-semibold">Écritures comptables</h3>
        {ecritures.length ? (
          <div data-testid="ecritures-bis">
            <Table>
              <thead>
                <tr>
                  <Th>Compte</Th>
                  <Th droite>Débit</Th>
                  <Th droite>Crédit</Th>
                </tr>
              </thead>
              <tbody>
                {ecritures.map((e, i) => (
                  <tr key={i}>
                    <Td>
                      <b>{e.c}</b> {accLab(e.c)}
                    </Td>
                    <Td droite>{e.de ? eur(e.de) : ''}</Td>
                    <Td droite>{e.cr ? eur(e.cr) : ''}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <p className="aide m-0">{essai.ok ? '' : essai.message}</p>
        )}
        {erreur && (
          <p className="aide alerte mt-3 mb-0" role="alert">
            {erreur}
          </p>
        )}
        {moi.lecture ? (
          <BoutonsFenetre>
            <Button type="button" variant="outline" onClick={fermer}>
              Fermer
            </Button>
          </BoutonsFenetre>
        ) : (
          <div className="mt-4">
            <BoutonsFenetre
              droite={
                ligne && (
                  <BoutonSupprimer
                    texte="Retirer la ligne"
                    confirmer="Confirmer : la retirer"
                    supprimer={async () => {
                      if (!(await enregistrer(retirerBis(ligne)))) return;
                      dire(messagesBis.retiree);
                      fait(null);
                    }}
                  />
                )
              }
            >
              <Button type="submit" disabled={envoi}>
                {garde && garde === numero.trim()
                  ? 'Garder ce numéro et enregistrer'
                  : ligne && !ligne.validee
                    ? 'Enregistrer et valider'
                    : 'Enregistrer'}
              </Button>
              <Button type="button" variant="outline" onClick={fermer}>
                Annuler
              </Button>
            </BoutonsFenetre>
          </div>
        )}
      </form>
    </Fenetre>
  );
}
