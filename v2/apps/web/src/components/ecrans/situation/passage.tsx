'use client';

import { type PassageBanque, versBanque } from '@compta/engine';
import { useState } from 'react';
import { useLots } from '@/components/ecrans/banque/import-banque';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';

const s = (n: number): string => (n > 1 ? 's' : '');

/**
 * « Passer au dossier complet » : copie Banque bis dans Banque, pour un client qui se met aux
 * justificatifs scannés. Banque bis reste comme elle est.
 */
export function PassageComplet() {
  const { d } = useDossier();
  const dire = useMessage();
  const envoyer = useLots();
  const [P, setP] = useState<PassageBanque | null>(null);
  const [envoi, setEnvoi] = useState(false);
  if (!d.banqueBis.some((l) => !l.retiree)) return null;

  const passer = async (p: PassageBanque): Promise<void> => {
    setEnvoi(true);
    const r = await envoyer(p.modifications);
    setEnvoi(false);
    if (!r) return;
    dire(
      r.interrompu
        ? 'Copie interrompue : relance-la, rien ne sera ajouté deux fois'
        : 'Banque est à jour avec Banque bis',
    );
    if (!r.interrompu) setP(null);
  };

  return (
    <Card data-testid="passage">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="mb-1">Ce client passe aux documents scannés ?</h3>
          <p className="aide m-0">
            Copie Banque bis dans Banque, avec les comptes que tu as validés. Banque bis reste comme
            elle est.
          </p>
        </div>
        <Button variant="outline" onClick={() => setP(versBanque(d))}>
          Passer au dossier complet
        </Button>
      </div>
      {P && (
        <Fenetre titre="Passer au dossier complet" ouverte fermer={() => setP(null)}>
          {P.modifications.length ? (
            <ul className="m-0 list-disc pl-5" data-testid="resume-passage">
              <li>
                <b>{P.ajoutees}</b> opération{s(P.ajoutees)} ajoutée{s(P.ajoutees)} à Banque
              </li>
              <li>
                <b>{P.classees}</b> rangée{s(P.classees)} dans le compte que tu as validé
              </li>
              {P.aClasser > 0 && (
                <li>
                  <b>{P.aClasser}</b> à classer dans Banque : pas encore validée{s(P.aClasser)} ici,
                  ou avec un taux que Banque ne prend pas
                </li>
              )}
              {P.caisse > 0 && (
                <li>
                  <b>{P.caisse}</b> ligne{s(P.caisse)} de caisse : elle{s(P.caisse)} reste
                  {P.caisse > 1 ? 'nt' : ''} ici, Banque n’a pas de caisse
                </li>
              )}
            </ul>
          ) : (
            <p>Tout est déjà dans Banque : il n’y a rien à copier.</p>
          )}
          <p className="aide mt-3">
            Une opération déjà classée dans Banque ne change pas. Dans Banque, la TVA d’un achat
            compte seulement quand sa facture est jointe : il faudra ajouter les documents.
          </p>
          <BoutonsFenetre>
            {P.modifications.length > 0 && (
              <Button disabled={envoi} onClick={() => void passer(P)}>
                {envoi ? 'Copie en cours…' : 'Copier dans Banque'}
              </Button>
            )}
            <Button variant="outline" onClick={() => setP(null)}>
              {P.modifications.length ? 'Annuler' : 'Fermer'}
            </Button>
          </BoutonsFenetre>
        </Fenetre>
      )}
    </Card>
  );
}
