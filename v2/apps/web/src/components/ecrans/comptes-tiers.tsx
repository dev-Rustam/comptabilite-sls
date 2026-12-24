'use client';

import {
  type CompteTiers,
  type LigneSolde,
  type PaiementTiers,
  type ResultatSaisie,
  REMARQUE_SANS_ENCAISSEMENT,
  type SensTiers,
  TEXTES_TIERS,
  cleTiers,
  comptesTiers,
  enregistrerSoldes,
  eur,
  frDate,
  lignesSoldes,
  mettreAuNom,
  nomsTiers,
  paiementsSansNom,
  payeesSansBanque,
  refuserReglement,
  reglementsDAvant,
  totalSoldes,
} from '@compta/engine';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre } from '@/components/outils';
import { Tuiles } from '@/components/phrase';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

const ONGLET = { clients: 'ventes', fournisseurs: 'achats' } as const;

/** L'adresse du compte d'un client ou d'un fournisseur. */
export const adresseCompte = (societeId: string, sens: SensTiers, cle: string): string =>
  adressePage(societeId, ONGLET[sens], 'compte', cle);

/** Le nom d'un client ou d'un fournisseur, qui ouvre son compte. */
export function LienCompte({ sens, nom }: { sens: SensTiers; nom: string }) {
  const { societeId } = useDossier();
  return (
    <Link href={adresseCompte(societeId, sens, cleTiers(nom) || nom)} className="font-bold">
      {nom}
    </Link>
  );
}

/** Une avance s'écrit en toutes lettres : un montant négatif ne dit rien à personne. */
const resteEnClair = (c: CompteTiers): string =>
  c.reste < 0 ? `Avance de ${eur(-c.reste)}` : c.reste ? eur(c.reste) : 'Soldé';

