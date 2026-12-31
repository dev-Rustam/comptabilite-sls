'use client';

import {
  type Achat,
  AUCUN_ACHAT,
  etatReglementAchat,
  eur,
  factureAchat,
  fournisseurs,
  frDate,
  listeAchats,
  resumeVentilation,
  suiviAchat,
  ventilationAchat,
  ventilerAchat,
  sansJustificatif,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArticlesAjoutes } from '@/components/articles/a-verifier';
import { BoiteDocuments } from '@/components/boite/boite-documents';
import { CompteLigne, MontantTva } from '@/components/boite/compte-ligne';
import { PageBoite } from '@/components/boite/page-boite';
import { Liste } from '@/components/liste';
import { BarreTitre, Etiquette } from '@/components/outils';
import { AchatsTropDeduits } from '@/components/tva-recuperee';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Vide } from '@/components/ui/card';
import { Actions } from '@/components/ui/table';
import { adresseFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { adressePage } from '@/lib/types';
import { ComptesTiers, DetailCompte, LienCompte } from '../comptes-tiers';
import { DetailAchat } from './detail-achat';
import { FormulaireAchat } from './formulaire-achat';

function ListeDesAchats() {
  const { societeId, moi, d, y, q, valider } = useDossier();
  const [ouvert, setOuvert] = useState<{ achat: Achat | null } | null>(null);
  const L = useMemo(() => listeAchats(d, y, q), [d, y, q]);
  const reglements = useMemo(
    () => new Map(L.map(({ a }) => [a.id, etatReglementAchat(d, a)])),
    [d, L],
  );
  // les colonnes de l'import n'encombrent que ceux qui importent
  const imports = L.some(({ t }) => t.droits || t.auto);

  return (
    <>
      <BarreTitre titre="Achats et imports">
        {!moi.lecture && <Button onClick={() => setOuvert({ achat: null })}>Nouvel achat</Button>}
      </BarreTitre>
      <AchatsTropDeduits />
      <ArticlesAjoutes genre="achats" />
      <BoiteDocuments
        nom="achats"
        collection="achats"
        exporter="achats"
        vide={AUCUN_ACHAT}
        colonnes={[
          { titre: 'Date' },
          { titre: 'Fournisseur' },
          { titre: 'Compte de charge' },
          { titre: 'HT', droite: true },
          ...(imports ? [{ titre: 'Droits', droite: true }] : []),
          { titre: 'TVA payée', droite: true },
          ...(imports ? [{ titre: 'TVA autoliq.', droite: true }] : []),
          { titre: 'Justificatif' },
          { titre: 'Rapprochement' },
          { titre: '' },
        ]}
        lignes={L.map(({ a, t, type }) => {
          const adresse = adressePage(societeId, 'achats', 'achat', a.id);
          const V = ventilationAchat(a);
          const rapproche = reglements.get(a.id) ?? { niveau: 'neutre', texte: 'À rapprocher' };
          return {
            cle: a.id,
            suivi: suiviAchat(a),
            adresse,
            cases: [
              frDate(a.date),
              [a.fournisseur, type, a.libelle].filter(Boolean).join(' '),
              resumeVentilation(V),
              eur(t.ht),
              ...(imports ? [t.droits ? eur(t.droits) : '—'] : []),
              eur(t.tva),
              ...(imports ? [t.auto ? eur(t.auto) : '—'] : []),
              a.justif ? a.justif.name || 'Voir' : sansJustificatif(a) ? 'Manquant' : 'Trajet',
              rapproche.texte,
              '',
            ],
            rendu: [
              undefined,
              <span key="f">
                <Link href={adresse} className="font-bold">
                  {a.fournisseur || 'Sans nom'}
                </Link>
                <span className="text-muted-foreground block text-[13px]">
                  {[type, a.libelle].filter(Boolean).join(' · ')}
                </span>
              </span>,
              <CompteLigne
                key="c"
                nom={`Compte de l'achat ${a.fournisseur ?? ''}`}
                lignes={V}
                genre="achat"
                classer={(compte, cle) =>
                  valider(ventilerAchat(d, a, [{ compte, cle, libelle: '', ht: 0, tva: 0 }]))
                }
              />,
              undefined,
              ...(imports ? [undefined] : []),
              <MontantTva key="tva" montant={t.tva} compte="44566" facture={factureAchat(a).tva} />,
              ...(imports ? [undefined] : []),
              a.justif ? (
                <a
                  key="j"
                  href={adresseFichier(a.justif.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all"
                >
                  {a.justif.name || 'Voir'}
                </a>
              ) : (
                <span key="j">
                  {sansJustificatif(a) ? <Badge variant="no">Manquant</Badge> : 'Trajet'}
                </span>
              ),
              <Etiquette key="r" e={rapproche} />,
              <Actions key="a">
                {!moi.lecture && (
                  <Button variant="outline" size="sm" onClick={() => setOuvert({ achat: a })}>
                    Modifier
                  </Button>
                )}
              </Actions>,
            ],
          };
        })}
      />
      {ouvert && (
        <FormulaireAchat
          key={ouvert.achat?.id ?? 'nouvel'}
          achat={ouvert.achat}
          fermer={() => setOuvert(null)}
        />
      )}
    </>
  );
}

function Fournisseurs() {
  const { d, y } = useDossier();
  const L = useMemo(() => fournisseurs(d, y), [d, y]);
  return (
    <>
      <BarreTitre titre="Fournisseurs" sousTitre={`D'après tes achats de ${y}`} />
      {L.length ? (
        <Liste
          nom="fournisseurs"
          colonnes={[
            { titre: 'Fournisseur' },
            { titre: 'Achats', droite: true },
            { titre: 'HT', droite: true },
            { titre: 'Total payé', droite: true },
            { titre: 'Dernier achat' },
            { titre: 'Justificatifs' },
          ]}
          lignes={L.map((f) => ({
            cle: f.nom,
            cases: [
              f.nom,
              String(f.n),
              eur(f.ht),
              eur(f.paye),
              frDate(f.dernier),
              f.manquants ? `${f.manquants} manquant${f.manquants > 1 ? 's' : ''}` : 'Complet',
            ],
            rendu: [<LienCompte key="n" sens="fournisseurs" nom={f.nom} />],
          }))}
        />
      ) : (
        <Vide titre={`Aucun fournisseur en ${y}`}>
          Ils apparaissent tout seuls avec tes achats.
        </Vide>
      )}
    </>
  );
}

/** Onglet Achats et imports : les achats, les fournisseurs et leurs comptes, et la page de chaque achat. */
export function EcranAchats({ chemin }: { chemin: readonly string[] }) {
  const { societeId } = useDossier();
  const [partie = '', id = ''] = chemin;
  const page =
    partie === 'compte' ? 'comptes' : ['fournisseurs', 'comptes'].includes(partie) ? partie : '';
  return (
    <PageBoite
      nom="Achats et imports"
      page={page}
      menu={[
        { page: '', nom: 'Achats', adresse: adressePage(societeId, 'achats') },
        {
          page: 'fournisseurs',
          nom: 'Fournisseurs',
          adresse: adressePage(societeId, 'achats', 'fournisseurs'),
        },
        {
          page: 'comptes',
          nom: 'Comptes fournisseurs',
          adresse: adressePage(societeId, 'achats', 'comptes'),
        },
      ]}
    >
      {page === 'fournisseurs' ? (
        <Fournisseurs />
      ) : partie === 'compte' && id ? (
        <DetailCompte key={id} sens="fournisseurs" cle={id} />
      ) : page === 'comptes' ? (
        <ComptesTiers sens="fournisseurs" />
      ) : partie === 'achat' && id ? (
        <DetailAchat key={id} id={id} />
      ) : (
        <ListeDesAchats />
      )}
    </PageBoite>
  );
}
