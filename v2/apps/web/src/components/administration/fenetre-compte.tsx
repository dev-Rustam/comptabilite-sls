'use client';

import { normTxt } from '@compta/engine';
import { useEffect, useState } from 'react';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';
import { type NomRole, type ResumeSociete, estAdministrateur } from '@/lib/types';

/** Ce qu'il faut savoir d'un compte pour changer son accès. */
export interface AccesCompte {
  login: string;
  nom: string;
  role: NomRole;
  principal: boolean;
  lecture: boolean;
  societes: readonly { id: string }[];
}

/** Au-delà, un champ permet de filtrer la liste des sociétés à cocher. */
const FILTRE_DES = 8;

/**
 * « Donner un accès » ou « Accès de … » (`accForm` de la v1). Pour le compte
 * `admin`, seuls le rôle et les sociétés se changent : son mot de passe est
 * réglé sur le serveur.
 */
export function FenetreCompte({
  compte,
  propose = {},
  fermer,
  fait,
}: {
  compte: AccesCompte | null;
  /** Rôle et sociétés proposés à l'ouverture, à la place de ce qui est enregistré. */
  propose?: { role?: NomRole; societes?: readonly string[] };
  fermer: () => void;
  /** Appelé après un enregistrement, ou après un retrait (`retire`), avec le message à afficher. */
  fait: (message: string, retire?: boolean) => void;
}) {
  const dire = useMessage();
  const nouveau = !compte;
  const [nom, setNom] = useState(compte?.nom ?? '');
  const [login, setLogin] = useState(compte?.login ?? '');
  const [motDePasse, setMotDePasse] = useState('');
  const [role, setRole] = useState<NomRole>(propose.role ?? compte?.role ?? 'client');
  const [lecture, setLecture] = useState(compte?.lecture ?? false);
  const [choisies, setChoisies] = useState<ReadonlySet<string>>(
    () => new Set(propose.societes ?? compte?.societes.map((s) => s.id)),
  );
  const [societes, setSocietes] = useState<ResumeSociete[] | null>(null);
  const [filtre, setFiltre] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const principal = !!compte?.principal;
  const administrateur = estAdministrateur({ role });
  // c'est son comptable qui règle ses clients et ce qu'il peut faire ; l'équipe a sa propre page
  const collaborateur = role === 'collaborateur' || role === 'aide';

  useEffect(() => {
    let actif = true;
    appel<ResumeSociete[]>('/societes')
      .then((L) => {
        if (actif) setSocietes(L);
      })
      .catch(() => {
        if (actif) dire('Liste des sociétés indisponible : réessaie.');
      });
    return () => {
      actif = false;
    };
  }, [dire]);

  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel('/comptes', {
        corps: {
          nom: nom.trim(),
          login: login.trim().toLowerCase(),
          password: motDePasse,
          role,
          lecture: lecture && !administrateur,
          societes: [...choisies],
        },
      });
      fait('Accès enregistré');
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
    } finally {
      setEnvoi(false);
    }
  };

  const retirer = async (): Promise<void> => {
    if (!compte) return;
    try {
      await appel('/comptes/' + encodeURIComponent(compte.login), { methode: 'DELETE' });
      fait('Accès retiré', true);
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : 'Retrait impossible');
    }
  };

  return (
    <Fenetre
      titre={nouveau ? 'Donner un accès' : 'Accès de ' + compte.login}
      ouverte
      fermer={fermer}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="Nom">
            <Input value={nom} onChange={(e) => setNom(e.target.value)} />
          </Champ>
          <Champ libelle="E-mail ou identifiant">
            <Input
              required
              autoCapitalize="none"
              readOnly={!nouveau}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
          </Champ>
          {!principal && (
            <Champ
              libelle={
                nouveau
                  ? 'Mot de passe (10 caractères au moins)'
                  : "Nouveau mot de passe (laisse vide pour garder l'actuel)"
              }
            >
              <Input
                autoComplete="new-password"
                required={nouveau}
                minLength={nouveau ? 10 : undefined}
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
              />
            </Champ>
          )}
          {!collaborateur && (
            <Champ libelle="Rôle">
              <Select value={role} onChange={(e) => setRole(e.target.value as NomRole)}>
                {!principal && (
                  <>
                    <option value="client">Client : voit seulement son dossier</option>
                    <option value="comptable">Comptable</option>
                  </>
                )}
                <option value="admintest">
                  Administrateur test : toutes les fonctions, sur ses sociétés
                </option>
                <option value="superadmin">
                  Super admin : voit toutes les sociétés et tous les comptes
                </option>
              </Select>
            </Champ>
          )}
          {!administrateur && !collaborateur && (
            <ChampCase className="tel:mt-6">
              <Checkbox checked={lecture} onChange={(e) => setLecture(e.target.checked)} />
              Lecture seule (consulter et télécharger, sans modifier)
            </ChampCase>
          )}
        </Grille>
        {role === 'aide' ? (
          <p className="aide">
            Une personne de ton équipe : ses droits se règlent dans « Mon équipe ».
          </p>
        ) : collaborateur ? (
          <p className="aide">
            Collaborateur d’un cabinet : c’est son comptable qui choisit ses clients et ce qu’il
            peut faire.
          </p>
        ) : role === 'superadmin' ? (
          <p className="aide">
            Il ouvre toutes les sociétés, et gère tous les comptes depuis le tableau de bord.
          </p>
        ) : (
          <fieldset className="border-border mb-3.5 rounded-lg border px-3.5 py-2.5">
            <legend className="px-1 text-sm font-medium">Sociétés qu&apos;il peut ouvrir</legend>
            {role === 'comptable' && (
              <p className="aide mt-0">
                Il devient le comptable des sociétés cochées. Une société n&apos;en a qu&apos;un à
                la fois.
              </p>
            )}
            {(societes?.length ?? 0) > FILTRE_DES && (
              <Input
                type="search"
                aria-label="Chercher une société à cocher"
                placeholder="Chercher (nom, SIRET)"
                value={filtre}
                onChange={(e) => setFiltre(e.target.value)}
              />
            )}
            <div className="max-h-[260px] overflow-y-auto">
              {societes
                ?.filter((s) => normTxt(s.nom + ' ' + s.siret).includes(normTxt(filtre)))
                .map((s) => (
                  <ChampCase key={s.id} className="my-1.5">
                    <Checkbox
                      checked={choisies.has(s.id)}
                      onChange={(e) =>
                        setChoisies((C) => {
                          const S = new Set(C);
                          if (e.target.checked) S.add(s.id);
                          else S.delete(s.id);
                          return S;
                        })
                      }
                    />
                    {s.nom}
                    {s.siret ? ' · ' + s.siret : ''}
                  </ChampCase>
                ))}
            </div>
          </fieldset>
        )}
        <p className="aide">
          {principal
            ? 'Son mot de passe ne change pas : il est réglé sur le serveur. Il devra se reconnecter.'
            : "Communique-lui l'adresse de ton logiciel, son identifiant et son mot de passe."}
        </p>
        <BoutonsFenetre
          droite={
            !nouveau &&
            !principal && (
              <Button variant="outline" onClick={() => void retirer()}>
                Retirer l&apos;accès
              </Button>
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
