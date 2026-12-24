'use client';

import {
  type LigneLiasse,
  controleOuverture,
  ecranBilan,
  enregistrerOuverture,
  etatFiscal,
  eur,
  ficheOuverture,
  fichePlaquette,
  mentionDuBilan,
  num,
  ouvYear,
  pasDeBilan,
  preparerPlaquette,
  textesPlaquette,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { useTelechargement } from '@/lib/client/telechargement';
import { adressePage } from '@/lib/types';

/** Le bilan d'ouverture : les chiffres au 1er janvier du premier exercice suivi (`ouvForm` de la v1). */
function BilanOuverture({ fermer }: { fermer: () => void }) {
  const { d, y, valider } = useDossier();
  const [fiche] = useState(() => ficheOuverture(d, y));
  const [saisie, setSaisie] = useState<Record<string, string>>(() =>
    Object.fromEntries(fiche.champs.map((c) => [c.cle, c.valeur])),
  );
  const [envoi, setEnvoi] = useState(false);
  const controle = controleOuverture(d, y, saisie);

  return (
    <Fenetre titre="Bilan d'ouverture" ouverte fermer={fermer} large>
      <p className="aide">{fiche.aide}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setEnvoi(true);
          const R = enregistrerOuverture(saisie, d.ouv);
          // un nouveau capital est aussi changé sur les factures : il ne se tape qu'une fois
          if (R.ok) R.modifications.push(...mentionDuBilan(d, num(saisie.capital)));
          void valider(R)
            .then((ok) => {
              if (ok) fermer();
            })
            .finally(() => setEnvoi(false));
        }}
      >
        <Grille colonnes={2}>
          {fiche.champs.map((c) => (
            <Champ key={c.cle} libelle={c.libelle}>
              <Input
                inputMode={c.type === 'int' ? 'numeric' : 'decimal'}
                value={saisie[c.cle] ?? ''}
                onChange={(e) => setSaisie((s) => ({ ...s, [c.cle]: e.target.value }))}
              />
            </Champ>
          ))}
        </Grille>
        <p className={controle.equilibre ? 'aide' : 'aide alerte'} data-testid="controle-ouverture">
          {controle.texte}
        </p>
        <BoutonsFenetre>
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
 * Quelques lignes de présentation avant de créer la plaquette pour la banque.
 * Elles sont gardées dans la fiche de la société, sauf pour un compte en
 * lecture seule : sa plaquette est quand même faite avec ce qu'il a tapé.
 */
export function Plaquette({ fermer }: { fermer: () => void }) {
  const { d, y, moi, enregistrer } = useDossier();
  const telecharger = useTelechargement();
  const [saisie, setSaisie] = useState(() => fichePlaquette(d.cfg));
  const [envoi, setEnvoi] = useState(false);
  const T = textesPlaquette.champs;

  const creer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      const P = preparerPlaquette(d.cfg, saisie, moi.lecture);
      if (P.modifications.length) await enregistrer(P.modifications);
      const tapee = new URLSearchParams({
        format: 'pdf',
        annee: String(y),
        presentation: P.cfg.presentation ?? '',
        dirigeant: P.cfg.dirigeant ?? '',
        creation: P.cfg.creation ?? '',
        demande: P.cfg.demande ?? '',
      });
      fermer();
      await telecharger(`/exports/plaquette?${tapee.toString()}`, `plaquette-${y}.pdf`);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Fenetre titre={textesPlaquette.titre} ouverte fermer={fermer}>
      <p className="aide">{textesPlaquette.aide(y)}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void creer();
        }}
      >
        <Champ libelle={T.presentation.libelle}>
          <Textarea
            rows={4}
            maxLength={4000}
            placeholder={T.presentation.exemple}
            value={saisie.presentation}
            onChange={(e) => setSaisie((s) => ({ ...s, presentation: e.target.value }))}
          />
        </Champ>
        <Grille colonnes={2}>
          <Champ libelle={T.dirigeant.libelle}>
            <Input
              maxLength={300}
              placeholder={T.dirigeant.exemple}
              value={saisie.dirigeant}
              onChange={(e) => setSaisie((s) => ({ ...s, dirigeant: e.target.value }))}
            />
          </Champ>
          <Champ libelle={T.creation.libelle}>
            <Input
              type="date"
              value={saisie.creation}
              onChange={(e) => setSaisie((s) => ({ ...s, creation: e.target.value }))}
            />
          </Champ>
        </Grille>
        <Champ libelle={T.demande.libelle}>
          <Input
            maxLength={1000}
            placeholder={T.demande.exemple}
            value={saisie.demande}
            onChange={(e) => setSaisie((s) => ({ ...s, demande: e.target.value }))}
          />
        </Champ>
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            {textesPlaquette.bouton}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </Fenetre>
  );
}

function LignesLiasse({ lignes }: { lignes: LigneLiasse[] }) {
  return lignes.map((l) => {
    const Ligne = l.total ? LigneTotal : 'tr';
    return (
      <Ligne key={l.ligne}>
        <Td>
          <b>{l.ligne}</b>
        </Td>
        <Td>{l.libelle}</Td>
        <Td droite>{l.montant}</Td>
      </Ligne>
    );
  });
}

