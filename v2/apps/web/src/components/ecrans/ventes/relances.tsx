'use client';

import {
  AUCUNE_RELANCE,
  type Facture,
  eur,
  frDate,
  messagesRelance,
  noterRelance,
  relances,
  texteRelance,
} from '@compta/engine';
import { useMemo, useRef, useState } from 'react';
import { Liste } from '@/components/liste';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Fenetre } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';

/** Le message de relance à copier dans un email (`relForm` de la v1). */
export function FenetreRelance({ facture, fermer }: { facture: Facture; fermer: () => void }) {
  const { d, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const [modele] = useState(() => texteRelance(d, facture));
  const [texte, setTexte] = useState(modele.texte);
  const zone = useRef<HTMLTextAreaElement>(null);

  const copier = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(texte);
      dire(messagesRelance.copie);
    } catch {
      zone.current?.select();
      dire(messagesRelance.copieImpossible);
    }
  };
  const noter = async (): Promise<void> => {
    const r = noterRelance(facture, aujourdhui);
    if (await enregistrer(r.modifications)) {
      dire(r.message);
      fermer();
    }
  };

  return (
    <Fenetre titre={`Relancer ${facture.client ?? ''}`} ouverte fermer={fermer}>
      <p className="aide">
        {modele.email && (
          <>
            Email du client : <b>{modele.email}</b>.{' '}
          </>
        )}
        {messagesRelance.conseil}
      </p>
      <Champ libelle="Message">
        <Textarea ref={zone} rows={14} value={texte} onChange={(e) => setTexte(e.target.value)} />
      </Champ>
      <div className="flex flex-wrap gap-2.5">
        <Button variant="outline" onClick={() => void copier()}>
          Copier le message
        </Button>
        <Button onClick={() => void noter()}>Noter la relance d&apos;aujourd&apos;hui</Button>
        <Button variant="outline" onClick={fermer}>
          Fermer
        </Button>
      </div>
    </Fenetre>
  );
}

/** Les factures impayées après leur échéance, à relancer. */
export function Relances() {
  const { d, aujourdhui } = useDossier();
  const [ouverte, setOuverte] = useState<Facture | null>(null);
  const R = useMemo(() => relances(d, aujourdhui), [d, aujourdhui]);

  return (
    <div>
      <h2>Relances</h2>
      {R.lignes.length === 0 ? (
        <Vide titre={AUCUNE_RELANCE.titre}>{AUCUNE_RELANCE.texte}</Vide>
      ) : (
        <>
          <p className="aide">{R.phrase}</p>
          <Liste
            nom="relances"
            colonnes={[
              { titre: 'Client' },
              { titre: 'Facture' },
              { titre: 'Reste à payer', droite: true },
              { titre: 'Retard', droite: true },
              { titre: 'Dernière relance' },
              { titre: '' },
            ]}
            lignes={R.lignes.map((l) => ({
              cle: l.f.id,
              cases: [
                l.f.client,
                `${l.f.numero ?? ''} · échéance ${frDate(l.f.echeance)}`,
                eur(l.reste),
                l.retard,
                l.derniere,
                '',
              ],
              rendu: [
                <b key="c">{l.f.client}</b>,
                undefined,
                undefined,
                <Badge key="r" variant="no">
                  {l.retard}
                </Badge>,
                undefined,
                <Actions key="a">
                  <Button size="sm" onClick={() => setOuverte(l.f)}>
                    Relancer
                  </Button>
                </Actions>,
              ],
            }))}
          />
        </>
      )}
      {ouverte && (
        <FenetreRelance key={ouverte.id} facture={ouverte} fermer={() => setOuverte(null)} />
      )}
    </div>
  );
}
