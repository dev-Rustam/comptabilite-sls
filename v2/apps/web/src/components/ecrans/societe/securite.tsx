'use client';

import { useEffect, useState } from 'react';
import { QrCode } from '@/components/qr-code';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Table, Td, Th } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel, enregistrerSous } from '@/lib/client/api';
import type { LigneJournal } from '@/lib/administration';
import { type Moi, peutAider } from '@/lib/types';

interface EtatSecurite {
  login: string;
  /** Vrai si la double authentification est proposée sur ce serveur (`COMPTA_2FA=1`). */
  totpDispo: boolean;
  totp: boolean;
  /** Ce compte ne peut pas s'en passer : il voit plusieurs dossiers. */
  obligatoire: boolean;
  /** Codes de secours restants. */
  secours: number;
}

/** Le secret à entrer dans l'application du téléphone, et la même chose à scanner. */
interface CleCode {
  secret: string;
  uri: string;
}

type FenetreOuverte =
  | ({ type: 'activer' } & CleCode)
  | { type: 'codes'; secours: string[] }
  | { type: 'desactiver' }
  | { type: 'motDePasse' }
  | { type: 'journal'; lignes: LigneJournal[] }
  | null;

/** Ce qu'un événement du journal désigne, quand il ne le précise pas lui-même. */
const EVENEMENTS: Readonly<Record<string, string>> = {
  connexion: 'connexion',
  inscription: 'création de compte',
  double_auth: 'double authentification',
  voir_comme: 'écran regardé',
  mot_de_passe: 'mot de passe',
  sessions: 'déconnexion des autres appareils',
  compte: 'comptes',
  societe: 'sociétés',
  qonto: 'connexion Qonto',
  reprise: 'reprise des données de la version précédente',
};

const messageDe = (e: unknown, defaut: string): string =>
  e instanceof ErreurApi && e.message ? e.message : defaut;

function Code({
  libelle,
  bouton,
  chiffres = false,
  envoyer,
  fermer,
}: {
  libelle: string;
  bouton: string;
  /** Code à 6 chiffres seulement (pas de code de secours). */
  chiffres?: boolean;
  envoyer: (code: string) => Promise<void>;
  /** Absent : on ne peut pas passer cette étape. */
  fermer?: () => void;
}) {
  const [code, setCode] = useState('');
  const [envoi, setEnvoi] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setEnvoi(true);
        void envoyer(code).finally(() => setEnvoi(false));
      }}
    >
      <Champ libelle={libelle}>
        <Input
          required
          autoComplete="one-time-code"
          inputMode={chiffres ? 'numeric' : undefined}
          maxLength={chiffres ? 6 : 40}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </Champ>
      <BoutonsFenetre>
        <Button type="submit" disabled={envoi}>
          {bouton}
        </Button>
        {fermer && (
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        )}
      </BoutonsFenetre>
    </form>
  );
}

/** Demande à l'API un nouveau secret, à installer dans l'application du téléphone. */
export const nouvelleCle = (): Promise<CleCode> =>
  appel<CleCode>('/securite/totp/debut', { methode: 'POST' });

/** Le code à scanner, puis le premier code à taper. */
export function InstallerCode({
  cle: { secret, uri },
  fait,
  fermer,
}: {
  cle: CleCode;
  /** Rend les codes de secours, montrés une seule fois. */
  fait: (secours: string[]) => void;
  fermer?: () => void;
}) {
  const dire = useMessage();
  return (
    <>
      <ol className="mb-3 list-decimal pl-5">
        <li>
          Installe une application d&apos;authentification sur ton téléphone : Google Authenticator,
          Microsoft Authenticator ou Authy.
        </li>
        <li>Scanne ce code, ou ajoute un compte à la main avec la clé ci-dessous.</li>
        <li>Tape le code à 6 chiffres affiché par l&apos;application.</li>
      </ol>
      <div className="my-2 flex justify-center">
        <QrCode texte={uri} />
      </div>
      <p
        className="text-center font-mono text-[15px] font-semibold tracking-[1px] break-all"
        data-testid="cle-totp"
      >
        {secret.replace(/(.{4})/g, '$1 ').trim()}
      </p>
      <p className="my-3 text-center">
        <a href={uri}>Ouvrir dans l&apos;application (sur le téléphone)</a>
      </p>
      <Code
        libelle="Code à 6 chiffres"
        bouton="Activer"
        chiffres
        fermer={fermer}
        envoyer={async (code) => {
          try {
            const r = await appel<{ secours: string[] }>('/securite/totp/confirmer', {
              corps: { code },
            });
            fait(r.secours);
          } catch (e) {
            dire(messageDe(e, 'Code incorrect.'));
          }
        }}
      />
    </>
  );
}

