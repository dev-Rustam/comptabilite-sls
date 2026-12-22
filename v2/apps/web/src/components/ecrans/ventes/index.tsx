'use client';

import {
  AUCUNE_FACTURE,
  DST,
  type Devis,
  type Facture,
  aucunDevis,
  changerEtatDevis,
  compteurRelances,
  devisToFacture,
  eur,
  frDate,
  importVentes,
  lireVentes,
  listeDevis,
  listeFactures,
  marquerPayee,
  messageImportVentes,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonFichiers, Etiquette } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Segments } from '@/components/ui/segments';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { fichiersChoisis, outilsVentes } from '@/lib/client/lecture';
import { useTelechargement } from '@/lib/client/telechargement';
import { Clients } from './clients';
import { FormulaireVente } from './formulaire-vente';
import { Relances } from './relances';

type Partie = 'factures' | 'devis' | 'clients' | 'relances';

const ACCEPTE_VENTES = 'application/pdf,image/*,.xml,application/xml,text/xml,.csv,text/csv';

function Factures() {
  const { societeId, d, y, q, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const telechargerPdf = useTelechargement();
  const [ouverte, setOuverte] = useState<{ facture: Facture | null } | null>(null);
  const [importEnCours, setImportEnCours] = useState(false);
  const L = useMemo(() => listeFactures(d, y, q, aujourdhui), [d, y, q, aujourdhui]);

  const importer = async (fichiers: File[]): Promise<void> => {
    setImportEnCours(true);
    try {
      const { docs, bad } = await lireVentes(
        d,
        fichiersChoisis(fichiers),
        outilsVentes(societeId),
        aujourdhui,
      );
      const r = importVentes(d, docs, aujourdhui);
      if (await enregistrer(r.modifications)) dire(messageImportVentes(r.ok, r.skip, bad));
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Import impossible');
    } finally {
      setImportEnCours(false);
    }
  };

  return (
    <div>
      <BarreTitre titre="Factures clients">
        <BoutonFichiers
          accept={ACCEPTE_VENTES}
          plusieurs
          choisir={(f) => void importer(f)}
          disabled={importEnCours}
          nom="import-ventes"
        >
          {importEnCours ? 'Import en cours…' : 'Importer des factures'}
        </BoutonFichiers>
        <Button onClick={() => setOuverte({ facture: null })}>Nouvelle facture</Button>
      </BarreTitre>
      <p className="aide">
        Importe tes factures déjà faites ailleurs : PDF, photos, factures électroniques XML ou
        Factur-X, ou une liste en CSV (numéro, date, client, HT, TVA, TTC).
      </p>
      {L.length === 0 ? (
        <Vide titre={AUCUNE_FACTURE.titre}>{AUCUNE_FACTURE.texte}</Vide>
      ) : (
        <Liste
          nom="factures"
          colonnes={[
            { titre: 'N°' },
            { titre: 'Date' },
            { titre: 'Client' },
            { titre: 'HT', droite: true },
            { titre: 'TVA', droite: true },
            { titre: 'TTC', droite: true },
            { titre: 'Statut' },
            { titre: '' },
          ]}
          lignes={L.map(({ f, t, etat }) => ({
            cle: f.id,
            cases: [
              f.numero,
              frDate(f.date),
              f.client,
              eur(t.ht),
              eur(t.tva),
              eur(t.ttc),
              etat.texte,
              '',
            ],
            rendu: [
              <>
                <b>{f.numero}</b>
                {f.importee && <div className="text-muted-foreground text-xs">importée</div>}
              </>,
              undefined,
              undefined,
              undefined,
              undefined,
              <b key="ttc">{eur(t.ttc)}</b>,
              <Etiquette key="e" e={etat} />,
              <Actions key="a">
                {f.fichier ? (
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={adresseFichier(f.fichier.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Voir
                    </a>
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void telechargerPdf(`/factures/${f.id}/pdf`, `${f.numero ?? 'facture'}.pdf`)
                    }
                  >
                    PDF
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setOuverte({ facture: f })}>
                  Modifier
                </Button>
                {!f.payee && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void enregistrer([marquerPayee(f.id, aujourdhui)])}
                  >
                    Payée
                  </Button>
                )}
              </Actions>,
            ],
          }))}
        />
      )}
      {ouverte && (
        <FormulaireVente
          key={ouverte.facture?.id ?? 'nouvelle'}
          document={ouverte.facture}
          genre="facture"
          fermer={() => setOuverte(null)}
        />
      )}
    </div>
  );
}

const ETATS_DEVIS = ['envoye', 'accepte', 'refuse'] as const;

function ListeDevis() {
  const { d, y, aujourdhui, enregistrer } = useDossier();
  const dire = useMessage();
  const telechargerPdf = useTelechargement();
  const [ouvert, setOuvert] = useState<{ devis: Devis | null } | null>(null);
  const [facturation, setFacturation] = useState('');
  const L = useMemo(() => listeDevis(d, y, aujourdhui), [d, y, aujourdhui]);
  const vide = aucunDevis(y);

  const facturer = async (dv: Devis): Promise<void> => {
    setFacturation(dv.id);
    const r = devisToFacture(d, dv, aujourdhui);
    if (await enregistrer(r.modifications)) dire(r.message);
    setFacturation('');
  };

  return (
    <div>
      <BarreTitre titre="Devis">
        <Button onClick={() => setOuvert({ devis: null })}>Nouveau devis</Button>
      </BarreTitre>
      {L.length === 0 ? (
        <Vide titre={vide.titre}>{vide.texte}</Vide>
      ) : (
        <Liste
          nom="devis"
          colonnes={[
            { titre: 'N°' },
            { titre: 'Date' },
            { titre: 'Client' },
            { titre: 'HT', droite: true },
            { titre: 'TTC', droite: true },
            { titre: 'Statut' },
            { titre: '' },
          ]}
          lignes={L.map(({ d: dv, t, exp, facture, facturable }) => ({
            cle: dv.id,
            cases: [
              dv.numero,
              frDate(dv.date),
              dv.client,
              eur(t.ht),
              eur(t.ttc),
              facture ?? (DST[dv.statut ?? ''] ?? '') + (exp ? ' Expiré' : ''),
              '',
            ],
            rendu: [
              <b key="n">{dv.numero}</b>,
              undefined,
              undefined,
              undefined,
              undefined,
              facture ? (
                <Badge key="f" variant="ok">
                  {facture}
                </Badge>
              ) : (
                <span key="s" className="inline-flex flex-wrap items-center gap-1.5">
                  <Select
                    aria-label={`État du devis ${dv.numero ?? ''}`}
                    className="w-auto px-2 py-1.5 text-sm"
                    value={dv.statut ?? 'envoye'}
                    onChange={(e) => void enregistrer([changerEtatDevis(dv.id, e.target.value)])}
                  >
                    {ETATS_DEVIS.map((k) => (
                      <option key={k} value={k}>
                        {DST[k]}
                      </option>
                    ))}
                  </Select>
                  {exp && <Badge variant="no">Expiré</Badge>}
                </span>
              ),
              <Actions key="a">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void telechargerPdf(`/devis/${dv.id}/pdf`, `${dv.numero ?? 'devis'}.pdf`)
                  }
                >
                  PDF
                </Button>
                <Button variant="outline" size="sm" onClick={() => setOuvert({ devis: dv })}>
                  Modifier
                </Button>
                {facturable && (
                  <Button
                    size="sm"
                    disabled={facturation === dv.id}
                    onClick={() => void facturer(dv)}
                  >
                    Facturer
                  </Button>
                )}
              </Actions>,
            ],
          }))}
        />
      )}
      {ouvert && (
        <FormulaireVente
          key={ouvert.devis?.id ?? 'nouveau'}
          document={ouvert.devis}
          genre="devis"
          fermer={() => setOuvert(null)}
        />
      )}
    </div>
  );
}

/** Onglet Ventes : factures, devis, clients et relances. */
export function EcranVentes() {
  const { d, aujourdhui } = useDossier();
  const [partie, setPartie] = useState<Partie>('factures');
  const compteur = compteurRelances(d, aujourdhui);

  return (
    <section aria-label="Ventes">
      <Segments<Partie>
        libelle="Ventes"
        valeur={partie}
        choisir={setPartie}
        choix={[
          ['factures', 'Factures'],
          ['devis', 'Devis'],
          ['clients', 'Clients'],
          ['relances', `Relances ${compteur}`.trim()],
        ]}
      />
      {partie === 'factures' && <Factures />}
      {partie === 'devis' && <ListeDevis />}
      {partie === 'clients' && <Clients />}
      {partie === 'relances' && <Relances />}
    </section>
  );
}
