'use client';

import {
  AUCUN_DOCUMENT,
  DOCUMENTS_A_JOUR,
  DOC_CAT,
  DOC_T,
  type ModeZip,
  type OuvertureDocument,
  TITRE_ALERTES_DOCUMENTS,
  aideDocument,
  alertesDocuments,
  docCompteur,
  docParCategorie,
  docZipArchive,
  docZipListe,
  enregistrerDocument,
  ficheDocument,
  finProposee,
  frDate,
  messagesDocument,
  supprimerDocument,
} from '@compta/engine';
import { useMemo, useState } from 'react';
import { Liste } from '@/components/liste';
import { BarreTitre, BoutonSupprimer, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, Vide } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { CHAMP, Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Actions } from '@/components/ui/table';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, adresseFichier, envoyerFichier } from '@/lib/client/api';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';

/** Ajouter un document, en déposer une nouvelle version, ou modifier sa fiche (`docForm` de la v1). */
function FormulaireDocument({
  ouverture,
  fermer,
}: {
  ouverture: OuvertureDocument;
  fermer: () => void;
}) {
  const { societeId, d, aujourdhui, valider } = useDossier();
  const dire = useMessage();
  const [fiche] = useState(() => ficheDocument(d, ouverture, aujourdhui));
  const [saisie, setSaisie] = useState({
    type: fiche.type,
    nom: fiche.nom,
    dateDoc: fiche.dateDoc,
    expire: fiche.expire,
    note: fiche.note,
  });
  const [aide, setAide] = useState(fiche.aide);
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const modifie = !fiche.avecFichier;

  /** Le type ou la date change : le conseil suit, et la date de fin est proposée de nouveau (sauf en modification). */
  const proposer = (suite: { type?: string; dateDoc?: string }): void => {
    setSaisie((s) => {
      const n = { ...s, ...suite };
      if (suite.type && fiche.nomSuitLeType) n.nom = DOC_T[suite.type]?.l ?? n.nom;
      if (!modifie) n.expire = finProposee(n.type, n.dateDoc);
      return n;
    });
    setAide(aideDocument(suite.type ?? saisie.type, true));
  };

  const enregistrer = async (): Promise<void> => {
    if (!modifie && !fichier) {
      dire(messagesDocument.sansFichier);
      return;
    }
    setEnvoi(true);
    try {
      let depose = null;
      if (!modifie && fichier) {
        try {
          const r = await envoyerFichier(societeId, fichier);
          depose = { id: r.id, name: fichier.name, type: fichier.type || '', size: fichier.size };
        } catch (e) {
          dire(e instanceof ErreurApi && e.message ? e.message : messagesDocument.envoiImpossible);
          return;
        }
      }
      const r = enregistrerDocument(
        d,
        ouverture,
        saisie,
        depose,
        new Date().toISOString(),
        aujourdhui,
      );
      if (await valider(r)) fermer();
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre={fiche.titre} ouverte fermer={fermer}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void enregistrer();
        }}
      >
        <Champ libelle="Type de document">
          <Select value={saisie.type} onChange={(e) => proposer({ type: e.target.value })}>
            {DOC_CAT.map(([cle, libelle, types]) => (
              <optgroup key={cle} label={libelle}>
                {types.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Champ>
        <Champ libelle="Nom affiché">
          <Input
            required
            value={saisie.nom}
            onChange={(e) => setSaisie((s) => ({ ...s, nom: e.target.value }))}
          />
        </Champ>
        {fiche.avecFichier && (
          <Champ libelle="Fichier (PDF ou photo)">
            <input
              type="file"
              required
              className={CHAMP}
              data-testid="fichier-document"
              accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
            />
          </Champ>
        )}
        <Grille colonnes={2}>
          <Champ libelle="Date du document">
            <Input
              type="date"
              value={saisie.dateDoc}
              onChange={(e) => proposer({ dateDoc: e.target.value })}
            />
          </Champ>
          <Champ libelle="Valable jusqu'au">
            <Input
              type="date"
              value={saisie.expire}
              onChange={(e) => setSaisie((s) => ({ ...s, expire: e.target.value }))}
            />
          </Champ>
        </Grille>
        <p className="aide">{aide}</p>
        <Champ libelle="Note (facultatif)">
          <Input
            value={saisie.note}
            onChange={(e) => setSaisie((s) => ({ ...s, note: e.target.value }))}
          />
        </Champ>
        <BoutonsFenetre
          droite={
            fiche.supprimable && (
              <BoutonSupprimer
                supprimer={async () => {
                  const doc = d.documents.find((x) => x.id === ouverture.modifie);
                  if (doc && (await valider(supprimerDocument(doc)))) fermer();
                }}
              />
            )
          }
        >
          <Button type="submit" disabled={envoi}>
            {envoi && !modifie ? messagesDocument.envoi : 'Enregistrer'}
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
 * Onglet Documents : le dossier permanent de la société et ses attestations,
 * rangés par catégorie, avec leur date de fin, leurs anciennes versions et le
 * téléchargement en une archive.
 */
export function EcranDocuments() {
  const { moi, d, aujourdhui } = useDossier();
  const dire = useMessage();
  const telecharger = useTelechargement();
  const [ouverture, setOuverture] = useState<OuvertureDocument | null>(null);
  const alertes = useMemo(() => alertesDocuments(d, aujourdhui), [d, aujourdhui]);
  const categories = useMemo(() => docParCategorie(d, aujourdhui), [d, aujourdhui]);

  const archive = (mode: ModeZip): void => {
    const n = docZipListe(d, mode, aujourdhui).length;
    if (!n) {
      dire(mode === 'att' ? 'Aucune attestation à jour à télécharger' : 'Aucun document');
      return;
    }
    dire(`Préparation de ${n} fichier${n > 1 ? 's' : ''}…`);
    void telecharger(`/documents/archive?mode=${mode}`, docZipArchive(d, mode, aujourdhui));
  };

  return (
    <section aria-label="Documents">
      <BarreTitre
        titre="Documents de la société"
        sousTitre={<span data-testid="compteur-documents">{docCompteur(d)}</span>}
      >
        {!moi.lecture && <Button onClick={() => setOuverture({})}>Ajouter un document</Button>}
        <Button variant="outline" onClick={() => archive('att')}>
          Attestations à jour (.zip)
        </Button>
        <Button variant="outline" onClick={() => archive('tout')}>
          Dossier complet (.zip)
        </Button>
      </BarreTitre>

      {alertes.length ? (
        <Card className="mt-0 border-l-4 border-l-[#d64541]" data-testid="alertes-documents">
          <h3 className="mb-2">{TITRE_ALERTES_DOCUMENTS}</h3>
          <ul className="m-0 list-disc pl-5">
            {alertes.map((a, i) => (
              <li key={i}>
                {a.gras && <b>{a.gras}</b>}
                {a.texte}
                <button
                  type="button"
                  className="cursor-pointer underline"
                  onClick={() =>
                    setOuverture('remplace' in a ? { remplace: a.remplace } : { type: a.type })
                  }
                >
                  {a.action}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <Card className="mt-0 border-l-4 border-l-[#2bb673]" data-testid="alertes-documents">
          <b>{DOCUMENTS_A_JOUR}</b>
        </Card>
      )}

      {categories.length ? (
        categories.map((c) => (
          <div key={c.cle}>
            <h3 className="mt-6">{c.libelle}</h3>
            <Liste
              nom={'documents-' + c.cle}
              colonnes={[
                { titre: 'Document' },
                { titre: 'Date' },
                { titre: 'Validité' },
                { titre: 'Versions' },
                { titre: '' },
              ]}
              lignes={c.documents.map(({ d: doc, s, anciennes }) => ({
                cle: doc.id,
                cases: [
                  [doc.nom, doc.fichier?.name, doc.note].filter(Boolean).join(' '),
                  frDate(doc.dateDoc) || '—',
                  s.t,
                  anciennes.length
                    ? `${anciennes.length} ancienne${anciennes.length > 1 ? 's' : ''}`
                    : '—',
                  '',
                ],
                rendu: [
                  <span key="d">
                    <a
                      href={adresseFichier(doc.fichier?.id ?? '')}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <b>{doc.nom}</b>
                    </a>
                    <span className="text-muted-foreground block text-xs">
                      {doc.fichier?.name ?? ''}
                      {doc.note ? ' · ' + doc.note : ''}
                    </span>
                  </span>,
                  undefined,
                  <Badge
                    key="v"
                    variant={s.cls === 'no' ? 'no' : s.cls === 'ok' ? 'ok' : 'default'}
                  >
                    {s.t}
                  </Badge>,
                  anciennes.length ? (
                    <details key="a">
                      <summary className="cursor-pointer">
                        {anciennes.length} ancienne{anciennes.length > 1 ? 's' : ''}
                      </summary>
                      {anciennes.map((o) => (
                        <div key={o.id}>
                          <a
                            href={adresseFichier(o.fichier?.id ?? '')}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {frDate(o.dateDoc) || o.fichier?.name}
                          </a>
                        </div>
                      ))}
                    </details>
                  ) : (
                    '—'
                  ),
                  <Actions key="b">
                    {!moi.lecture && (
                      <>
                        <Button size="sm" onClick={() => setOuverture({ remplace: doc.id })}>
                          Nouvelle version
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setOuverture({ modifie: doc.id })}
                        >
                          Modifier
                        </Button>
                      </>
                    )}
                  </Actions>,
                ],
              }))}
            />
          </div>
        ))
      ) : (
        <div className="mt-5">
          <Vide titre={AUCUN_DOCUMENT.titre}>{AUCUN_DOCUMENT.texte}</Vide>
        </div>
      )}
      <p className="note">
        Kbis, statuts, bail, attestations URSSAF et fiscale, assurances, DUERP… Chaque document est
        rangé par catégorie avec sa date de fin. « Nouvelle version » remplace un document en
        gardant l&apos;ancien. Le dossier complet contient aussi les anciennes versions, rangées à
        part.
      </p>
      {ouverture && (
        <FormulaireDocument
          key={JSON.stringify(ouverture)}
          ouverture={ouverture}
          fermer={() => setOuverture(null)}
        />
      )}
    </section>
  );
}
