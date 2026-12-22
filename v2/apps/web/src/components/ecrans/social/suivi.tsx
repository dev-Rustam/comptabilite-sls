'use client';

import {
  AUCUNE_VISITE,
  A_COMPLETER,
  A_RENSEIGNER,
  type EcranSocial,
  REG_H,
  SOC_F,
  type Salarie,
  VIS_T,
  enregistrerCarte,
  enregistrerOrganismes,
  enregistrerVisite,
  eur,
  frDate,
  historiqueVisites,
  prochaineVisite,
  r2,
  retirerVisite,
  salariePourVisite,
  textesSocial,
} from '@compta/engine';
import { useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, Etiquette, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Actions, LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';

/** Registre unique du personnel, à télécharger en PDF ou en CSV. */
export function Registre({ E }: { E: EcranSocial }) {
  const telecharger = useTelechargement();
  return (
    <div>
      <BarreTitre titre="Registre unique du personnel">
        <Button
          onClick={() =>
            void telecharger('/exports/registre?format=pdf', 'registre-du-personnel.pdf')
          }
        >
          Registre (PDF)
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            void telecharger('/exports/registre?format=csv', 'registre-du-personnel.csv')
          }
        >
          Registre (.csv)
        </Button>
      </BarreTitre>
      {E.registre.length ? (
        <Liste
          nom="registre"
          colonnes={REG_H.map((titre) => ({ titre }))}
          lignes={E.registre.map((r) => ({
            cle: r[0] ?? '',
            cases: r,
            rendu: r.map((c, i) =>
              c ? (
                c
              ) : (
                <span key={i} className="alerte">
                  {A_COMPLETER}
                </span>
              ),
            ),
          }))}
        />
      ) : (
        <Vide titre={textesSocial.registreVide.titre}>{textesSocial.registreVide.texte}</Vide>
      )}
      <p className="note">{textesSocial.noteRegistre}</p>
    </div>
  );
}

/** Les organismes sociaux de la société (`socForm` de la v1). */
function Organismes({ fermer }: { fermer: () => void }) {
  const { d, valider } = useDossier();
  const [saisie, setSaisie] = useState<Record<string, string>>(() => {
    const soc = d.soc as Readonly<Record<string, unknown>>;
    return Object.fromEntries(SOC_F.map(([k]) => [k, typeof soc[k] === 'string' ? soc[k] : '']));
  });
  return (
    <Fenetre titre="Organismes sociaux" ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void valider(enregistrerOrganismes(saisie)).then((ok) => {
            if (ok) fermer();
          });
        }}
      >
        <Grille colonnes={2}>
          {SOC_F.map(([k, libelle]) => (
            <Champ key={k} libelle={libelle}>
              <Input
                value={saisie[k] ?? ''}
                onChange={(e) => setSaisie((s) => ({ ...s, [k]: e.target.value }))}
              />
            </Champ>
          ))}
        </Grille>
        <BoutonsFenetre>
          <Button type="submit">Enregistrer</Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

const PARTS = [
  ['ret', 'Vieillesse Sécurité sociale (URSSAF)'],
  ['comp', 'Retraite complémentaire'],
  ['prev', 'Prévoyance'],
  ['mut', 'Mutuelle'],
] as const;

/** Retraite, prévoyance et mutuelle : les organismes, puis les cotisations de chaque mois. */
export function Retraite({ E }: { E: EcranSocial }) {
  const { y } = useDossier();
  const [organismes, setOrganismes] = useState(false);
  const vide = textesSocial.aucunBulletin(y);
  return (
    <div>
      <BarreTitre titre={`Retraite et prévoyance ${y}`}>
        <Button variant="outline" onClick={() => setOrganismes(true)}>
          Organismes
        </Button>
      </BarreTitre>
      <Grille colonnes={2} className="mb-[18px] gap-3">
        {E.organismes.map((o) => (
          <div
            key={o.libelle}
            className="border-border rounded-lg border px-4 py-3.5"
            data-testid="organisme"
          >
            <small className="text-muted-foreground block">{o.libelle}</small>
            <div className="font-semibold">
              {o.nom ? o.nom : <span className="alerte">{A_RENSEIGNER}</span>}
            </div>
            <small className="text-muted-foreground block">{o.detail}</small>
          </div>
        ))}
      </Grille>
      {E.mois.length ? (
        <Liste
          nom="cotisations"
          groupes={[
            { titre: '', colonnes: 1 },
            ...PARTS.map(([, titre]) => ({ titre, colonnes: 2, droite: true })),
          ]}
          colonnes={[
            { titre: 'Mois' },
            ...PARTS.flatMap(([, titre]) => [
              { titre: titre + ' : salarié', court: 'Salarié', droite: true },
              { titre: titre + ' : employeur', court: 'Employeur', droite: true },
            ]),
          ]}
          lignes={E.mois.map((m) => ({
            cle: m.mois,
            cases: [
              [m.nom, m.rappel].filter(Boolean).join(' '),
              ...PARTS.flatMap(([k]) => [eur(r2(m[k][0])), eur(r2(m[k][1]))]),
            ],
            // le mois se trie dans l'ordre du calendrier
            tri: [m.mois],
            rendu: [
              <span key="m">
                <b>{m.nom}</b>
                {m.rappel && (
                  <>
                    {' '}
                    <Badge>{m.rappel}</Badge>
                  </>
                )}
              </span>,
            ],
          }))}
          pied={
            <LigneTotal>
              <Td>Total {y}</Td>
              {PARTS.flatMap(([k, titre]) => [
                <Td key={k + 's'} droite titre={titre + ' : salarié'}>
                  {eur(r2(E.total[k][0]))}
                </Td>,
                <Td key={k + 'e'} droite titre={titre + ' : employeur'}>
                  {eur(r2(E.total[k][1]))}
                </Td>,
              ])}
            </LigneTotal>
          }
        />
      ) : (
        <Vide titre={vide.titre}>{vide.texte}</Vide>
      )}
      <p className="note">{textesSocial.noteCotisations}</p>
      {organismes && <Organismes fermer={() => setOrganismes(false)} />}
    </div>
  );
}

