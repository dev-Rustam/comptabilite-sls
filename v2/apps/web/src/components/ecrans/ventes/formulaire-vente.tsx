'use client';

import {
  type ChampsClient,
  type Devis,
  type Facture,
  GENRES_CLIENT,
  type GenreVente,
  type LigneVente,
  autreModele,
  clientACompleter,
  clientDepuisAnnuaire,
  clientsConnus,
  designerLigne,
  enregistrerVente,
  eur,
  garderClassique,
  invT,
  modeleAChoisir,
  normTxt,
  nouvelleVente,
  remplirClient,
  suiteSuppression,
  supprimer,
  supprimerFacture,
  tauxVente,
  titresVente,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BoutonSupprimer, Grille, RechercheEntreprise } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';

interface LigneSaisie {
  desc: string;
  qte: string;
  pu: string;
  pid: string | null;
  /** Vente gardée sans toucher au stock. */
  dejaVendu?: LigneVente['dejaVendu'];
}

const enSaisie = (l: LigneVente): LigneSaisie => ({
  desc: String(l.desc ?? ''),
  qte: String(l.qte ?? ''),
  pu: String(l.pu ?? ''),
  pid: l.pid ?? null,
  ...(l.dejaVendu ? { dejaVendu: l.dejaVendu } : {}),
});