/** Ce que chaque client devait, ou ce qui était dû à chaque fournisseur, au 1er janvier du départ. */
function FenetreSoldes({ sens, fermer }: { sens: SensTiers; fermer: () => void }) {
  const { d, valider } = useDossier();
  const [L, setL] = useState<LigneSolde[]>(() => lignesSoldes(d, sens));
  const [envoi, setEnvoi] = useState(false);
  const noms = useId();
  const T = totalSoldes(d, sens, L);
  const un = TEXTES_TIERS[sens].un;
  const changer = (i: number, plus: Partial<LigneSolde>): void =>
    setL((x) => x.map((l, k) => (k === i ? { ...l, ...plus } : l)));
  return (
    <Fenetre titre="Soldes de départ" ouverte fermer={fermer}>
      <p className="aide">
        {sens === 'clients'
          ? 'Écris ce que chaque client te devait encore au départ.'
          : 'Écris ce que tu devais encore à chaque fournisseur au départ.'}{' '}
        Ton bilan de départ compte {eur(T.total)} en tout.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          void valider(enregistrerSoldes(d, sens, L))
            .then((ok) => ok && fermer())
            .finally(() => setEnvoi(false));
        }}
      >
        <Table data-testid="soldes-depart">
          <thead>
            <tr>
              <Th>{un.charAt(0).toUpperCase() + un.slice(1)}</Th>
              <Th>Montant (€)</Th>
            </tr>
          </thead>
          <tbody>
            {L.map((l, i) => (
              <tr key={i} className="[&>td]:py-1.5">
                <Td>
                  <Input
                    aria-label={`Nom, ligne ${i + 1}`}
                    list={noms}
                    maxLength={200}
                    value={l.nom}
                    onChange={(e) => changer(i, { nom: e.target.value })}
                  />
                </Td>
                <Td className="max-tel:w-[120px] w-[170px]">
                  <Input
                    aria-label={`Montant, ligne ${i + 1}`}
                    inputMode="decimal"
                    className="text-right"
                    value={l.montant}
                    onChange={(e) => changer(i, { montant: e.target.value })}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <datalist id={noms}>
          {nomsTiers(d, sens).map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <div className="mt-2.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setL((x) => [...x, { nom: '', montant: '' }])}
          >
            Ajouter une ligne
          </Button>
        </div>
        <p className="aide mt-3" role="status">
          {T.manque > 0
            ? `Il reste ${eur(T.manque)} sans nom.`
            : T.manque < 0
              ? `Il y a ${eur(-T.manque)} de trop.`
              : 'Ça tombe juste.'}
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
    </Fenetre>
  );
}

/** Un paiement à mettre au nom de quelqu'un : proposé, ou à choisir. */
function LignePaiement({ p, sens, sur }: { p: PaiementTiers; sens: SensTiers; sur: boolean }) {
  const { d, valider } = useDossier();
  const [nom, setNom] = useState(p.nom);
  const [envoi, setEnvoi] = useState(false);
  const noms = useId();
  const envoyer = (r: ResultatSaisie): void => {
    setEnvoi(true);
    void valider(r).finally(() => setEnvoi(false));
  };
  return (
    <li className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
      <div className="min-w-0 flex-[1_1_300px]">
        <b className="block break-words">{p.b.libelle || 'Sans libellé'}</b>
        <span className="text-sm">
          {eur(p.montant)} le {frDate(p.b.date)}
          {sur && (
            <>
              {' '}
              : c&apos;est ce {sens === 'clients' ? 'que' : 'qui était dû à'} <b>{p.nom}</b>
              {sens === 'clients' ? ' te devait au départ' : ' au départ'} ?
            </>
          )}
        </span>
        {sur && (
          <span className="text-muted-foreground block text-[13px]">Trouvé : {p.raison}</span>
        )}
      </div>
      {sur ? (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={envoi}
            onClick={() => envoyer(mettreAuNom(d, sens, p.b.id, nom))}
          >
            Oui, c&apos;est ça
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={envoi}
            onClick={() => envoyer(refuserReglement(p.b.id))}
          >
            Non
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            envoyer(mettreAuNom(d, sens, p.b.id, nom));
          }}
        >
          <Input
            aria-label={`Nom du ${TEXTES_TIERS[sens].un} pour ${p.b.libelle ?? 'ce paiement'}`}
            list={noms}
            maxLength={200}
            className="w-[200px] px-2 py-1.5 text-sm"
            placeholder={`Nom du ${TEXTES_TIERS[sens].un}`}
            value={nom}
            onChange={(e) => setNom(e.target.value)}
          />
          <datalist id={noms}>
            {nomsTiers(d, sens).map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          <Button type="submit" size="sm" variant="outline" disabled={envoi || !nom.trim()}>
            Valider
          </Button>
        </form>
      )}
    </li>
  );
}

/** La liste des comptes : départ, facturé, payé et reste dû de chacun. */
export function ComptesTiers({ sens }: { sens: SensTiers }) {
  const { societeId, d, y, moi } = useDossier();
  const [soldes, setSoldes] = useState(false);
  const C = useMemo(() => comptesTiers(d, sens, y), [d, sens, y]);
  const proposes = useMemo(() => reglementsDAvant(d, sens, y), [d, sens, y]);
  const sansNom = useMemo(() => paiementsSansNom(d, sens, y), [d, sens, y]);
  const nonEncaissees = useMemo(
    () => (sens === 'clients' ? payeesSansBanque(d).size : 0),
    [d, sens],
  );
  const T = TEXTES_TIERS[sens];
  const peut = !moi.lecture;
  const s = nonEncaissees > 1 ? 's' : '';

  return (
    <div data-testid={`comptes-${sens}`}>
      <BarreTitre titre={T.titre} sousTitre={T.aide}>
        {peut && !!C.departBilan && (
          <Button variant="outline" onClick={() => setSoldes(true)}>
            Soldes de départ
          </Button>
        )}
      </BarreTitre>
      {C.comptes.length === 0 ? (
        <Vide titre={`Aucun compte ${T.un} en ${y}`}>
          {sens === 'clients'
            ? 'Ils se créent tout seuls avec tes factures.'
            : 'Ils se créent tout seuls avec tes achats.'}
        </Vide>
      ) : (
        <>
          <Tuiles
            haut
            tuiles={[
              { libelle: T.du, valeur: eur(C.du), note: `au 31 décembre ${y}` },
              { libelle: T.avances, valeur: eur(C.avances) },
            ]}
          />
          {C.commeLeBilan && (
            <p className="aide mt-2.5" data-testid="comme-le-bilan">
              Il reste {eur(C.total.reste)} en tout, comme dans ton bilan au 31 décembre {y}.
            </p>
          )}
          {!!C.departSansDetail && (
            <Card data-testid="depart-sans-detail">
              <h3 className="mb-2">Qui devait quoi au départ ?</h3>
              <p className="aide">
                Ton bilan de départ compte {eur(Math.abs(C.departSansDetail))}{' '}
                {sens === 'clients' ? 'à recevoir de clients' : 'à payer à des fournisseurs'}, sans
                dire lesquels. Avec les noms, le logiciel reconnaît leurs paiements et ton bilan est
                plus juste.
              </p>
              {peut && <Button onClick={() => setSoldes(true)}>Donner le détail</Button>}
            </Card>
          )}
          {proposes.length > 0 && (
            <Card data-testid="reglements-avant">
              <h3 className="mb-1">Factures d&apos;avant : bien ça ?</h3>
              <p className="aide mb-1">
                Ces paiements ressemblent à des factures d&apos;avant ton bilan de départ. Si tu dis
                oui, ils ne comptent plus en {sens === 'clients' ? 'ventes' : 'charges'} une seconde
                fois.
              </p>
              <ul className="m-0 list-none p-0">
                {proposes.map((p) => (
                  <LignePaiement key={p.b.id} p={p} sens={sens} sur />
                ))}
              </ul>
            </Card>
          )}
          {sansNom.length > 0 && (
            <Card data-testid="paiements-sans-nom">
              <h3 className="mb-1">Paiements sans nom</h3>
              <p className="aide mb-1">
                {sens === 'clients' ? 'De quel client viennent-ils ?' : 'À quel fournisseur ?'}
              </p>
              <ul className="m-0 list-none p-0">
                {sansNom.map((p) => (
                  <LignePaiement key={p.b.id} p={p} sens={sens} sur={false} />
                ))}
              </ul>
            </Card>
          )}
          {nonEncaissees > 0 && (
            <p className="aide mt-4" data-testid="non-encaissees">
              {nonEncaissees} facture{s} marquée{s} payée{s} {s ? "n'ont" : "n'a"} pas
              d&apos;encaissement relié en banque : {s ? 'elles restent dues' : 'elle reste due'}{' '}
              ici et dans le bilan.{' '}
              <Link href={adressePage(societeId, 'justificatifs', 'controles')}>
                Voir et corriger
              </Link>
            </p>
          )}
          <Liste
            nom={`comptes-${sens}`}
            className="mt-5"
            colonnes={[
              { titre: T.un.charAt(0).toUpperCase() + T.un.slice(1) },
              { titre: `Au 1er janvier ${y}`, droite: true },
              { titre: 'Facturé', droite: true },
              { titre: 'Payé', droite: true },
              { titre: 'Reste dû', droite: true },
            ]}
            lignes={C.comptes.map((c) => ({
              cle: c.cle,
              cases: [c.nom, eur(c.depart), eur(c.facture), eur(c.paye), eur(c.reste)],
              rendu: [
                <Link
                  key="n"
                  href={adresseCompte(societeId, sens, c.cle)}
                  className={c.genre === 'tiers' ? 'font-bold' : undefined}
                >
                  {c.nom}
                </Link>,
                undefined,
                undefined,
                undefined,
                <span key="r" className={c.reste > 0 ? 'font-bold' : 'text-muted-foreground'}>
                  {resteEnClair(c)}
                </span>,
              ],
            }))}
            pied={
              <LigneTotal>
                <Td>Total</Td>
                <Td droite titre={`Au 1er janvier ${y}`}>
                  {eur(C.total.depart)}
                </Td>
                <Td droite titre="Facturé">
                  {eur(C.total.facture)}
                </Td>
                <Td droite titre="Payé">
                  {eur(C.total.paye)}
                </Td>
                <Td droite titre="Reste dû">
                  {eur(C.total.reste)}
                </Td>
              </LigneTotal>
            }
          />
        </>
      )}
      {soldes && <FenetreSoldes sens={sens} fermer={() => setSoldes(false)} />}
    </div>
  );
}

const decoder = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Le compte d'un client ou d'un fournisseur, ligne par ligne, avec le reste dû après chacune. */
export function DetailCompte({ sens, cle }: { sens: SensTiers; cle: string }) {
  const { societeId, d, y } = useDossier();
  const C = useMemo(() => comptesTiers(d, sens, y), [d, sens, y]);
  const nonEncaissees = useMemo(() => payeesSansBanque(d), [d]);
  const T = TEXTES_TIERS[sens];
  const c = C.comptes.find((x) => x.cle === cle || x.cle === decoder(cle));
  const retour = adressePage(societeId, ONGLET[sens], 'comptes');
  const adresse = (m: CompteTiers['mouvements'][number]): string | null => {
    if (m.collection === 'factures') return adressePage(societeId, 'ventes', 'facture', m.id);
    if (m.collection === 'achats') return adressePage(societeId, 'achats', 'achat', m.id);
    return null;
  };
  const remarque = (m: CompteTiers['mouvements'][number]): ReactNode =>
    m.collection === 'factures' &&
    nonEncaissees.has(m.id) && (
      <span className="alerte block text-[13px]">{REMARQUE_SANS_ENCAISSEMENT}</span>
    );

  return (
    <div data-testid="compte-tiers">
      <Button asChild variant="outline" size="sm" className="mb-3">
        <Link href={retour}>
          <ArrowLeft aria-hidden className="size-4" /> {T.titre}
        </Link>
      </Button>
      {!c ? (
        <Vide titre={`Rien sur ce compte en ${y}`}>Change d&apos;année en haut de la page.</Vide>
      ) : (
        <>
          <h2>{c.nom}</h2>
          <Tuiles
            haut
            tuiles={[
              { libelle: `Au 1er janvier ${y}`, valeur: eur(c.depart) },
              { libelle: 'Facturé', valeur: eur(c.facture) },
              { libelle: 'Payé', valeur: eur(c.paye) },
              c.reste < 0
                ? { libelle: 'Avance ou trop-payé', valeur: eur(-c.reste) }
                : { libelle: 'Reste dû', valeur: eur(c.reste) },
            ]}
          />
          <Liste
            nom={`compte-${sens}`}
            nue
            className="mt-5"
            colonnes={[
              { titre: 'Date' },
              { titre: 'Opération' },
              { titre: 'Facturé', droite: true },
              { titre: 'Payé', droite: true },
              { titre: 'Reste dû', droite: true },
            ]}
            lignes={[
              ...(c.depart
                ? [
                    {
                      cle: 'depart',
                      cases: [
                        `01/01/${y}`,
                        y === C.y0 ? 'Repris du bilan de départ' : `Reste de ${y - 1}`,
                        '',
                        '',
                        eur(c.depart),
                      ],
                    },
                  ]
                : []),
              ...c.mouvements.map((m, i) => {
                const vers = adresse(m);
                return {
                  cle: String(i),
                  cases: [
                    frDate(m.date),
                    m.libelle,
                    m.facture ? eur(m.facture) : '',
                    m.paye ? eur(m.paye) : '',
                    eur(m.solde),
                  ],
                  rendu: [
                    undefined,
                    <div key="l">
                      {vers ? <Link href={vers}>{m.libelle}</Link> : m.libelle}
                      {remarque(m)}
                    </div>,
                  ],
                };
              }),
            ]}
          />
        </>
      )}
    </div>
  );
}