/** Ajout d'une visite médicale et historique du salarié (`visForm` de la v1). */
function Visite({ salarieId, fermer }: { salarieId: string | null; fermer: () => void }) {
  const { d, aujourdhui, valider } = useDossier();
  const [id, setId] = useState(() => salariePourVisite(d, salarieId, aujourdhui)?.id ?? '');
  const salarie = d.salaries.find((s) => s.id === id);
  const [saisie, setSaisie] = useState(() => ({
    date: aujourdhui,
    type: VIS_T[0] ?? '',
    avis: '',
    prochaine: salarie ? prochaineVisite(salarie, aujourdhui, VIS_T[0] ?? '').prochaine : '',
  }));
  if (!salarie) return null;

  /** Le salarié, la date ou le type change : la date de la prochaine visite est proposée de nouveau. */
  const proposer = (s: Salarie, suite: { date?: string; type?: string }): void =>
    setSaisie((x) => {
      const n = { ...x, ...suite };
      return { ...n, prochaine: prochaineVisite(s, n.date, n.type).prochaine };
    });
  const historique = historiqueVisites(salarie);

  return (
    <Fenetre titre="Visite médicale" ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void valider(enregistrerVisite(salarie, saisie)).then((ok) => {
            if (ok) fermer();
          });
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="Salarié">
            <Select
              value={id}
              onChange={(e) => {
                setId(e.target.value);
                const s = d.salaries.find((x) => x.id === e.target.value);
                if (s) proposer(s, {});
              }}
            >
              {d.salaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nom}
                </option>
              ))}
            </Select>
          </Champ>
          <Champ libelle="Date de la visite">
            <Input
              type="date"
              required
              value={saisie.date}
              onChange={(e) => proposer(salarie, { date: e.target.value })}
            />
          </Champ>
          <Champ libelle="Type">
            <Select
              value={saisie.type}
              onChange={(e) => proposer(salarie, { type: e.target.value })}
            >
              {VIS_T.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Champ>
          <Champ libelle="Avis (aptitude, aménagement…)">
            <Input
              value={saisie.avis}
              onChange={(e) => setSaisie((x) => ({ ...x, avis: e.target.value }))}
            />
          </Champ>
          <Champ libelle="Prochaine visite">
            <Input
              type="date"
              value={saisie.prochaine}
              onChange={(e) => setSaisie((x) => ({ ...x, prochaine: e.target.value }))}
            />
          </Champ>
        </Grille>
        <p className="aide">{prochaineVisite(salarie, saisie.date, saisie.type).aide}</p>
        {historique.length ? (
          <Table data-testid="historique-visites">
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Type</Th>
                <Th>Avis</Th>
                <Th>Prochaine</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {historique.map((v) => (
                <tr key={v.k}>
                  <Td>{frDate(v.date)}</Td>
                  <Td>{v.type}</Td>
                  <Td>{v.avis ?? ''}</Td>
                  <Td>{frDate(v.prochaine) || ''}</Td>
                  <Td actions>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void valider(retirerVisite(salarie, v.k ?? ''))}
                    >
                      Retirer
                    </Button>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p className="aide">{AUCUNE_VISITE}</p>
        )}
        <BoutonsFenetre>
          <Button type="submit">Enregistrer la visite</Button>
          <Button variant="outline" onClick={fermer}>
            Fermer
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Suivi des visites médicales de chaque salarié. */
export function Visites({ E }: { E: EcranSocial }) {
  const { d } = useDossier();
  const [ouverte, setOuverte] = useState<{ salarieId: string | null } | null>(null);
  return (
    <div>
      <BarreTitre titre="Suivi des visites médicales">
        <Button disabled={!d.salaries.length} onClick={() => setOuverte({ salarieId: null })}>
          Ajouter une visite
        </Button>
      </BarreTitre>
      {E.visites.length ? (
        <Liste
          nom="visites"
          colonnes={[
            { titre: 'Salarié' },
            { titre: 'Suivi' },
            { titre: 'Dernière visite' },
            { titre: 'À faire' },
            { titre: 'Pour le' },
            { titre: 'État' },
            { titre: '' },
          ]}
          lignes={E.visites.map(({ s, v }) => ({
            cle: s.id,
            cases: [
              s.nom ?? '',
              v.su[0],
              v.last
                ? [frDate(v.last.date), v.last.type, v.last.avis].filter(Boolean).join(' ')
                : 'Aucune',
              [v.why, v.mc].filter(Boolean).join(' '),
              v.due ? frDate(v.due) : '—',
              v.etat.texte,
              '',
            ],
            tri: [undefined, undefined, v.last?.date ?? '', undefined, v.due],
            rendu: [
              <b key="n">{s.nom}</b>,
              undefined,
              v.last ? (
                <span key="d">
                  {frDate(v.last.date)}
                  <small className="text-muted-foreground block">
                    {v.last.type}
                    {v.last.avis ? ' · ' + v.last.avis : ''}
                  </small>
                </span>
              ) : (
                'Aucune'
              ),
              <span key="w">
                {v.why}
                {v.mc && <small className="text-muted-foreground block">{v.mc}</small>}
              </span>,
              undefined,
              <Etiquette key="e" e={v.etat} />,
              <Actions key="a">
                <Button size="sm" variant="outline" onClick={() => setOuverte({ salarieId: s.id })}>
                  Historique
                </Button>
              </Actions>,
            ],
          }))}
        />
      ) : (
        <Vide titre={textesSocial.aucunSalarie.titre}>{textesSocial.aucunSalarie.texte}</Vide>
      )}
      <p className="note">{textesSocial.noteVisites}</p>
      {ouverte && (
        <Visite
          key={ouverte.salarieId ?? ''}
          salarieId={ouverte.salarieId}
          fermer={() => setOuverte(null)}
        />
      )}
    </div>
  );
}

/** La carte BTP d'un salarié (`btpForm` de la v1). */
function Carte({ salarie, fermer }: { salarie: Salarie; fermer: () => void }) {
  const { valider } = useDossier();
  const [saisie, setSaisie] = useState(() => {
    const c = salarie.carte ?? {};
    return {
      numero: c.numero ?? '',
      demande: c.demande ?? '',
      recue: c.recue ?? '',
      expiration: c.expiration ?? '',
      desactivee: !!c.desactivee,
    };
  });
  const champ = (
    k: 'numero' | 'demande' | 'recue' | 'expiration',
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });
  return (
    <Fenetre titre={`Carte BTP · ${salarie.nom ?? ''}`} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void valider(enregistrerCarte(salarie, saisie)).then((ok) => {
            if (ok) fermer();
          });
        }}
      >
        <Grille colonnes={2}>
          <Champ libelle="N° de carte">
            <Input {...champ('numero')} />
          </Champ>
          <Champ libelle="Demandée le">
            <Input type="date" {...champ('demande')} />
          </Champ>
          <Champ libelle="Reçue le">
            <Input type="date" {...champ('recue')} />
          </Champ>
          <Champ libelle="Fin de validité (si indiquée)">
            <Input type="date" {...champ('expiration')} />
          </Champ>
          <ChampCase>
            <Checkbox
              checked={saisie.desactivee}
              onChange={(e) => setSaisie((s) => ({ ...s, desactivee: e.target.checked }))}
            />
            Carte désactivée (salarié parti)
          </ChampCase>
        </Grille>
        <BoutonsFenetre>
          <Button type="submit">Enregistrer</Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Les cartes d'identification professionnelle du BTP. */
export function CartesBtp({ E }: { E: EcranSocial }) {
  const [ouverte, setOuverte] = useState<Salarie | null>(null);
  return (
    <div>
      <BarreTitre titre="Cartes BTP" />
      {E.cartes.length ? (
        <Liste
          nom="cartes-btp"
          colonnes={[
            { titre: 'Salarié' },
            { titre: 'N° de carte' },
            { titre: 'Demandée le' },
            { titre: 'Reçue le' },
            { titre: 'Fin de validité' },
            { titre: 'État' },
            { titre: '' },
          ]}
          lignes={E.cartes.map(({ s, carte, etat }) => ({
            cle: s.id,
            cases: [
              s.nom ?? '',
              carte.numero || '—',
              frDate(carte.demande) || '—',
              frDate(carte.recue) || '—',
              frDate(carte.expiration) || '—',
              etat.texte,
              '',
            ],
            tri: [undefined, undefined, carte.demande, carte.recue, carte.expiration],
            rendu: [
              <b key="n">{s.nom}</b>,
              undefined,
              undefined,
              undefined,
              undefined,
              <Etiquette key="e" e={etat} />,
              <Actions key="a">
                <Button size="sm" variant="outline" onClick={() => setOuverte(s)}>
                  Modifier
                </Button>
              </Actions>,
            ],
          }))}
        />
      ) : (
        <Vide titre={textesSocial.aucunSalarie.titre}>{textesSocial.aucunSalarie.texte}</Vide>
      )}
      <p className="note">{textesSocial.noteBtp}</p>
      {ouverte && <Carte key={ouverte.id} salarie={ouverte} fermer={() => setOuverte(null)} />}
    </div>
  );
}
