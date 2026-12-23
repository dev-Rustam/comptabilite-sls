'use client';

import {
  type ChampSociete,
  type ConfigSociete,
  type SaisieSociete,
  ccnAppliquer,
  ccnInfos,
  enregistrerSociete,
  ficheSociete,
  regler,
  remplacer,
  societeDepuisAnnuaire,
} from '@compta/engine';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { NouvelleSociete } from '@/components/cadre/nouvelle-societe';
import { Grille, RechercheEntreprise } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { cn } from '@/lib/utils';
import { ComptesEtSocietes } from './comptes';
import { Matricules } from './matricules';
import { SecuriteCompte } from './securite';

/** La fiche de la société, telle qu'elle apparaît sur les factures. */
function FicheSociete({ depart }: { depart: ConfigSociete }) {
  const { d, moi, enregistrer, valider } = useDossier();
  const dire = useMessage();
  const router = useRouter();
  /** La fiche en mémoire : celle de la société, complétée par l'annuaire (conventions, dirigeant…). */
  const [cfg, setCfg] = useState(depart);
  const [saisie, setSaisie] = useState<SaisieSociete>(() => ficheSociete(depart));
  const [recherche, setRecherche] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [ajout, setAjout] = useState(false);
  const dossier = useMemo(() => ({ ...d, cfg }), [d, cfg]);
  const naf = saisie.naf.trim();
  const convention = useMemo(() => ccnInfos(dossier, naf), [dossier, naf]);

  const champ = (
    k: ChampSociete,
  ): { value: string; onChange: (e: { target: { value: string } }) => void } => ({
    value: saisie[k],
    onChange: (e) => setSaisie((s) => ({ ...s, [k]: e.target.value })),
  });

  const sauver = async (): Promise<void> => {
    setEnvoi(true);
    try {
      // le nom de la société change aussi dans la liste des sociétés, en haut de l'écran
      if (await valider(enregistrerSociete(cfg, saisie))) router.refresh();
    } finally {
      setEnvoi(false);
    }
  };

  const appliquerConvention = async (): Promise<void> => {
    const A = ccnAppliquer(dossier, naf);
    if (!A) return;
    const ok = await enregistrer([
      ...A.salaries.map(({ id, ...fiche }) => remplacer('salaries', id, fiche)),
      regler('social', A.soc),
      regler('societe', A.cfg),
    ]);
    if (ok) dire(A.message);
  };

  return (
    <form
      className="max-w-[760px]"
      onSubmit={(e) => {
        e.preventDefault();
        void sauver();
      }}
    >
      <RechercheEntreprise
        id="recherche-societe"
        libelle="Retrouver ta société par son SIRET ou SIREN"
        valeur={recherche}
        changer={setRecherche}
        trouver={(e) => {
          const R = societeDepuisAnnuaire(cfg, saisie, e, d.salaries.length);
          setSaisie(R.saisie);
          setCfg(R.cfg);
        }}
      />
      <Grille colonnes={2}>
        <Champ libelle="Nom de la société">
          <Input required {...champ('nom')} />
        </Champ>
        <Champ libelle="Forme et capital (ex. SAS au capital de 5 000 €)">
          <Input {...champ('forme')} />
        </Champ>
        <Champ libelle="Adresse">
          <Input {...champ('adr')} />
        </Champ>
        <Champ libelle="Code postal et ville">
          <Input {...champ('ville')} />
        </Champ>
        <Champ libelle="SIRET">
          <Input {...champ('siret')} />
        </Champ>
        <Champ libelle="N° TVA intracommunautaire">
          <Input {...champ('tvai')} />
        </Champ>
        <Champ libelle="RCS (ville)">
          <Input {...champ('rcs')} />
        </Champ>
        <Champ libelle="IBAN">
          <Input {...champ('iban')} />
        </Champ>
        <Champ libelle="Email">
          <Input type="email" {...champ('mail')} />
        </Champ>
        <Champ libelle="Préfixe des factures">
          <Input placeholder="F" {...champ('pref')} />
        </Champ>
        <Champ libelle="Prochain numéro de facture">
          <Input type="number" min={1} step={1} {...champ('next')} />
        </Champ>
        <Champ libelle="Délai de paiement (jours)">
          <Input type="number" min={0} step={1} {...champ('delai')} />
        </Champ>
        <Champ libelle="Préfixe des devis">
          <Input placeholder="D" {...champ('prefDevis')} />
        </Champ>
        <Champ libelle="Prochain numéro de devis">
          <Input type="number" min={1} step={1} {...champ('nextDevis')} />
        </Champ>
        <Champ libelle="Code APE / NAF">
          <Input {...champ('naf')} />
        </Champ>
        <Champ libelle="Convention collective (pour les bulletins)">
          <Input placeholder="aucune" {...champ('convention')} />
        </Champ>
        {convention && (
          <Card
            className={cn(
              'col-span-full mt-1.5 mb-3.5',
              !convention.inconnue && 'border-l-4 border-l-[#2bb673]',
            )}
            data-testid="convention"
          >
            <b>{convention.titre}</b>
            {convention.inconnue ? (
              <p className="aide mt-1.5 mb-0">{convention.lignes[0]}</p>
            ) : (
              <>
                <ul className="my-2 list-disc pl-5">
                  {convention.lignes.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
                {convention.avertissement && (
                  <p className="aide mt-0 mb-2">{convention.avertissement}</p>
                )}
                <Button size="sm" onClick={() => void appliquerConvention()}>
                  Appliquer ces taux à mes salariés et ces organismes
                </Button>
              </>
            )}
          </Card>
        )}
        <Champ libelle="Solde du compte bancaire (€)">
          <Input inputMode="decimal" placeholder="ex. 12450,30" {...champ('soldeBanque')} />
        </Champ>
        <Champ libelle="À la date du">
          <Input type="date" {...champ('soldeDate')} />
        </Champ>
        <Champ libelle="Taux réduit d'impôt sur les sociétés (15 %)">
          <Select {...champ('isReduit')}>
            <option value="oui">Oui, ma société y a droit</option>
            <option value="non">Non, 25 % sur tout</option>
          </Select>
        </Champ>
        <Champ libelle="Plafond du taux réduit (€)">
          <Input inputMode="decimal" {...champ('isPlafond')} />
        </Champ>
      </Grille>
      <p className="aide">
        Le solde bancaire sert à la trésorerie : indique le solde d&apos;une date, l&apos;outil
        ajoute ensuite les mouvements importés. Le taux réduit de 15 % s&apos;applique jusqu&apos;à
        42 500 € de bénéfice si ta société remplit les conditions (chiffre d&apos;affaires de moins
        de 10 millions d&apos;euros, capital entièrement libéré et détenu à 75 % au moins par des
        personnes physiques).
      </p>
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" disabled={envoi}>
          Enregistrer
        </Button>
        {moi.role === 'superadmin' && (
          <Button variant="outline" onClick={() => setAjout(true)}>
            Ajouter une autre société
          </Button>
        )}
      </div>
      <NouvelleSociete ouverte={ajout} fermer={() => setAjout(false)} />
    </form>
  );
}

/**
 * Onglet Société : la fiche de la société, la convention collective déduite
 * du code APE, la sécurité de mon compte et, pour les super administrateurs,
 * les comptes et les sociétés.
 */
export function EcranSociete() {
  const { d, moi, pret } = useDossier();
  // la fiche repart de ce qui est enregistré dès que cela change (chargement, enregistrement)
  const cle = useMemo(() => JSON.stringify(d.cfg), [d.cfg]);
  return (
    <section aria-label="Société">
      <h2>Ta société</h2>
      <p className="aide">Ces informations apparaissent sur tes factures.</p>
      <FicheSociete key={(pret ? 'p' : 'c') + cle} depart={d.cfg} />
      <Matricules key={'m' + (d.cfg.matricule ?? '')} />
      <SecuriteCompte />
      {moi.role === 'superadmin' && <ComptesEtSocietes />}
    </section>
  );
}