const TITRES_LIASSE = (
  <thead>
    <tr>
      <Th>Ligne</Th>
      <Th>Rubrique</Th>
      <Th droite>Montant (€)</Th>
    </tr>
  </thead>
);

/** Le bilan au 31 décembre, puis la liasse fiscale 2033-A et 2033-B. */
export function BilanEtLiasse({ plaquette }: { plaquette: () => void }) {
  const { d, y, societeId } = useDossier();
  const telecharger = useTelechargement();
  const [ouverture, setOuverture] = useState(false);
  const E = useMemo(() => ecranBilan(d, y), [d, y]);
  const F = useMemo(() => etatFiscal(d, y), [d, y]);
  const exporter = (document: string, format: 'pdf' | 'csv'): void =>
    void telecharger(
      `/exports/${document}?format=${format}&annee=${y}`,
      `${document}-${y}.${format}`,
    );

  return (
    <>
      <Card data-testid="bilan">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="m-0">Bilan au 31 décembre {y}</h3>
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" onClick={() => setOuverture(true)}>
              Bilan d&apos;ouverture
            </Button>
            <Button onClick={() => exporter('comptes', 'pdf')}>Comptes annuels (PDF)</Button>
            <Button variant="outline" onClick={plaquette}>
              Plaquette banque
            </Button>
            <Button variant="outline" onClick={() => exporter('bilan', 'pdf')}>
              PDF
            </Button>
            <Button variant="outline" onClick={() => exporter('bilan', 'csv')}>
              CSV
            </Button>
          </div>
        </div>
        {E ? (
          <>
            <Grille colonnes={2} className="gap-6">
              <div>
                <h3>Actif</h3>
                <Table data-testid="bilan-actif">
                  <thead>
                    <tr>
                      <Th />
                      <Th droite>Brut</Th>
                      <Th droite>Amort.</Th>
                      <Th droite>Net</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {E.actif.map((l) => {
                      const Ligne = l.total ? LigneTotal : 'tr';
                      return (
                        <Ligne key={l.k}>
                          <Td>{l.libelle}</Td>
                          <Td droite>{eur(l.brut)}</Td>
                          <Td droite>{l.amort ? eur(l.amort) : ''}</Td>
                          <Td droite>{eur(l.net)}</Td>
                        </Ligne>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
              <div>
                <h3>Passif</h3>
                <Table data-testid="bilan-passif">
                  <thead>
                    <tr>
                      <Th />
                      <Th droite>Montant</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {E.passif.map((l) => {
                      const Ligne = l.total ? LigneTotal : 'tr';
                      return (
                        <Ligne key={l.k}>
                          <Td>
                            {l.retrait ? (
                              <span className="pl-3.5 opacity-80">{l.libelle}</span>
                            ) : (
                              l.libelle
                            )}
                          </Td>
                          <Td droite>{eur(l.montant)}</Td>
                        </Ligne>
                      );
                    })}
                  </tbody>
                </Table>
              </div>
            </Grille>
            <p className={E.equilibre ? 'aide' : 'aide alerte'} data-testid="etat-bilan">
              {E.etat}
            </p>
            {E.attente && <p className="aide alerte">{E.attente}</p>}
            <p className="note">{E.note}</p>
          </>
        ) : (
          <p className="aide" data-testid="etat-bilan">
            {pasDeBilan(ouvYear(d, y))}
          </p>
        )}
      </Card>

      <Card data-testid="liasse">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="m-0">Liasse fiscale</h3>
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={() => exporter('liasse', 'pdf')}>PDF</Button>
            <Button variant="outline" onClick={() => exporter('liasse', 'csv')}>
              CSV
            </Button>
          </div>
        </div>
        <p className={F.remplis === F.total ? 'aide' : 'aide alerte'} data-testid="etat-fiscal">
          {F.phrase}
          {F.remplis < F.total && ' pour le bilan et la liasse'}.{' '}
          <Link href={adressePage(societeId, 'societe', 'bilan-liasse')}>
            {F.remplis < F.total ? 'Compléter' : 'Voir'}
          </Link>
        </p>
        {E && (
          <>
            <Grille colonnes={2} className="gap-6">
              <div>
                <h3>2033-A · Bilan simplifié</h3>
                <Table data-testid="liasse-a">
                  {TITRES_LIASSE}
                  <tbody>
                    <tr>
                      <Td colSpan={3}>
                        <b>Actif</b> (brut / amortissements)
                      </Td>
                    </tr>
                    <LignesLiasse lignes={E.liasse.actif} />
                    <tr>
                      <Td colSpan={3}>
                        <b>Passif</b>
                      </Td>
                    </tr>
                    <LignesLiasse lignes={E.liasse.passif} />
                  </tbody>
                </Table>
              </div>
              <div>
                <h3>2033-B · Compte de résultat simplifié</h3>
                <Table data-testid="liasse-b">
                  {TITRES_LIASSE}
                  <tbody>
                    <LignesLiasse lignes={E.liasse.resultat} />
                  </tbody>
                </Table>
              </div>
            </Grille>
            <p className="note">{E.liasse.note}</p>
          </>
        )}
      </Card>
      {ouverture && <BilanOuverture fermer={() => setOuverture(false)} />}
    </>
  );
}