/** Les codes de secours, juste après l'installation. */
export function CodesSecours({ codes, fini }: { codes: readonly string[]; fini: () => void }) {
  return (
    <>
      <p className="mb-3">
        Garde ces <b>codes de secours</b> en lieu sûr (imprimés ou dans un coffre-fort de mots de
        passe). Chacun sert une seule fois si tu perds ton téléphone. Ils ne seront plus affichés.
      </p>
      <pre
        className="bg-muted mb-3 columns-2 rounded-md p-3 font-mono text-base font-semibold"
        data-testid="codes-secours"
      >
        {codes.join('\n')}
      </pre>
      <BoutonsFenetre>
        <Button
          onClick={() =>
            enregistrerSous(
              'codes-de-secours-ma-compta.txt',
              new Blob(
                ['Codes de secours Ma compta (un seul usage chacun)\n\n' + codes.join('\n') + '\n'],
                { type: 'text/plain;charset=utf-8' },
              ),
            )
          }
        >
          Télécharger les codes
        </Button>
        <Button variant="outline" onClick={fini}>
          J&apos;ai noté mes codes
        </Button>
      </BoutonsFenetre>
    </>
  );
}

function MotDePasse({ fermer }: { fermer: () => void }) {
  const dire = useMessage();
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [encore, setEncore] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);

  const changer = async (): Promise<void> => {
    if (nouveau !== encore) {
      setErreur('Les deux mots de passe ne sont pas identiques.');
      return;
    }
    setEnvoi(true);
    try {
      await appel('/securite/mot-de-passe', { corps: { actuel, nouveau } });
      fermer();
      dire('Mot de passe changé. Tes autres appareils sont déconnectés.');
    } catch (e) {
      setErreur(messageDe(e, 'Changement impossible'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void changer();
      }}
    >
      <Champ libelle="Mot de passe actuel">
        <Input
          type="password"
          required
          autoComplete="current-password"
          value={actuel}
          onChange={(e) => setActuel(e.target.value)}
        />
      </Champ>
      <Champ libelle="Nouveau mot de passe (10 caractères au moins)">
        <Input
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          value={nouveau}
          onChange={(e) => setNouveau(e.target.value)}
        />
      </Champ>
      <Champ libelle="Nouveau mot de passe, une seconde fois">
        <Input
          type="password"
          required
          minLength={10}
          autoComplete="new-password"
          value={encore}
          onChange={(e) => setEncore(e.target.value)}
        />
      </Champ>
      <p className="aide alerte" role="alert">
        {erreur}
      </p>
      <BoutonsFenetre>
        <Button type="submit" disabled={envoi}>
          Changer mon mot de passe
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </form>
  );
}