/** Création ou modification d'une facture ou d'un devis (`invForm` de la v1). */
export function FormulaireVente({
  document,
  genre,
  fermer,
  apresSuppression,
}: {
  /** La facture ou le devis à modifier ; `null` pour en créer un. */
  document: Facture | Devis | null;
  genre: GenreVente;
  fermer: () => void;
  /** Depuis la page de la facture : où aller quand elle n'existe plus. */
  apresSuppression?: () => void;
}) {
  const { societeId, d, aujourdhui, peut, valider, enregistrer } = useDossier();
  const dire = useMessage();
  const devis = genre === 'devis';
  const nouveau = !document;
  const [depart] = useState(() => nouvelleVente(d, aujourdhui));
  const f: Partial<Facture & Devis> = document ?? depart;
  const titres = titresVente(document, genre);
  const clients = clientsConnus(d);
  const aCompleter = clientACompleter(f.client);

  const [client, setClient] = useState<ChampsClient>({
    client: aCompleter ? '' : String(f.client ?? ''),
    clientAdr: String(f.clientAdr ?? ''),
    clientTva: String(f.clientTva ?? ''),
    clientSiret: String(f.clientSiret ?? ''),
    clientGenre: f.clientGenre,
  });
  const [choix, setChoix] = useState(
    () => (aCompleter ? '' : clients.find((c) => normTxt(c) === normTxt(f.client))) ?? '',
  );
  const [numero, setNumero] = useState('');
  const [date, setDate] = useState(String(f.date ?? ''));
  const [fin, setFin] = useState(String((devis ? f.validite : f.echeance) ?? ''));
  const taux = tauxVente(f.taux);
  const [tva, setTva] = useState(taux.choisi);
  const [lignes, setLignes] = useState<LigneSaisie[]>(() => (f.lignes ?? []).map(enSaisie));
  const [envoi, setEnvoi] = useState(false);
  const [nouveauModele, setNouveauModele] = useState(false);

  const total = invT({ lignes, taux: tva });
  const S = useMemo(
    () => (!document || devis ? null : suiteSuppression(d, document)),
    [d, document, devis],
  );
  // supprimer une facture payée en banque défait un rapprochement : il faut avoir la banque
  const rapprochee = !!S?.virements.length && !peut('banque');
  const avec = useMemo(() => {
    if (!S) return [];
    return [
      ...(S.pieces.length ? ['son justificatif part aussi'] : []),
      ...(S.virements.length
        ? [
            S.virements.length > 1
              ? 'ses virements restent en banque, à reclasser'
              : 'son virement reste en banque, à reclasser',
          ]
        : []),
    ];
  }, [S]);

  const reconnaitre = (champs: ChampsClient, force: boolean): void => {
    const r = remplirClient(d, champs, force);
    if (!r) {
      setClient(champs);
      return;
    }
    const { choix: c, ...suite } = r;
    setClient(suite);
    setChoix(c);
  };

  const changerLigne = (i: number, cle: 'desc' | 'qte' | 'pu', v: string): void => {
    setLignes((L) =>
      L.map((l, k) => {
        if (k !== i) return l;
        if (cle === 'desc') return enSaisie(designerLigne(d, l, v));
        return { ...l, [cle]: v };
      }),
    );
  };

  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    const ok = await valider(
      enregistrerVente(
        d,
        document,
        {
          ...client,
          date,
          fin,
          taux: tva,
          lignes,
          numero: nouveau && !devis ? numero : undefined,
          nouveauModele,
        },
        genre,
      ),
    );
    setEnvoi(false);
    if (ok) fermer();
  };

  const effacer = async (): Promise<void> => {
    if (!document) return;
    const r = devis
      ? { modifications: [supprimer('devis', document.id)], message: titres.supprime }
      : supprimerFacture(d, document);
    if (await enregistrer(r.modifications)) {
      dire(r.message);
      fermer();
      apresSuppression?.();
    }
  };

  return (
    <Fenetre titre={titres.titre} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}
      >
        {nouveau && modeleAChoisir(d) && (
          <div data-testid="proposer-modele" className="border-border mb-4 border p-4 text-sm">
            <b>Quelle allure pour tes factures ?</b>
            <p className="aide mt-1 mb-3">
              Importe une facture que tu aimes ou crée ton modèle : il servira à toutes les
              suivantes.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button size="sm" asChild>
                <Link href={adressePage(societeId, 'ventes', 'modele')}>Choisir mon modèle</Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => void valider(garderClassique(d))}>
                Garder la présentation actuelle
              </Button>
            </div>
          </div>
        )}
        <RechercheEntreprise
          id="vente-siret"
          libelle="SIRET ou SIREN du client"
          valeur={client.clientSiret}
          changer={(v) => setClient((c) => ({ ...c, clientSiret: v }))}
          // l'annuaire ne connaît que des entreprises
          trouver={(e) => setClient({ ...clientDepuisAnnuaire(e), clientGenre: 'pro' })}
        />
        {clients.length > 0 && (
          <Champ libelle="Choisir un client déjà enregistré">
            <Select
              value={choix}
              onChange={(e) => {
                setChoix(e.target.value);
                if (e.target.value) reconnaitre({ ...client, client: e.target.value }, true);
              }}
            >
              <option value="">
                — {clients.length} client{clients.length > 1 ? 's' : ''} —
              </option>
              {clients.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Champ>
        )}
        <Grille>
          <Champ
            libelle={
              <>
                Client{aCompleter && f.client ? <span className="alerte"> (à compléter)</span> : ''}
              </>
            }
          >
            <Input
              list="vente-clients"
              required
              autoComplete="off"
              placeholder="nom du client"
              value={client.client}
              onChange={(e) => {
                const champs = { ...client, client: e.target.value };
                // un nom choisi dans la liste proposée arrive d'un coup : on complète tout de suite
                const choisi = (e.nativeEvent as InputEvent).inputType;
                if (choisi === 'insertReplacementText' || !choisi) reconnaitre(champs, false);
                else setClient(champs);
              }}
              onBlur={() => reconnaitre(client, false)}
            />
          </Champ>
          <Champ libelle="N° TVA du client (si société)">
            <Input
              value={client.clientTva}
              onChange={(e) => setClient((c) => ({ ...c, clientTva: e.target.value }))}
            />
          </Champ>
        </Grille>
        <Segments
          libelle="Genre de client"
          choix={GENRES_CLIENT}
          valeur={client.clientGenre ?? 'pro'}
          choisir={(clientGenre) => setClient((c) => ({ ...c, clientGenre }))}
        />
        <Champ libelle="Adresse du client">
          <Textarea
            rows={2}
            value={client.clientAdr}
            onChange={(e) => setClient((c) => ({ ...c, clientAdr: e.target.value }))}
          />
        </Champ>
        {nouveau && !devis && (
          <Champ libelle="N° de facture (laisse vide pour la numérotation automatique)">
            <Input
              placeholder="automatique"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
            />
          </Champ>
        )}
        <Grille colonnes={3}>
          <Champ libelle="Date">
            <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Champ>
          <Champ libelle={devis ? "Valable jusqu'au" : 'Échéance'}>
            <Input type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
          </Champ>
          <Champ libelle="TVA">
            <Select value={tva} onChange={(e) => setTva(e.target.value)}>
              {taux.options.map((o) => (
                <option key={o.valeur} value={o.valeur}>
                  {o.libelle}
                </option>
              ))}
            </Select>
          </Champ>
        </Grille>
        <p className="aide">
          Tape le nom d&apos;un produit de ton stock dans la désignation : le prix se remplit et le
          stock se met à jour.
        </p>
        <div>
          {lignes.map((l, i) => (
            <div
              key={i}
              className="max-tel:grid-cols-[1fr_1fr_auto] grid grid-cols-[1fr_90px_130px_auto] items-end gap-2.5"
            >
              <Champ libelle="Désignation" className="max-tel:col-span-3">
                <Input
                  list="vente-produits"
                  value={l.desc}
                  onChange={(e) => changerLigne(i, 'desc', e.target.value)}
                />
              </Champ>
              <Champ libelle="Qté">
                <Input
                  inputMode="decimal"
                  value={l.qte}
                  onChange={(e) => changerLigne(i, 'qte', e.target.value)}
                />
              </Champ>
              <Champ libelle="Prix unit. HT">
                <Input
                  inputMode="decimal"
                  value={l.pu}
                  onChange={(e) => changerLigne(i, 'pu', e.target.value)}
                />
              </Champ>
              <Button
                variant="outline"
                size="sm"
                className="mb-3"
                aria-label="Retirer la ligne"
                onClick={() => {
                  if (lignes.length > 1) setLignes((L) => L.filter((_, k) => k !== i));
                }}
              >
                ✕
              </Button>
            </div>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setLignes((L) => [...L, { desc: '', qte: '1', pu: '', pid: null }])}
        >
          Ajouter une ligne
        </Button>
        <div className="my-4 ml-auto max-w-[320px]" data-testid="totaux-vente">
          <div className="flex justify-between py-1">
            <span>Total HT</span>
            <span>{eur(total.ht)}</span>
          </div>
          <div className="flex justify-between py-1">
            <span>TVA</span>
            <span>{eur(total.tva)}</span>
          </div>
          <div className="border-foreground mt-1 flex justify-between border-t-[1.5px] pt-2 text-lg font-bold">
            <span>Total TTC</span>
            <span>{eur(total.ttc)}</span>
          </div>
        </div>
        {document && autreModele(d, document) && (
          <ChampCase>
            <Checkbox
              checked={nouveauModele}
              onChange={(e) => setNouveauModele(e.target.checked)}
            />
            Prendre le modèle de facture actuel
          </ChampCase>
        )}
        {rapprochee && (
          <p className="aide">
            Cette facture est reliée à son paiement en banque : pour la supprimer, demande à ton
            comptable.
          </p>
        )}
        {!rapprochee && avec.length > 0 && (
          <p className="aide" data-testid="suite-suppression">
            Si tu supprimes cette facture, {avec.join(' et ')}. Tu pourras la rajouter ensuite.
          </p>
        )}
        <BoutonsFenetre droite={!nouveau && !rapprochee && <BoutonSupprimer supprimer={effacer} />}>
          <Button type="submit" disabled={envoi}>
            {titres.bouton}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
        <datalist id="vente-clients">
          {clients.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <datalist id="vente-produits">
          {d.produits.map((p) => (
            <option key={p.id} value={p.nom} />
          ))}
        </datalist>
      </form>
    </Fenetre>
  );
}
