'use client';

import {
  type Achat,
  type Recuperation,
  type RecuperationAchat,
  type ResultatSaisie,
  achatsTropDeduits,
  deduireTvaAchat,
  eur,
  frDate,
  recuperationAchat,
  suivreRegleTva,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

/** La raison donnée par le moteur, en une phrase. */
const phraseTva = (note: string): string =>
  note ? note.charAt(0).toUpperCase() + note.slice(1) + '.' : '';

/** Un bouton qui enregistre, et qu'on ne presse pas deux fois. */
function Decider({ texte, faire }: { texte: string; faire: () => ResultatSaisie }) {
  const { valider } = useDossier();
  const [envoi, setEnvoi] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={envoi}
      onClick={() => {
        setEnvoi(true);
        void valider(faire()).finally(() => setEnvoi(false));
      }}
    >
      {texte}
    </Button>
  );
}

/**
 * Un billet de train, une nuit d'hôtel ou un plein : combien de TVA est déduit, pourquoi pas tout, et
 * de quoi en décider autrement.
 */
export function EncartTva({
  R: { lue, permise, deduite, note },
  choisie = true,
  deduire,
}: {
  R: Pick<RecuperationAchat, 'lue' | 'permise' | 'deduite'> & Pick<Recuperation, 'note'>;
  /** Un montant qui ne suit pas la règle a été choisi ; sinon il date d'avant elle. */
  choisie?: boolean;
  /** Absent tant que rien n'est enregistré : l'encart explique seulement. */
  deduire?: (tva: number) => ResultatSaisie;
}) {
  const { moi } = useDossier();
  const suitLaRegle = deduite === permise;
  return (
    <section
      aria-label="TVA récupérée"
      data-testid="tva-recuperee"
      className="border-border mt-4 border p-3 text-sm"
    >
      <p className="m-0">
        TVA de la facture : {eur(lue)} · <b>déduite : {eur(deduite)}</b>
      </p>
      <p className="aide mt-1 mb-0">
        {!suitLaRegle && choisie && 'Tu as choisi ce montant. '}
        {phraseTva(note)}
      </p>
      {deduire && !moi.lecture && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!suitLaRegle && (
            <Decider texte={`Suivre la règle (${eur(permise)})`} faire={() => deduire(permise)} />
          )}
          {suitLaRegle && deduite !== lue && (
            <Decider texte={`Tout récupérer (${eur(lue)})`} faire={() => deduire(lue)} />
          )}
          {!suitLaRegle && !choisie && (
            <Decider texte={`Garder ${eur(deduite)}`} faire={() => deduire(deduite)} />
          )}
        </div>
      )}
    </section>
  );
}

/** Le même encart pour un achat ou une note de frais ; rien quand toute la TVA se récupère. */
export function TvaAchat({ achat, nouveau = false }: { achat: Achat; nouveau?: boolean }) {
  const { d } = useDossier();
  const R = recuperationAchat(d.cfg, achat);
  if (achat.avoir || (R.permise === R.lue && R.deduite === R.lue)) return null;
  return (
    <EncartTva
      R={R}
      choisie={achat.tvaFacture != null}
      deduire={nouveau ? undefined : (tva) => deduireTvaAchat(d, achat, tva)}
    />
  );
}

/**
 * Dans un formulaire : la TVA à déduire, sous celle de la facture. Elle suit la règle tant qu'on n'y
 * tape rien. Rien n'est montré quand toute la TVA se récupère.
 */
export function ChampTvaDeduite({
  permise,
  lue,
  note,
  tapee,
  changer,
}: Pick<RecuperationAchat, 'permise' | 'lue' | 'note'> & {
  /** Ce qui a été tapé, ou `null` pour suivre la règle. */
  tapee: string | null;
  changer: (tapee: string | null) => void;
}) {
  if (permise === lue && tapee === null) return null;
  return (
    <div data-testid="tva-deduite">
      <Champ libelle="TVA à déduire (€)" className="max-w-[240px]">
        <Input
          inputMode="decimal"
          value={tapee ?? permise.toFixed(2).replace('.', ',')}
          onChange={(e) => changer(e.target.value)}
        />
      </Champ>
      <p className="aide">
        {phraseTva(note)} Le reste va dans la dépense.
        {tapee !== null && (
          <>
            {' '}
            <Button variant="outline" size="sm" onClick={() => changer(null)}>
              Suivre la règle ({eur(permise)})
            </Button>
          </>
        )}
      </p>
    </div>
  );
}

/** Onglet Achats : ceux d'avant la règle, qui déduisent plus de TVA qu'elle ne permet. */
export function AchatsTropDeduits() {
  const { societeId, d, moi } = useDossier();
  const L = useMemo(() => achatsTropDeduits(d), [d]);
  if (moi.lecture || !L.length) return null;
  const s = L.length > 1 ? 's' : '';
  return (
    <Card className="mt-0 mb-5" data-testid="achats-trop-deduits">
      <CardTitle className="mt-0 mb-1">
        {L.length} achat{s} récupère{L.length > 1 ? 'nt' : ''} trop de TVA
      </CardTitle>
      <p className="aide mb-1">
        Train, hôtel, carburant : leur TVA ne se récupère pas en entier. Si elle est déjà dans une
        déclaration, vois l&apos;écart avec ton comptable.
      </p>
      <ul className="m-0 max-h-[320px] list-none overflow-y-auto p-0">
        {L.map(({ a, ...R }) => (
          <li
            key={a.id}
            className="border-border flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b py-3 last:border-b-0"
          >
            <span className="min-w-0 flex-[1_1_300px] text-sm">
              <Link href={adressePage(societeId, 'achats', 'achat', a.id)} className="font-bold">
                {a.fournisseur || 'Sans nom'}
              </Link>{' '}
              · {frDate(a.date)}
              <span className="text-muted-foreground block">
                TVA déduite : {eur(R.deduite)} · permise : {eur(R.permise)}
              </span>
            </span>
            <span className="flex gap-2">
              <Decider texte="Corriger" faire={() => deduireTvaAchat(d, a, R.permise)} />
              <Decider texte="Garder" faire={() => deduireTvaAchat(d, a, R.deduite)} />
            </span>
          </li>
        ))}
      </ul>
      {L.length > 1 && (
        <p className="mt-3 mb-0">
          <Decider texte={`Corriger les ${L.length}`} faire={() => suivreRegleTva(d)} />
        </p>
      )}
    </Card>
  );
}
