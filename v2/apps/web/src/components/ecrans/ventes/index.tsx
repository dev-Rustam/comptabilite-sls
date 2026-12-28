'use client';

import {
  AUCUNE_FACTURE,
  DST,
  type Devis,
  type Facture,
  type VenteEnMonnaie,
  type VenteRefusee,
  aucunDevis,
  changerEtatDevis,
  compteurRelances,
  devisToFacture,
  encaissementsPossibles,
  eur,
  frDate,
  importVentes,
  lireVentes,
  listeDevis,
  listeFactures,
  marquerPayee,
  messageImportVentes,
  resumeVentilation,
  suiviFacture,
  ventilationVente,
  ventilerVente,
} from '@compta/engine';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ArticlesAjoutes } from '@/components/articles/a-verifier';
import { BoiteDocuments, type LigneDocument } from '@/components/boite/boite-documents';
import { CompteLigne, MontantTva } from '@/components/boite/compte-ligne';
import { PageBoite } from '@/components/boite/page-boite';
import { type ColonneListe, Liste } from '@/components/liste';
import { BarreTitre, BoutonFichiers, Etiquette } from '@/components/outils';
import { FenetreEncaissements } from '@/components/reglement-vente';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { fichiersChoisis, outilsVentes } from '@/lib/client/lecture';
import { useTelechargement } from '@/lib/client/telechargement';
import { adressePage } from '@/lib/types';
import { ComptesTiers, DetailCompte } from '../comptes-tiers';
import { Clients } from './clients';
import { DetailFacture } from './detail-facture';
import { AutresPeriodes } from './autres-periodes';
import { FormulaireVente } from './formulaire-vente';
import { ModeleDeFacture } from './modele';
import { RefusImport } from './refus-import';
import { Relances } from './relances';
import { VentesEnMonnaie } from './ventes-en-monnaie';

const ACCEPTE_VENTES = 'application/pdf,image/*,.xml,application/xml,text/xml,.csv,text/csv';

