'use client';

import { useEffect, useState } from 'react';
import { Liste } from '@/components/liste';
import { Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import type { ResumeSociete } from '@/lib/types';

/** Un compte, tel que l'API le décrit (`GET /comptes`). */
interface Compte {
  login: string;
  nom: string;
  role: 'superadmin' | 'client' | 'comptable';
  societes: string[];
  lecture: boolean;
  cree: string;
  derniere: string;
  /** Compte créé par la personne elle-même, depuis la page de connexion. */
  inscrit: boolean;
}

const ROLES: Readonly<Record<string, string>> = {
  client: 'Client',
  comptable: 'Comptable',
  superadmin: 'Super admin',
};

const jour = (v: string): string => (v ? new Date(v).toLocaleDateString('fr-FR') : '—');

/** « Donner un accès » ou « Accès de … » (`accForm` de la v1). */
function FenetreCompte({
  compte,
  societes,
  fermer,
  fait,
}: {
  compte: Compte | null;
  societes: ResumeSociete[];
  fermer: () => void;
  /** Appelé après un enregistrement ou un retrait, avec le message à afficher. */
  fait: (message: string) => void;
}) {
  const { societeId } = useDossier();
  const dire = useMessage();
  const nouveau = !compte;
  const [nom, setNom] = useState(compte?.nom ?? '');
  const [login, setLogin] = useState(compte?.login ?? '');
  const [motDePasse, setMotDePasse] = useState('');
  const [role, setRole] = useState<string>(compte?.role ?? 'client');
  const [lecture, setLecture] = useState(compte?.lecture ?? false);
  const [choisies, setChoisies] = useState<ReadonlySet<string>>(
    () => new Set(compte ? compte.societes : [societeId]),
  );
  const [envoi, setEnvoi] = useState(false);

  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      await appel('/comptes', {
        corps: {
          nom: nom.trim(),
          login: login.trim().toLowerCase(),
          password: motDePasse,
          role,
          lecture,
          societes: societes.filter((s) => choisies.has(s.id)).map((s) => s.id),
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
      fait('Accès retiré');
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
          <Champ libelle="Rôle">
            <Select value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="client">Client : voit seulement son dossier</option>
              <option value="comptable">Comptable</option>
              <option value="superadmin">
                Super admin : voit toutes les sociétés et tous les comptes
              </option>
            </Select>
          </Champ>
          <ChampCase className="tel:mt-6">
            <Checkbox checked={lecture} onChange={(e) => setLecture(e.target.checked)} />
            Lecture seule (consulter et télécharger, sans modifier)
          </ChampCase>
        </Grille>
        <fieldset className="border-border mb-3.5 rounded-lg border px-3.5 py-2.5">
          <legend className="px-1 text-sm font-medium">Sociétés qu&apos;il peut ouvrir</legend>
          {societes.map((s) => (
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
        </fieldset>
        <p className="aide">
          Communique-lui l&apos;adresse de ton logiciel, son identifiant et son mot de passe.
        </p>
        <BoutonsFenetre
          droite={
            !nouveau && (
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

/**
 * « Comptes et sociétés », pour les super administrateurs : qui a un compte,
 * avec quel rôle, sur quelles sociétés, et les sociétés sans compte client.
 */
export function ComptesEtSocietes() {
  const dire = useMessage();
  const [donnees, setDonnees] = useState<{ comptes: Compte[]; societes: ResumeSociete[] } | null>(
    null,
  );
  const [ouvert, setOuvert] = useState<{ compte: Compte | null } | null>(null);
  const [tour, setTour] = useState(0);

  useEffect(() => {
    let actif = true;
    Promise.all([appel<Compte[]>('/comptes'), appel<ResumeSociete[]>('/societes')])
      .then(([comptes, societes]) => {
        if (actif) setDonnees({ comptes, societes });
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [tour]);

  const U = [...(donnees?.comptes ?? [])].sort((a, b) => b.cree.localeCompare(a.cree));
  const L = donnees?.societes ?? [];
  const nom = (id: string): string => L.find((x) => x.id === id)?.nom ?? 'société supprimée';
  const sansCompte = L.filter(
    (x) => x.id !== 'main' && !U.some((u) => u.role !== 'superadmin' && u.societes.includes(x.id)),
  );

  return (
    <Card className="max-w-[980px]" data-testid="comptes">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0">Comptes et sociétés</h3>
        <Button onClick={() => setOuvert({ compte: null })}>Créer un compte</Button>
      </div>
      <p className="aide">
        Tu es super administrateur : tu vois toutes les sociétés et tous les comptes. Chacun peut
        aussi créer son compte depuis la page de connexion (« Créer un compte ») : sa société est
        créée avec, et lui seul la voit, avec les super administrateurs. Ici, tu relies un compte à
        d&apos;autres sociétés, tu le passes comptable, en lecture seule ou super admin.
      </p>
      {donnees &&
        (U.length ? (
          <Liste
            nom="comptes"
            colonnes={[
              { titre: 'Compte' },
              { titre: 'Rôle' },
              { titre: 'Sociétés' },
              { titre: 'Créé le' },
              { titre: 'Dernière connexion' },
              { titre: '' },
            ]}
            lignes={U.map((u) => ({
              cle: u.login,
              cases: [
                [u.nom, u.login, u.inscrit ? 'inscrit lui-même' : ''].filter(Boolean).join(' '),
                (ROLES[u.role] ?? u.role) +
                  (u.lecture && u.role !== 'superadmin' ? ' lecture seule' : ''),
                u.role === 'superadmin' ? 'Toutes' : u.societes.map(nom).join(', ') || 'aucune',
                jour(u.cree),
                jour(u.derniere),
                '',
              ],
              rendu: [
                <span key="c">
                  <b>{u.nom || u.login}</b>
                  <span className="text-muted-foreground block text-xs">
                    {u.login}
                    {u.inscrit ? ' · inscrit lui-même' : ''}
                  </span>
                </span>,
                <span key="r">
                  {u.role === 'superadmin' ? (
                    <Badge variant="ok">Super admin</Badge>
                  ) : (
                    (ROLES[u.role] ?? u.role)
                  )}
                  {u.lecture && u.role !== 'superadmin' && (
                    <>
                      {' '}
                      <Badge>lecture seule</Badge>
                    </>
                  )}
                </span>,
                <span key="s">
                  {u.role === 'superadmin' ? (
                    'Toutes'
                  ) : u.societes.length ? (
                    u.societes.map((id, i) => (
                      <span key={id}>
                        {i > 0 && ', '}
                        <a href={`/s/${encodeURIComponent(id)}`} target="_blank" rel="noopener">
                          {nom(id)}
                        </a>
                      </span>
                    ))
                  ) : (
                    <span className="alerte">aucune</span>
                  )}
                </span>,
                undefined,
                undefined,
                <Actions key="a">
                  <Button variant="outline" size="sm" onClick={() => setOuvert({ compte: u })}>
                    Modifier
                  </Button>
                </Actions>,
              ],
            }))}
          />
        ) : (
          <p className="aide">Aucun compte pour l&apos;instant.</p>
        ))}
      {donnees && (
        <p className="aide mt-2.5" data-testid="bilan-societes">
          {L.length} société{L.length > 1 ? 's' : ''} en tout
          {sansCompte.length
            ? ' · sans compte client : ' + sansCompte.map((x) => x.nom).join(', ')
            : ''}
          .
        </p>
      )}
      {ouvert && (
        <FenetreCompte
          key={ouvert.compte?.login ?? ''}
          compte={ouvert.compte}
          societes={L}
          fermer={() => setOuvert(null)}
          fait={(message) => {
            setOuvert(null);
            dire(message);
            setTour((n) => n + 1);
          }}
        />
      )}
    </Card>
  );
}
