'use client';

import {
  type EncaissementPropose,
  type Facture,
  type LigneBanque,
  encaissementsPossibles,
  encaissementsProposes,
  etatVente,
  eur,
  facturesPayees,
  facturesPourVirement,
  frDate,
  groupePropose,
  marquerPayee,
  montantPour,
  proposerEncaissements,
  recu,
  refuserEncaissement,
  reglementVente,
  relierEncaissements,
  relierFactures,
  remarqueReglement,
  remettreAEncaisser,
  repartirEncaissements,
} from '@compta/engine';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { ChoixPaiements } from '@/components/choix-paiements';
import { Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

const nomFacture = (f: Facture): string => `Facture ${f.numero || 'sans numéro'}`;

/** Choisir le ou les virements qui ont payé une facture de vente. */
export function FenetreEncaissements({
  facture: f,
  fermer,
}: {
  facture: Facture;
  fermer: () => void;
}) {
  const { d, aujourdhui, valider, enregistrer } = useDossier();
  const R = useMemo(() => repartirEncaissements(d), [d]);
  const { du, lignes, reste } = useMemo(() => reglementVente(d, f, R), [d, f, R]);
  const propositions = useMemo(() => proposerEncaissements(d, f, R), [d, f, R]);
  const possibles = useMemo(() => encaissementsPossibles(d, f, R), [d, f, R]);
  const depart = useMemo(() => lignes.map((l) => l.b.id), [lignes]);
  const groupe = useMemo(
    () => (lignes.length ? null : groupePropose(propositions, du, 'nom du client', recu)),
    [propositions, du, lignes],
  );
  const montant = useCallback((b: LigneBanque) => montantPour(R, f, b), [R, f]);
  return (
    <ChoixPaiements
      titre={`Paiement de la facture ${f.numero ?? ''} · ${f.client ?? ''}`}
      du={du}
      quoi="Total de la facture"
      propositions={propositions}
      possibles={possibles}
      depart={depart}
      montant={montant}
      groupe={groupe}
      valider={(ids) => valider(relierEncaissements(d, f, ids))}
      autre={
        f.payee || !reste
          ? undefined
          : {
              nom: lignes.length ? 'Reste payé sans virement' : 'Payée sans virement',
              faire: async () => !!(await enregistrer([marquerPayee(f.id, aujourdhui)])),
            }
      }
      fermer={fermer}
    >
      <p className="aide mt-0">
        Coche le virement de ton client, ou plusieurs s&apos;il a payé en plusieurs fois. S&apos;il
        n&apos;a pas tout payé, la facture garde ce qui reste à payer.
      </p>
    </ChoixPaiements>
  );
}

/** Le paiement d'une facture : le total, ce qui est arrivé, ce qui reste, et les virements. */
export function BlocEncaissement({ facture: f }: { facture: Facture }) {
  const { d, moi, peut, aujourdhui, valider, enregistrer } = useDossier();
  const relie = peut('banque');
  const [ouverte, setOuverte] = useState(false);
  const R = useMemo(() => reglementVente(d, f), [d, f]);
  if (R.du <= 0) return null;
  const remarque = remarqueReglement(f, R);
  const chiffres: [string, number, boolean][] = [
    ['Total TTC', R.du, false],
    ['Reçu en banque', R.total, false],
    ['Reste à payer', R.reste, R.reste > 0],
  ];
  return (
    <section
      className="border-border mt-4 mb-5 rounded-md border p-4 text-sm"
      data-testid="paiement-facture"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0">Paiement</h3>
        <Etiquette e={etatVente(f, R, aujourdhui)} />
      </div>
      <dl className="m-0 grid grid-cols-3 gap-3">
        {chiffres.map(([nom, montant, fort]) => (
          <div key={nom}>
            <dt className="text-muted-foreground text-xs">{nom}</dt>
            <dd className={`num m-0 text-base ${fort ? 'font-bold' : ''}`}>{eur(montant)}</dd>
          </div>
        ))}
      </dl>
      {R.lignes.length > 0 && (
        <ul className="border-border mt-3 mb-0 list-none border-t p-0 pt-2">
          {R.lignes.map(({ b, part }) => (
            <li key={b.id} className="flex items-baseline justify-between gap-3 py-1">
              <span className="min-w-0 break-words">
                {frDate(b.date)} · {b.libelle}
                {part !== recu(b) && (
                  <span className="text-muted-foreground block text-xs">
                    sa part d&apos;un virement de {eur(recu(b))}
                  </span>
                )}
              </span>
              <b className="num shrink-0 whitespace-nowrap">{eur(part)}</b>
            </li>
          ))}
        </ul>
      )}
      {remarque && <p className="alerte mt-3 mb-0">{remarque}</p>}
      {!moi.lecture && (
        <div className="mt-3 flex flex-wrap gap-2">
          {relie ? (
            <Button
              size="sm"
              variant={R.lignes.length && !R.reste ? 'outline' : 'default'}
              onClick={() => setOuverte(true)}
            >
              {!R.lignes.length
                ? 'Relier un paiement'
                : R.reste
                  ? 'Ajouter un paiement'
                  : 'Changer le paiement'}
            </Button>
          ) : (
            !f.payee &&
            R.reste > 0 && (
              <Button size="sm" onClick={() => void enregistrer([marquerPayee(f.id, aujourdhui)])}>
                Elle est payée
              </Button>
            )
          )}
          {remarque && (
            <Button size="sm" variant="outline" onClick={() => void valider(remettreAEncaisser(f))}>
              Remettre à encaisser
            </Button>
          )}
        </div>
      )}
      {ouverte && <FenetreEncaissements facture={f} fermer={() => setOuverte(false)} />}
    </section>
  );
}

/** Choisir la ou les factures qu'un virement a payées. */
export function FenetreFacturesVirement({
  virement: b,
  fermer,
}: {
  virement: LigneBanque;
  fermer: () => void;
}) {
  const { d, valider } = useDossier();
  const L = useMemo(() => facturesPourVirement(d, b), [d, b]);
  const [choisies, setChoisies] = useState<ReadonlySet<string>>(() => new Set(facturesPayees(b)));
  const [envoi, setEnvoi] = useState(false);
  const dejaRelie = facturesPayees(b).length > 0;
  const total = L.filter((x) => choisies.has(x.f.id)).reduce((s, x) => s + x.manque, 0);
  const ecart = Math.round((recu(b) - total) * 100) / 100;
  const basculer = (id: string): void =>
    setChoisies((C) => {
      const S = new Set(C);
      if (!S.delete(id)) S.add(id);
      return S;
    });
  const enregistrer = (ids: string[]): void => {
    setEnvoi(true);
    void valider(relierFactures(d, b, ids))
      .then((ok) => ok && fermer())
      .finally(() => setEnvoi(false));
  };
  return (
    <Fenetre titre="Quelle facture paie ce virement ?" ouverte fermer={fermer}>
      <p className="mt-0 mb-3">
        <b className="break-words">{b.libelle}</b>
        <br />
        {eur(recu(b))} reçus le {frDate(b.date)}
      </p>
      {L.length === 0 ? (
        <p className="aide">Aucune facture de ce client n&apos;attend de paiement.</p>
      ) : (
        <ul
          className="border-border m-0 max-h-[42vh] list-none overflow-auto border p-0"
          data-testid="choix-factures"
        >
          {L.map(({ f, manque, raisons }) => (
            <li key={f.id} className="border-border border-b last:border-b-0">
              <label className="hover:bg-muted flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={choisies.has(f.id)}
                  onChange={() => basculer(f.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium break-words">
                    {nomFacture(f)} · {f.client}
                  </span>
                  <span className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    {frDate(f.date)}
                    {raisons.map((r) => (
                      <Badge key={r} variant="ok">
                        {r}
                      </Badge>
                    ))}
                  </span>
                </span>
                <b className="num whitespace-nowrap">{eur(manque)}</b>
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="my-3" data-testid="ecart-factures" role="status">
        {!choisies.size
          ? 'Coche la facture, ou plusieurs si le virement en paie plusieurs.'
          : ecart === 0
            ? 'Le compte est bon.'
            : ecart > 0
              ? `Il y a ${eur(ecart)} de plus que ces factures.`
              : `Il restera ${eur(-ecart)} à payer.`}
      </p>
      <BoutonsFenetre
        droite={
          dejaRelie && (
            <Button variant="outline" disabled={envoi} onClick={() => enregistrer([])}>
              Retirer le lien
            </Button>
          )
        }
      >
        <Button disabled={envoi || !choisies.size} onClick={() => enregistrer([...choisies])}>
          Relier
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </Fenetre>
  );
}

function LigneProposee({ p }: { p: EncaissementPropose }) {
  const { societeId, d, valider } = useDossier();
  const [envoi, setEnvoi] = useState(false);
  const deja = useMemo(() => reglementVente(d, p.f).lignes.map((l) => l.b.id), [d, p.f]);
  const envoyer = (r: ReturnType<typeof relierEncaissements>): void => {
    setEnvoi(true);
    void valider(r).finally(() => setEnvoi(false));
  };
  return (
    <li className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
      <div className="min-w-0 flex-[1_1_300px]">
        <b className="block break-words">{p.b.libelle || 'Sans libellé'}</b>
        <span className="text-sm">
          {eur(p.montant)} le {frDate(p.b.date)} : c&apos;est le paiement de la{' '}
          <Link href={adressePage(societeId, 'ventes', 'facture', p.f.id)}>
            facture {p.f.numero || 'sans numéro'}
          </Link>{' '}
          de <b>{p.f.client}</b> ?
        </span>
        <span className="text-muted-foreground block text-[13px]">
          Trouvé : {p.raison}
          {p.reste > 0 && ` · il resterait ${eur(p.reste)} à payer`}
        </span>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={envoi}
          onClick={() => envoyer(relierEncaissements(d, p.f, [...deja, p.b.id]))}
        >
          Oui, relier
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={envoi}
          onClick={() => envoyer(refuserEncaissement(p.f, p.b.id))}
        >
          Non
        </Button>
      </div>
    </li>
  );
}

/** Lignes montrées d'un coup : les suivantes arrivent quand on a répondu aux premières. */
const LOT = 5;

/** Les virements qui semblent payer une facture, à confirmer d'un clic. */
export function PaiementsARelier({ client }: { client?: string }) {
  const { d, peut } = useDossier();
  const L = useMemo(() => encaissementsProposes(d, client), [d, client]);
  if (!peut('banque') || !peut('ventes') || !L.length) return null;
  return (
    <Card data-testid="paiements-a-relier">
      <h3 className="mb-1">
        {L.length > 1 ? `${L.length} paiements à relier ?` : 'Un paiement à relier ?'}
      </h3>
      <p className="aide mb-1">
        Ces virements ressemblent au paiement d&apos;une facture. Si tu dis oui, la facture montre
        ce qui est payé et ce qui reste.
      </p>
      <ul className="m-0 list-none p-0">
        {L.slice(0, LOT).map((p) => (
          <LigneProposee key={p.f.id + p.b.id} p={p} />
        ))}
      </ul>
      {L.length > LOT && (
        <p className="aide mt-2 mb-0">Et {L.length - LOT} de plus, après ceux-là.</p>
      )}
    </Card>
  );
}
