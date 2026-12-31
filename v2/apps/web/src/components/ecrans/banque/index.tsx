'use client';

import {
  ajouterRegle,
  eur,
  numeroCompte,
  relevesParMois,
  retirerRegle,
  texteCompte,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { PageBoite } from '@/components/boite/page-boite';
import { ChoixCompte } from '@/components/choix-compte';
import { OperationsARegarder } from '@/components/espace/operations';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { ConnexionQonto } from './import-banque';
import { DetailOperation } from './operation';
import { ImporterReleve, Transactions } from './transactions';
import { ReglageCarburant } from './tva-recuperee';

const MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Les opérations importées, mois par mois. */
function Releves() {
  const { d, y } = useDossier();
  const L = useMemo(() => relevesParMois(d, y), [d, y]);
  return (
    <>
      <BarreTitre titre="Relevés bancaires" sousTitre={`Les opérations importées en ${y}`}>
        <ImporterReleve />
      </BarreTitre>
      <p className="aide">
        Dépose ton relevé en CSV ou en PDF, téléchargé depuis ton espace bancaire. Le CSV est le
        plus fiable ; pour un PDF, tu vérifies les lignes avant l&apos;import. Les lignes déjà
        importées ne sont pas ajoutées deux fois.
      </p>
      {L.length ? (
        <Liste
          nom="releves"
          colonnes={[
            { titre: 'Mois' },
            { titre: 'Opérations', droite: true },
            { titre: 'Débit', droite: true },
            { titre: 'Crédit', droite: true },
            { titre: 'À rapprocher', droite: true },
          ]}
          lignes={L.map((m) => ({
            cle: m.mois,
            tri: [m.mois + '-01'],
            cases: [
              MOIS.format(new Date(m.mois + '-01T00:00:00Z')),
              String(m.n),
              eur(m.debit),
              eur(m.credit),
              String(m.aRapprocher),
            ],
          }))}
        />
      ) : (
        <Vide titre={`Aucune opération en ${y}`}>Importe un relevé pour commencer.</Vide>
      )}
    </>
  );
}

/** Les règles de classement : « si le libellé contient ce mot, propose ce compte ». */
function Regles() {
  const { d, moi, valider } = useDossier();
  const [mot, setMot] = useState('');
  const [compte, setCompte] = useState('');
  const regles = d.cfg.regles ?? [];
  return (
    <>
      <BarreTitre titre="Règles" />
      <p className="aide">
        Quand le libellé d&apos;une opération contient ce mot, ce compte est proposé dans
        Transactions. Tu gardes la main : rien n&apos;est classé sans ton accord.
      </p>
      {!moi.lecture && (
        <Card className="mt-0 mb-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void valider(ajouterRegle(d.cfg, mot, numeroCompte(compte))).then((ok) => {
                if (!ok) return;
                setMot('');
                setCompte('');
              });
            }}
          >
            <Grille>
              <Champ libelle="Mot du libellé bancaire">
                <Input
                  value={mot}
                  maxLength={60}
                  placeholder="ex. station service"
                  onChange={(e) => setMot(e.target.value)}
                />
              </Champ>
              <Champ libelle="Compte à proposer">
                <ChoixCompte
                  libelle="Compte à proposer"
                  valeur={compte}
                  changer={setCompte}
                  className="w-full min-w-0"
                />
              </Champ>
            </Grille>
            <Button type="submit">Ajouter la règle</Button>
          </form>
        </Card>
      )}
      {regles.length ? (
        <Liste
          nom="regles"
          colonnes={[
            { titre: 'Si le libellé contient' },
            { titre: 'Compte proposé' },
            { titre: '' },
          ]}
          lignes={regles.map((r) => ({
            cle: r.mot,
            cases: [r.mot, texteCompte(r.compte), ''],
            rendu: [
              undefined,
              undefined,
              !moi.lecture && (
                <Actions key="a">
                  <BoutonSupprimer
                    petit
                    texte="Retirer"
                    confirmer="Confirmer"
                    supprimer={async () => {
                      await valider(retirerRegle(d.cfg, r.mot));
                    }}
                  />
                </Actions>
              ),
            ],
          }))}
        />
      ) : (
        <Vide titre="Aucune règle">
          Les propositions viennent déjà de tes classements précédents ; une règle passe avant.
        </Vide>
      )}
      <ReglageCarburant />
    </>
  );
}

/** Onglet Banque : les transactions, les relevés, les comptes reliés et les règles. */
export function EcranBanque({ chemin }: { chemin: readonly string[] }) {
  const { societeId, simple, moi, d } = useDossier();
  const [partie = '', id = ''] = chemin;
  // un client qui regarde seulement sa banque n'a rien à y régler
  const regle = !(simple && moi.lecture);
  const page = (regle ? ['releves', 'comptes', 'regles'] : ['releves']).includes(partie)
    ? partie
    : '';
  const adresse = (...suite: string[]): string => adressePage(societeId, 'banque', ...suite);
  return (
    <PageBoite
      nom="Banque"
      page={page}
      menu={[
        {
          page: '',
          nom: regle ? 'Transactions' : 'Opérations',
          adresse: adresse(),
          compteur: regle ? d.banque.filter((b) => !b.lien).length : undefined,
        },
        { page: 'releves', nom: 'Relevés bancaires', adresse: adresse('releves') },
        ...(regle
          ? [
              { page: 'comptes', nom: 'Comptes', adresse: adresse('comptes') },
              { page: 'regles', nom: 'Règles', adresse: adresse('regles') },
            ]
          : []),
      ]}
    >
      {page === '' &&
        (!regle ? (
          <OperationsARegarder />
        ) : partie === 'operation' && id ? (
          <DetailOperation key={id} id={id} />
        ) : (
          <Transactions />
        ))}
      {page === 'releves' && <Releves />}
      {page === 'comptes' && (
        <>
          <BarreTitre titre="Comptes" sousTitre="Les comptes reliés à ta banque et leur solde" />
          <ConnexionQonto />
          <p className="aide">
            Ta banque n&apos;est pas Qonto ? Importe ses relevés dans « Relevés bancaires » : toutes
            les opérations se retrouvent dans Transactions.
          </p>
        </>
      )}
      {page === 'regles' && <Regles />}
    </PageBoite>
  );
}
