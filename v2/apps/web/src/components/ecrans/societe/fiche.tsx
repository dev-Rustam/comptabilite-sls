'use client';

import {
  type ChampSociete,
  type ConfigSociete,
  type SaisieSociete,
  capitalDeLaFiche,
  ccnAppliquer,
  ccnInfos,
  enregistrerSociete,
  ficheSociete,
  regler,
  remplacer,
  societeDepuisAnnuaire,
} from '@compta/engine';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { NouvelleSociete } from '@/components/cadre/nouvelle-societe';
import { Grille, RechercheEntreprise } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { useDossier } from '@/lib/client/dossier';
import { adressePage, estAdministrateur } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * La fiche de la société, partagée entre les pages : chacune montre ses champs,
 * et l'enregistrement garde les autres tels quels.
 */
function useFicheSociete() {
  const { d, valider } = useDossier();
  const router = useRouter();
  /** La fiche en mémoire : celle de la société, complétée par l'annuaire (conventions, dirigeant…). */
  const [cfg, setCfg] = useState<ConfigSociete>(d.cfg);
  const [saisie, setSaisie] = useState<SaisieSociete>(() => ficheSociete(d.cfg));
  const [envoi, setEnvoi] = useState(false);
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
      const R = enregistrerSociete(cfg, saisie);
      // un nouveau capital est aussi changé dans le bilan de départ : il ne se tape qu'une fois
      if (R.ok) R.modifications.push(...capitalDeLaFiche(d, saisie.forme));
      if (await valider(R)) router.refresh();
    } finally {
      setEnvoi(false);
    }
  };
  return { cfg, setCfg, saisie, setSaisie, champ, sauver, envoi };
}

function Formulaire({
  nom,
  sauver,
  envoi,
  boutons,
  children,
}: {
  nom: string;
  sauver: () => Promise<void>;
  envoi: boolean;
  boutons?: ReactNode;
  children: ReactNode;
}) {
  return (
    <form
      aria-label={nom}
      className="max-w-[760px]"
      onSubmit={(e) => {
        e.preventDefault();
        void sauver();
      }}
    >
      {children}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" disabled={envoi}>
          Enregistrer
        </Button>
        {boutons}
      </div>
    </form>
  );
}

/** Le nom, l'adresse, les numéros et l'impôt de la société. */
export function InfosSociete() {
  const { d, moi, societeId } = useDossier();
  const { cfg, setCfg, saisie, setSaisie, champ, sauver, envoi } = useFicheSociete();
  const [recherche, setRecherche] = useState('');
  const [ajout, setAjout] = useState(false);
  const naf = saisie.naf.trim();
  const convention = useMemo(() => ccnInfos({ ...d, cfg }, naf), [d, cfg, naf]);
  return (
    <>
      <Formulaire
        nom="Infos de la société"
        sauver={sauver}
        envoi={envoi}
        boutons={
          estAdministrateur(moi) && (
            <Button variant="outline" onClick={() => setAjout(true)}>
              Ajouter une autre société
            </Button>
          )
        }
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
          <Champ libelle="Email">
            <Input type="email" {...champ('mail')} />
          </Champ>
          <Champ libelle="Code APE / NAF">
            <Input {...champ('naf')} />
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
        {convention && (
          <p className="aide" data-testid="convention-trouvee">
            <b>{convention.titre}</b>. Enregistre, puis regarde ses taux dans{' '}
            <Link href={adressePage(societeId, 'societe', 'paie')}>Société › Paie</Link>.
          </p>
        )}
        <p className="aide">
          Le taux réduit de 15 % s&apos;applique jusqu&apos;à 42 500 € de bénéfice si ta société
          remplit les conditions (chiffre d&apos;affaires de moins de 10 millions d&apos;euros,
          capital entièrement libéré et détenu à 75 % au moins par des personnes physiques).
        </p>
      </Formulaire>
      <NouvelleSociete ouverte={ajout} fermer={() => setAjout(false)} />
    </>
  );
}

/** L'IBAN des factures et le solde de départ de la trésorerie. */
export function FicheBancaire() {
  const { champ, sauver, envoi } = useFicheSociete();
  return (
    <Formulaire nom="Compte bancaire" sauver={sauver} envoi={envoi}>
      <Grille colonnes={3}>
        <Champ libelle="IBAN">
          <Input {...champ('iban')} />
        </Champ>
        <Champ libelle="Solde du compte bancaire (€)">
          <Input inputMode="decimal" placeholder="ex. 12450,30" {...champ('soldeBanque')} />
        </Champ>
        <Champ libelle="À la date du">
          <Input type="date" {...champ('soldeDate')} />
        </Champ>
      </Grille>
      <p className="aide">
        L&apos;IBAN est écrit sur tes factures. Le solde sert à la trésorerie : indique le solde
        d&apos;une date, l&apos;outil ajoute ensuite les mouvements importés. Avec Qonto, il se met
        à jour tout seul.
      </p>
    </Formulaire>
  );
}

/** La numérotation et le délai de paiement. */
export function FicheFacturation() {
  const { champ, sauver, envoi } = useFicheSociete();
  return (
    <Formulaire nom="Facturation" sauver={sauver} envoi={envoi}>
      <Grille colonnes={2}>
        <Champ libelle="Préfixe des factures">
          <Input placeholder="F" {...champ('pref')} />
        </Champ>
        <Champ libelle="Prochain numéro de facture">
          <Input type="number" min={1} step={1} {...champ('next')} />
        </Champ>
        <Champ libelle="Préfixe des devis">
          <Input placeholder="D" {...champ('prefDevis')} />
        </Champ>
        <Champ libelle="Prochain numéro de devis">
          <Input type="number" min={1} step={1} {...champ('nextDevis')} />
        </Champ>
        <Champ libelle="Délai de paiement (jours)">
          <Input type="number" min={0} step={1} {...champ('delai')} />
        </Champ>
      </Grille>
    </Formulaire>
  );
}

/** La convention collective, déduite du code APE, et ses taux à appliquer. */
export function FicheConvention() {
  const { d, enregistrer } = useDossier();
  const dire = useMessage();
  const { champ, sauver, envoi } = useFicheSociete();
  const naf = String(d.cfg.naf ?? '').trim();
  const convention = useMemo(() => ccnInfos(d, naf), [d, naf]);
  const appliquer = async (): Promise<void> => {
    const A = ccnAppliquer(d, naf);
    if (!A) return;
    const ok = await enregistrer([
      ...A.salaries.map(({ id, ...fiche }) => remplacer('salaries', id, fiche)),
      regler('social', A.soc),
      regler('societe', A.cfg),
    ]);
    if (ok) dire(A.message);
  };
  return (
    <Formulaire nom="Convention collective" sauver={sauver} envoi={envoi}>
      <Champ libelle="Convention collective (pour les bulletins)">
        <Input placeholder="aucune" {...champ('convention')} />
      </Champ>
      {convention ? (
        <Card
          className={cn('mt-1.5 mb-3.5', !convention.inconnue && 'border-l-4 border-l-[#2bb673]')}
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
              <Button size="sm" onClick={() => void appliquer()}>
                Appliquer ces taux à mes salariés et ces organismes
              </Button>
            </>
          )}
        </Card>
      ) : (
        <p className="aide">
          Remplis le code APE dans « Infos » : la convention qui va avec s&apos;affiche ici.
        </p>
      )}
    </Formulaire>
  );
}