function Factures() {
  const { societeId, moi, simple, peut, d, y, q, aujourdhui, enregistrer } = useDossier();
  const ecrit = !moi.lecture;
  const relie = peut('banque');
  const dire = useMessage();
  const telechargerPdf = useTelechargement();
  const [ouverte, setOuverte] = useState<{ facture: Facture | null } | null>(null);
  const [reglee, setReglee] = useState('');
  const [importEnCours, setImportEnCours] = useState(false);
  const [refusees, setRefusees] = useState<VenteRefusee[]>([]);
  const [enAttente, setEnAttente] = useState<VenteEnMonnaie[]>([]);
  const L = useMemo(() => listeFactures(d, y, q, aujourdhui), [d, y, q, aujourdhui]);
  const classer = useClassementVente();
  const aRegler = d.factures.find((f) => f.id === reglee);

  const importer = async (fichiers: File[]): Promise<void> => {
    setImportEnCours(true);
    try {
      const { docs, bad, enMonnaie } = await lireVentes(
        d,
        fichiersChoisis(fichiers),
        outilsVentes(societeId),
        aujourdhui,
      );
      const r = importVentes(d, docs, aujourdhui);
      if (await enregistrer(r.modifications)) {
        dire(messageImportVentes(r.ok, r.skip, bad, enMonnaie.length));
        setRefusees(r.refusees);
        // un nouvel import ne fait pas oublier celles qui attendent encore leurs montants
        setEnAttente((avant) => [...avant, ...enMonnaie]);
      }
    } catch (e) {
      dire(e instanceof ErreurApi ? e.message : 'Import impossible');
    } finally {
      setImportEnCours(false);
    }
  };

  return (
    <div>
      <BarreTitre titre="Factures clients">
        {ecrit && (
          <>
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
          </>
        )}
      </BarreTitre>
      {ecrit && (
        <p className="aide">
          Importe tes factures déjà faites ailleurs : PDF, photos, factures électroniques XML ou
          Factur-X, ou une liste en CSV (numéro, date, client, HT, TVA, TTC).
        </p>
      )}
      <VentesEnMonnaie
        ventes={enAttente}
        changer={setEnAttente}
        refuser={(r) => setRefusees((avant) => [...avant, ...r])}
      />
      <RefusImport refusees={refusees} changer={setRefusees} />
      <ArticlesAjoutes genre="ventes" />
      <AutresPeriodes />
      <ListeFactures
        simple={simple}
        lignes={L.map(({ f, t, etat }) => {
          const adresse = adressePage(societeId, 'ventes', 'facture', f.id);
          const V = ventilationVente(f);
          return {
            cle: f.id,
            suivi: suiviFacture(f),
            adresse,
            cases: [
              f.numero,
              frDate(f.date),
              f.client,
              resumeVentilation(V),
              eur(t.ht),
              eur(t.tva),
              eur(t.ttc),
              etat.texte,
              '',
            ],
            rendu: [
              <span key="n">
                <Link href={adresse} className="font-bold whitespace-nowrap">
                  {f.numero || 'Sans numéro'}
                </Link>
                {f.importee && (
                  <span className="text-muted-foreground block text-xs">importée</span>
                )}
              </span>,
              undefined,
              undefined,
              <CompteLigne
                key="c"
                nom={`Compte de la facture ${f.numero ?? ''}`}
                lignes={V}
                genre="vente"
                classer={(compte) => classer(f, compte)}
              />,
              undefined,
              <MontantTva key="tva" montant={t.tva} compte="44571" />,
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
                {ecrit && (
                  <Button variant="outline" size="sm" onClick={() => setOuverte({ facture: f })}>
                    Modifier
                  </Button>
                )}
                {ecrit && !f.payee && (
                  <Button
                    variant="outline"
                    size="sm"
                    // sans virement à choisir, il n'y a rien à demander
                    onClick={() =>
                      relie && encaissementsPossibles(d, f).length
                        ? setReglee(f.id)
                        : void enregistrer([marquerPayee(f.id, aujourdhui)])
                    }
                  >
                    Payée
                  </Button>
                )}
              </Actions>,
            ],
          };
        })}
      />
      {aRegler && <FenetreEncaissements facture={aRegler} fermer={() => setReglee('')} />}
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

const COLONNES_FACTURES: readonly ColonneListe[] = [
  { titre: 'N°' },
  { titre: 'Date' },
  { titre: 'Client' },
  { titre: 'Compte' },
  { titre: 'HT', droite: true },
  { titre: 'TVA', droite: true },
  { titre: 'TTC', droite: true },
  { titre: 'Paiement' },
  { titre: '' },
];
/** Ce que le comptable regarde : dans l'écran simple, ces colonnes n'apprennent rien au client. */
const COLONNES_COMPTABLE: ReadonlySet<string> = new Set(['Compte', 'HT', 'TVA']);

/** La liste des factures : avec les comptes et le suivi du comptable, ou l'essentiel pour un client. */
function ListeFactures({ simple, lignes }: { simple: boolean; lignes: readonly LigneDocument[] }) {
  const router = useRouter();
  if (!simple)
    return (
      <BoiteDocuments
        nom="factures"
        collection="factures"
        exporter="ventes"
        vide={AUCUNE_FACTURE}
        colonnes={COLONNES_FACTURES}
        lignes={lignes}
      />
    );
  if (!lignes.length) return <Vide titre={AUCUNE_FACTURE.titre}>{AUCUNE_FACTURE.texte}</Vide>;
  const garder = (_: unknown, i: number): boolean =>
    !COLONNES_COMPTABLE.has(COLONNES_FACTURES[i]?.titre ?? '');
  return (
    <Liste
      boutonsFixes
      nom="factures"
      colonnes={COLONNES_FACTURES.filter(garder)}
      lignes={lignes.map(({ adresse, ...l }) => ({
        ...l,
        cases: l.cases.filter(garder),
        rendu: l.rendu?.filter(garder),
        ouvrir: adresse ? () => router.push(adresse) : undefined,
      }))}
    />
  );
}

/** Range tout le montant d'une facture dans un compte, depuis la liste. */
function useClassementVente(): (f: Facture, compte: string) => Promise<boolean> {
  const { valider } = useDossier();
  return (f, compte) => valider(ventilerVente(f, [{ compte, libelle: '', ht: 0, tva: 0 }]));
}

const ETATS_DEVIS = ['envoye', 'accepte', 'refuse'] as const;

function ListeDevis() {
  const { moi, d, y, aujourdhui, enregistrer } = useDossier();
  const ecrit = !moi.lecture;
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
        {ecrit && <Button onClick={() => setOuvert({ devis: null })}>Nouveau devis</Button>}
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
                    disabled={!ecrit}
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
                {ecrit && (
                  <Button variant="outline" size="sm" onClick={() => setOuvert({ devis: dv })}>
                    Modifier
                  </Button>
                )}
                {ecrit && facturable && (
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

/** Onglet Ventes : factures, devis, clients, comptes, relances et modèle de facture, et la page de chaque facture et de chaque compte. */
export function EcranVentes({ chemin }: { chemin: readonly string[] }) {
  const { societeId, simple, d, aujourdhui } = useDossier();
  const [partie = '', id = ''] = chemin;
  const relances = Number(/\d+/.exec(compteurRelances(d, aujourdhui))?.[0] ?? 0);
  const adresse = (...suite: string[]): string => adressePage(societeId, 'ventes', ...suite);
  const page = ['devis', 'clients', 'comptes', 'relances', 'modele'].includes(partie)
    ? partie
    : partie === 'compte'
      ? 'comptes'
      : '';

  return (
    <PageBoite
      nom={simple ? 'Factures et devis' : 'Ventes'}
      page={page}
      menu={[
        { page: '', nom: 'Factures', adresse: adresse() },
        { page: 'devis', nom: 'Devis', adresse: adresse('devis') },
        { page: 'clients', nom: 'Clients', adresse: adresse('clients') },
        ...(simple
          ? []
          : [{ page: 'comptes', nom: 'Comptes clients', adresse: adresse('comptes') }]),
        { page: 'relances', nom: 'Relances', adresse: adresse('relances'), compteur: relances },
        { page: 'modele', nom: 'Modèle de facture', adresse: adresse('modele') },
      ]}
    >
      {page === 'devis' && <ListeDevis />}
      {page === 'clients' && <Clients />}
      {page === 'comptes' &&
        !simple &&
        (partie === 'compte' && id ? (
          <DetailCompte key={id} sens="clients" cle={id} />
        ) : (
          <ComptesTiers sens="clients" />
        ))}
      {page === 'relances' && <Relances />}
      {page === 'modele' && <ModeleDeFacture />}
      {page === '' &&
        (partie === 'facture' && id ? <DetailFacture key={id} id={id} /> : <Factures />)}
    </PageBoite>
  );
}
