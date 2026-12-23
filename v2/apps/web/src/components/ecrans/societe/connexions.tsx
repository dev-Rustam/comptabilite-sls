'use client';

import { eur, frDate } from '@compta/engine';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ConnexionQonto } from '@/components/ecrans/banque/import-banque';
import { BoutonSupprimer, Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, cheminSociete } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

/** Ce que l'API dit de la clé : jamais la clé elle-même. */
interface EtatCle {
  configure: boolean;
  source?: 'societe' | 'serveur';
  login?: string;
  depuis?: string;
}

interface CompteVu {
  nom?: string;
  iban: string;
  solde: number | null;
}

type EssaiCle = { ok: true; comptes: CompteVu[] } | { ok: false; error: string };

/** La clé API Qonto de cette société : l'ajouter, la tester, la changer, la retirer. */
export function Connexions() {
  const { societeId, moi } = useDossier();
  const dire = useMessage();
  const [etat, setEtat] = useState<EtatCle | null>(null);
  const [saisie, setSaisie] = useState(false);
  const [login, setLogin] = useState('');
  const [secret, setSecret] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [essai, setEssai] = useState<EssaiCle | null>(null);
  /** Change à chaque clé ajoutée ou retirée : la carte de synchronisation repart à neuf. */
  const [tour, setTour] = useState(0);

  const lire = useCallback(
    () =>
      appel<EtatCle>(cheminSociete(societeId, '/qonto'))
        .then(setEtat)
        .catch(() => undefined),
    [societeId],
  );
  useEffect(() => {
    void lire();
  }, [lire, tour]);

  const essayer = async (demande: () => Promise<EssaiCle>): Promise<EssaiCle> => {
    setEnvoi(true);
    let r: EssaiCle;
    try {
      r = await demande();
    } catch (e) {
      const illisible = e instanceof ErreurApi && e.statut === 400;
      r = {
        ok: false,
        error: illisible
          ? 'L’identifiant ou la clé contient un caractère interdit : recopie-les depuis Qonto.'
          : (e instanceof ErreurApi && e.message) || 'Le serveur ne répond pas, réessaie.',
      };
    }
    setEssai(r);
    setEnvoi(false);
    return r;
  };

  const connecter = async (): Promise<void> => {
    const r = await essayer(() =>
      appel<EssaiCle>(cheminSociete(societeId, '/qonto/cle'), {
        methode: 'PUT',
        corps: { login, secret },
      }),
    );
    if (!r.ok) return;
    dire('Qonto est connecté : la première synchronisation commence');
    setLogin('');
    setSecret('');
    setSaisie(false);
    setTour((n) => n + 1);
  };

  const formulaire = etat && !moi.lecture && (!etat.configure || saisie);
  return (
    <>
      <ConnexionQonto key={tour} />
      {etat?.configure && (
        <Card className="mt-0 mb-4" data-testid="cle-qonto">
          <h3 className="mb-1">Clé API</h3>
          <p className="aide">
            {etat.source === 'serveur' ? (
              <>
                La clé vient des réglages du serveur (Coolify). Tu peux la laisser là, ou en saisir
                une ici : elle passera devant.
              </>
            ) : (
              <>
                Organisation <b>{etat.login}</b>, reliée le {frDate(etat.depuis?.slice(0, 10))}. La
                clé est chiffrée et ne peut plus être affichée.
              </>
            )}
          </p>
          {!moi.lecture && !saisie && (
            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="outline"
                disabled={envoi}
                onClick={() =>
                  void essayer(() =>
                    appel<EssaiCle>(cheminSociete(societeId, '/qonto/tester'), { methode: 'POST' }),
                  )
                }
              >
                Tester la connexion
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setEssai(null);
                  setSaisie(true);
                }}
              >
                {etat.source === 'serveur' ? 'Saisir une clé ici' : 'Changer la clé'}
              </Button>
              {etat.source === 'societe' && (
                <BoutonSupprimer
                  texte="Retirer la clé"
                  confirmer="Confirmer : retirer la clé"
                  supprimer={async () => {
                    try {
                      await appel(cheminSociete(societeId, '/qonto/cle'), { methode: 'DELETE' });
                      dire('Clé retirée : les opérations déjà reçues restent dans Banque');
                      setEssai(null);
                      setTour((n) => n + 1);
                    } catch {
                      dire('La clé n’a pas pu être retirée, réessaie');
                    }
                  }}
                />
              )}
            </div>
          )}
        </Card>
      )}
      {formulaire && (
        <Card className="mt-0 mb-4">
          <form
            aria-label="Connecter Qonto"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              void connecter();
            }}
          >
            <h3 className="mb-1">Connecter le compte Qonto de cette société</h3>
            <p className="aide">
              Dans Qonto, ouvre Paramètres › Intégrations et partenariats › Clé API. Recopie ici
              l&apos;identifiant et la clé secrète. Le logiciel les teste avant de les enregistrer ;
              la clé est ensuite chiffrée et ne sera plus jamais affichée.
            </p>
            <Grille colonnes={2}>
              <Champ libelle="Identifiant (login)">
                <Input
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                />
              </Champ>
              <Champ libelle="Clé secrète">
                <Input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </Champ>
            </Grille>
            <div className="flex flex-wrap gap-2.5">
              <Button type="submit" disabled={envoi}>
                {envoi ? 'Essai en cours…' : 'Tester et connecter'}
              </Button>
              {saisie && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setSaisie(false);
                    setEssai(null);
                  }}
                >
                  Annuler
                </Button>
              )}
            </div>
          </form>
        </Card>
      )}
      {essai && (
        <div role="status" data-testid="essai-qonto" className="mb-4 text-sm">
          {essai.ok ? (
            <>
              <b>La connexion fonctionne.</b> Comptes trouvés :
              <ul className="my-1.5 list-disc pl-5">
                {essai.comptes.map((c) => (
                  <li key={(c.nom ?? '') + c.iban}>
                    {c.nom} {c.iban}
                    {c.solde != null && <> · {eur(c.solde)}</>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span className="alerte">{essai.error}</span>
          )}
        </div>
      )}
      <p className="aide">
        Ta banque n&apos;est pas Qonto ? Importe ses relevés dans{' '}
        <Link href={adressePage(societeId, 'societe', 'comptes-bancaires')}>Comptes bancaires</Link>
        .
      </p>
    </>
  );
}
