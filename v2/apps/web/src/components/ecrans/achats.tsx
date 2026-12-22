'use client';

import {
  AUCUN_ACHAT,
  type Achat,
  TYPES,
  enregistrerAchat,
  eur,
  frDate,
  listeAchats,
  messagesAchat,
  nouvelAchat,
  supprimer,
  ttcAchat,
  tvaProposee,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonSupprimer, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { CHAMP, Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { enTexte } from '@/lib/client/saisie';
import { rangerFichier } from '@/lib/client/lecture';

interface ProduitSaisi {
  pid: string;
  qte: string;
  montant: string;
}

/** Création ou modification d'un achat (`buyForm` de la v1). */
function FormulaireAchat({ achat, fermer }: { achat: Achat | null; fermer: () => void }) {
  const { societeId, d, aujourdhui, valider, enregistrer } = useDossier();
  const dire = useMessage();
  const [depart] = useState(() => nouvelAchat(aujourdhui));
  const a: Partial<Achat> = achat ?? depart;
  const [type, setType] = useState(a.type ?? 'import');
  const [s, setS] = useState({
    date: enTexte(a.date),
    fournisseur: enTexte(a.fournisseur),
    libelle: enTexte(a.libelle),
    ht: enTexte(a.ht),
    tva: enTexte(a.tva),
    droits: enTexte(a.droits),
    base: enTexte(a.base),
    tvaImport: enTexte(a.tvaImport),
  });
  // la TVA suit le montant tant qu'elle n'a pas été tapée à la main
  const [tvaTapee, setTvaTapee] = useState(false);
  const [produits, setProduits] = useState<ProduitSaisi[]>(() =>
    (a.produits ?? []).map((l) => ({
      pid: enTexte(l.pid),
      qte: enTexte(l.qte),
      montant: enTexte(l.montant),
    })),
  );
  const [fichier, setFichier] = useState<File | null>(null);
  const [bouton, setBouton] = useState(achat ? 'Enregistrer' : 'Ajouter');
  const [envoi, setEnvoi] = useState(false);

  const champ = (cle: keyof typeof s) => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });
  const changerProduit = (i: number, cle: keyof ProduitSaisi, v: string): void =>
    setProduits((L) => L.map((l, k) => (k === i ? { ...l, [cle]: v } : l)));

  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    let justif = undefined;
    if (fichier) {
      setBouton(messagesAchat.envoi);
      try {
        justif = await rangerFichier(societeId, fichier);
      } catch (e) {
        dire(e instanceof ErreurApi && e.message ? e.message : messagesAchat.envoiImpossible);
        setBouton('Réessayer');
        setEnvoi(false);
        return;
      }
    }
    const ok = await valider(enregistrerAchat(achat, { type, ...s, produits, justif }));
    setEnvoi(false);
    if (ok) fermer();
    else setBouton(achat ? 'Enregistrer' : 'Ajouter');
  };

  return (
    <Fenetre titre={achat ? "Modifier l'achat" : 'Nouvel achat'} ouverte fermer={fermer}>
      <Segments
        libelle="Type d'achat"
        valeur={type}
        choisir={setType}
        choix={Object.entries(TYPES)}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}
      >
        <Grille>
          <Champ libelle="Date">
            <Input type="date" required {...champ('date')} />
          </Champ>
          <Champ libelle="Fournisseur">
            <Input required {...champ('fournisseur')} />
          </Champ>
        </Grille>
        <Champ libelle="Description">
          <Input placeholder="ex. 500 têtes de sprinkler, conteneur n°…" {...champ('libelle')} />
        </Champ>
        {type === 'import' ? (
          <>
            <Grille>
              <Champ libelle="Montant facture fournisseur (€ HT)">
                <Input inputMode="decimal" {...champ('ht')} />
              </Champ>
              <Champ libelle="Droits de douane payés (€)">
                <Input inputMode="decimal" {...champ('droits')} />
              </Champ>
              <Champ libelle="Base TVA à l'import (relevé douane)">
                <Input
                  inputMode="decimal"
                  value={s.base}
                  onChange={(e) =>
                    setS((x) => ({
                      ...x,
                      base: e.target.value,
                      tvaImport: tvaProposee(e.target.value),
                    }))
                  }
                />
              </Champ>
              <Champ libelle="TVA autoliquidée (20 %)">
                <Input inputMode="decimal" {...champ('tvaImport')} />
              </Champ>
            </Grille>
            <p className="aide">
              Pas de TVA à payer : elle est déclarée due et déductible en même temps. Si ton
              transitaire te facture de la TVA sur ses frais, saisis-la dans « Frais ».
            </p>
          </>
        ) : (
          <Grille colonnes={3}>
            <Champ libelle="Montant HT (€)">
              <Input
                inputMode="decimal"
                value={s.ht}
                onChange={(e) =>
                  setS((x) => ({
                    ...x,
                    ht: e.target.value,
                    tva: tvaTapee ? x.tva : tvaProposee(e.target.value),
                  }))
                }
              />
            </Champ>
            <Champ libelle="TVA payée (€)">
              <Input
                inputMode="decimal"
                value={s.tva}
                onChange={(e) => {
                  setTvaTapee(true);
                  setS((x) => ({ ...x, tva: e.target.value }));
                }}
              />
            </Champ>
            <Champ libelle="Total TTC">
              <Input readOnly tabIndex={-1} value={ttcAchat(s.ht, s.tva)} />
            </Champ>
          </Grille>
        )}
        {type !== 'frais' &&
          (d.produits.length === 0 ? (
            <p className="aide">{messagesAchat.sansProduit}</p>
          ) : (
            <div>
              <h3 className="mt-1.5">Produits reçus</h3>
              <p className="aide">
                Pour mettre à jour ton stock. Le montant par produit est facultatif : sans lui, le
                coût est réparti selon les quantités.
              </p>
              {produits.map((l, i) => (
                <div
                  key={i}
                  className="max-tel:grid-cols-[1fr_1fr_auto] grid grid-cols-[1fr_90px_130px_auto] items-end gap-2.5"
                >
                  <Champ libelle="Produit" className="max-tel:col-span-3">
                    <Select
                      value={l.pid}
                      onChange={(e) => changerProduit(i, 'pid', e.target.value)}
                    >
                      <option value="">Choisir…</option>
                      {d.produits.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nom}
                        </option>
                      ))}
                    </Select>
                  </Champ>
                  <Champ libelle="Qté">
                    <Input
                      inputMode="decimal"
                      value={l.qte}
                      onChange={(e) => changerProduit(i, 'qte', e.target.value)}
                    />
                  </Champ>
                  <Champ libelle="Montant HT">
                    <Input
                      inputMode="decimal"
                      value={l.montant}
                      onChange={(e) => changerProduit(i, 'montant', e.target.value)}
                    />
                  </Champ>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mb-3"
                    aria-label="Retirer"
                    onClick={() => setProduits((L) => L.filter((_, k) => k !== i))}
                  >
                    ✕
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="mb-3.5"
                onClick={() => setProduits((L) => [...L, { pid: '', qte: '', montant: '' }])}
              >
                Ajouter un produit reçu
              </Button>
            </div>
          ))}
        <Champ libelle="Justificatif (facture, relevé douane, photo)">
          <input
            type="file"
            className={CHAMP}
            accept="image/*,application/pdf"
            onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
          />
        </Champ>
        <p className="aide">
          {a.justif
            ? `Déjà joint : ${a.justif.name ?? 'un fichier'}. Choisis un fichier pour le remplacer.`
            : ''}
        </p>
        <BoutonsFenetre
          droite={
            achat && (
              <BoutonSupprimer
                supprimer={async () => {
                  if (await enregistrer([supprimer('achats', achat.id)])) {
                    dire(messagesAchat.supprime);
                    fermer();
                  }
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            {bouton}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

/** Onglet Achats et imports. */
export function EcranAchats() {
  const { d, y, q } = useDossier();
  const [ouvert, setOuvert] = useState<{ achat: Achat | null } | null>(null);
  const L = useMemo(() => listeAchats(d, y, q), [d, y, q]);

  return (
    <section aria-label="Achats et imports">
      <BarreTitre titre="Achats et imports">
        <Button onClick={() => setOuvert({ achat: null })}>Nouvel achat</Button>
      </BarreTitre>
      {L.length === 0 ? (
        <Vide titre={AUCUN_ACHAT.titre}>{AUCUN_ACHAT.texte}</Vide>
      ) : (
        <Liste
          nom="achats"
          colonnes={[
            { titre: 'Date' },
            { titre: 'Type' },
            { titre: 'Fournisseur' },
            { titre: 'HT', droite: true },
            { titre: 'Droits', droite: true },
            { titre: 'TVA payée', droite: true },
            { titre: 'TVA autoliq.', droite: true },
            { titre: 'Justificatif' },
            { titre: '' },
          ]}
          lignes={L.map(({ a, t, type }) => ({
            cle: a.id,
            cases: [
              frDate(a.date),
              type,
              `${a.fournisseur ?? ''} ${a.libelle ?? ''}`,
              eur(t.ht),
              t.droits ? eur(t.droits) : '—',
              eur(t.tva),
              t.auto ? eur(t.auto) : '—',
              a.justif ? a.justif.name || 'Voir' : 'Manquant',
              '',
            ],
            rendu: [
              undefined,
              undefined,
              <>
                <b>{a.fournisseur}</b>
                {a.libelle && <div className="text-muted-foreground text-[13px]">{a.libelle}</div>}
              </>,
              undefined,
              undefined,
              undefined,
              undefined,
              a.justif ? (
                <a href={adresseFichier(a.justif.id)} target="_blank" rel="noopener noreferrer">
                  {a.justif.name || 'Voir'}
                </a>
              ) : (
                <Badge variant="no">Manquant</Badge>
              ),
              <Actions key="a">
                <Button variant="outline" size="sm" onClick={() => setOuvert({ achat: a })}>
                  Modifier
                </Button>
              </Actions>,
            ],
          }))}
        />
      )}
      {ouvert && (
        <FormulaireAchat
          key={ouvert.achat?.id ?? 'nouvel'}
          achat={ouvert.achat}
          fermer={() => setOuvert(null)}
        />
      )}
    </section>
  );
}