/** Les événements du journal des connexions, en tableau. */
export function TableJournal({
  lignes,
  compte = true,
}: {
  lignes: readonly LigneJournal[];
  /** Faux quand tous les événements sont du même compte. */
  compte?: boolean;
}) {
  return (
    <Table>
      <thead>
        <tr>
          <Th>Date</Th>
          {compte && <Th>Compte</Th>}
          <Th>Résultat</Th>
          <Th>Adresse IP</Th>
          <Th>Appareil</Th>
        </tr>
      </thead>
      <tbody>
        {lignes.map((x, i) => {
          // une connexion sans précision, ou ce que l'événement dit de lui-même
          const quoi = x.motif || (EVENEMENTS[x.type] ?? x.type);
          return (
            <tr key={i}>
              <Td className="whitespace-nowrap">{new Date(x.t).toLocaleString('fr-FR')}</Td>
              {compte && <Td>{x.login}</Td>}
              <Td>
                {x.ok ? (
                  <Badge variant="ok">{quoi}</Badge>
                ) : (
                  <Badge variant="no">échec : {quoi}</Badge>
                )}
              </Td>
              <Td>{x.ip}</Td>
              <Td className="text-xs">{x.ua.slice(0, 70)}</Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function Journal({ lignes, fermer }: { lignes: LigneJournal[]; fermer: () => void }) {
  const ko = lignes.filter((x) => !x.ok).length;
  return (
    <>
      <p className="aide">
        Les 300 derniers événements.{' '}
        {ko ? `${ko} échec${ko > 1 ? 's' : ''} de connexion.` : 'Aucun échec de connexion.'} Une
        adresse que tu ne connais pas ? Change le mot de passe concerné et déconnecte tous les
        appareils.
      </p>
      <div className="max-h-[60vh] overflow-auto">
        <TableJournal lignes={lignes} />
      </div>
      <Button className="mt-3" onClick={fermer}>
        Fermer
      </Button>
    </>
  );
}

/**
 * « Sécurité de mon compte » : double authentification (si le serveur la
 * propose), déconnexion des autres appareils, changement de mot de passe, et
 * journal des connexions pour les super administrateurs.
 */
export function SecuriteCompte({ moi }: { moi: Moi }) {
  const dire = useMessage();
  const [etat, setEtat] = useState<EtatSecurite | null>(null);
  const [fenetre, setFenetre] = useState<FenetreOuverte>(null);
  /** Change pour relire l'état après une activation ou une désactivation. */
  const [tour, setTour] = useState(0);
  const fermer = (): void => setFenetre(null);
  const relire = (): void => setTour((n) => n + 1);
  const fini = (): void => {
    fermer();
    relire();
  };

  useEffect(() => {
    let actif = true;
    appel<EtatSecurite>('/securite')
      .then((e) => {
        if (actif) setEtat(e);
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [tour]);

  if (!etat) return null;

  const activer = async (): Promise<void> => {
    try {
      setFenetre({ type: 'activer', ...(await nouvelleCle()) });
    } catch (e) {
      dire(messageDe(e, 'Activation impossible'));
    }
  };

  const deconnecter = async (): Promise<void> => {
    try {
      await appel('/securite/deconnexion', { methode: 'POST' });
      dire('Tous tes autres appareils sont déconnectés');
    } catch (e) {
      dire(messageDe(e, 'Déconnexion impossible'));
    }
  };

  const ouvrirJournal = async (): Promise<void> => {
    try {
      setFenetre({ type: 'journal', lignes: await appel<LigneJournal[]>('/securite/journal') });
    } catch (e) {
      dire(messageDe(e, 'Journal indisponible'));
    }
  };

  return (
    <Card className="max-w-[980px]" data-testid="securite">
      <h3 className="mb-2">Sécurité de mon compte</h3>
      {etat.totpDispo && (
        <p className="mb-3">
          {etat.totp ? (
            <>
              <Badge variant="ok">Double authentification active</Badge> Il reste {etat.secours}{' '}
              code{etat.secours > 1 ? 's' : ''} de secours.
            </>
          ) : (
            <>
              <Badge variant="no">Double authentification désactivée</Badge> Avec elle, ton mot de
              passe seul ne suffit plus pour entrer : il faut aussi le code de ton téléphone.
            </>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2.5">
        {etat.totpDispo &&
          (etat.totp ? (
            <Button variant="outline" onClick={() => setFenetre({ type: 'desactiver' })}>
              {etat.obligatoire ? 'Changer de téléphone' : 'Désactiver'}
            </Button>
          ) : (
            <Button onClick={() => void activer()}>Activer la double authentification</Button>
          ))}
        <Button variant="outline" onClick={() => void deconnecter()}>
          Déconnecter tous mes autres appareils
        </Button>
        <Button variant="outline" onClick={() => setFenetre({ type: 'motDePasse' })}>
          Changer mon mot de passe
        </Button>
        {peutAider(moi, 'journal') && (
          <Button variant="outline" onClick={() => void ouvrirJournal()}>
            Journal des connexions
          </Button>
        )}
      </div>

      {fenetre?.type === 'activer' && (
        <Fenetre titre="Activer la double authentification" ouverte fermer={fermer}>
          <InstallerCode
            cle={fenetre}
            fermer={fermer}
            fait={(secours) => setFenetre({ type: 'codes', secours })}
          />
        </Fenetre>
      )}

      {fenetre?.type === 'codes' && (
        <Fenetre titre="Double authentification active" ouverte fermer={fini}>
          <CodesSecours codes={fenetre.secours} fini={fini} />
        </Fenetre>
      )}

      {fenetre?.type === 'desactiver' && (
        <Fenetre
          titre={
            etat.obligatoire ? 'Changer de téléphone' : 'Désactiver la double authentification'
          }
          ouverte
          fermer={fermer}
        >
          {etat.obligatoire && (
            <p className="aide mt-0">
              Donne un dernier code de l’ancien téléphone, ou un code de secours. Tu scanneras
              ensuite un nouveau code avec l’autre téléphone.
            </p>
          )}
          <Code
            libelle="Code de ton application ou code de secours"
            bouton={etat.obligatoire ? 'Continuer' : 'Désactiver'}
            fermer={fermer}
            envoyer={async (code) => {
              try {
                await appel('/securite/totp/desactiver', { corps: { code } });
                if (etat.obligatoire) {
                  window.location.assign('/securiser');
                  return;
                }
                fermer();
                dire('Double authentification désactivée');
                relire();
              } catch (e) {
                dire(messageDe(e, 'Code incorrect.'));
              }
            }}
          />
        </Fenetre>
      )}

      {fenetre?.type === 'motDePasse' && (
        <Fenetre titre="Changer mon mot de passe" ouverte fermer={fermer}>
          <MotDePasse fermer={fermer} />
        </Fenetre>
      )}

      {fenetre?.type === 'journal' && (
        <Fenetre titre="Journal des connexions" ouverte fermer={fermer} large>
          <Journal lignes={fenetre.lignes} fermer={fermer} />
        </Fenetre>
      )}
    </Card>
  );
}
