'use client';

import {
  LIEN_HEURES,
  MOTIF_DEPOT_MAX,
  MOYENS_DEPOT,
  type MoyenDepot,
  NOM_DEPOT_MAX,
  lireDepot,
  messagesLien,
} from '@compta/engine';
import { useEffect, useState } from 'react';
import { PageMenthe } from '@/components/cadre/page-menthe';
import { BoutonFichiers } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { ErreurApi } from '@/lib/client/api';
import { type AccueilDepot, envoyerDepot, jetonDuLien, ouvrirLien } from '@/lib/client/depot';

const ACCEPTE = 'image/*,application/pdf,.xml,application/xml,text/xml';

const jusquA = (iso: string): string =>
  new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

/** Ce que voit un salarié qui ouvre le lien : un ticket, un montant, qui a payé. */
export function PageDepot() {
  const [jeton, setJeton] = useState('');
  const [accueil, setAccueil] = useState<AccueilDepot | null>(null);
  const [fini, setFini] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const [nom, setNom] = useState('');
  const [ttc, setTtc] = useState('');
  const [motif, setMotif] = useState('');
  const [moyen, setMoyen] = useState<MoyenDepot | ''>('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [recus, setRecus] = useState<string[]>([]);
  const [pret, setPret] = useState(true);

  useEffect(() => {
    const ouvrir = (): void => {
      const j = jetonDuLien();
      setJeton(j);
      setFini('');
      ouvrirLien(j).then(setAccueil, (e: unknown) =>
        setFini(e instanceof ErreurApi ? e.message : messagesLien.fini),
      );
    };
    ouvrir();
    // un autre lien collé dans le même onglet
    window.addEventListener('hashchange', ouvrir);
    return () => window.removeEventListener('hashchange', ouvrir);
  }, []);

  if (fini) {
    return (
      <PageMenthe titre="Lien terminé" large>
        <p className="m-0" role="alert">
          {fini}
        </p>
        <p className="mt-3 mb-0 text-sm text-[#444]">
          Un lien sert pendant {LIEN_HEURES} heures. La personne qui te l’a envoyé peut en refaire
          un.
        </p>
      </PageMenthe>
    );
  }
  if (!accueil) {
    return (
      <PageMenthe titre="Envoyer un justificatif" large>
        <p className="m-0">Ouverture du lien…</p>
      </PageMenthe>
    );
  }

  const envoyer = async (): Promise<void> => {
    const saisie = { nom: accueil.nom || nom, moyen, ttc, motif };
    const lu = lireDepot(saisie);
    if (!fichier || !lu.ok) {
      setErreur(!fichier ? messagesLien.fichier : lu.ok ? '' : lu.message);
      return;
    }
    setErreur('');
    setEnvoi(true);
    try {
      await envoyerDepot(jeton, fichier, saisie);
      setRecus((R) => [...R, [motif.trim() || fichier.name, `${ttc.trim()} €`].join(' · ')]);
      setPret(false);
      setFichier(null);
      setTtc('');
      setMotif('');
    } catch (e) {
      if (e instanceof ErreurApi && e.statut === 410) setFini(e.message);
      else setErreur(e instanceof ErreurApi ? e.message : 'Envoi impossible, réessaie.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <PageMenthe titre={pret ? 'Envoyer un justificatif' : messagesLien.recu} large>
      <p className="-mt-2 mb-4 text-sm text-[#444]">
        {accueil.nom && <>Bonjour {accueil.nom}. </>}
        Pour <b>{accueil.societe}</b>. Ce lien marche jusqu’à {jusquA(accueil.expireLe)}.
      </p>
      {recus.length > 0 && (
        <ul className="mt-0 mb-4 list-none p-0 text-sm" data-testid="recus" aria-live="polite">
          {recus.map((r, i) => (
            <li key={i} className="border-b border-[#ddd] py-1.5">
              ✓ {r}
            </li>
          ))}
        </ul>
      )}
      {!pret ? (
        <Button className="w-full" onClick={() => setPret(true)}>
          Envoyer un autre justificatif
        </Button>
      ) : (
        <form
          noValidate
          onChange={() => setErreur('')}
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer();
          }}
        >
          <div className="mb-4 flex flex-col gap-2">
            <BoutonFichiers
              accept={ACCEPTE}
              choisir={([f]) => {
                if (f) setFichier(f);
              }}
              variante={fichier ? 'outline' : 'default'}
              nom="ticket"
            >
              {fichier ? 'Changer de fichier' : 'Photo ou PDF du ticket'}
            </BoutonFichiers>
            {fichier && <span className="text-sm break-all">{fichier.name}</span>}
          </div>
          <Champ libelle="Montant payé, TTC (€)">
            <Input
              inputMode="decimal"
              placeholder="24,50"
              value={ttc}
              onChange={(e) => setTtc(e.target.value)}
            />
          </Champ>
          <p className="mb-1 text-sm font-medium">Payé avec</p>
          <Segments
            libelle="Payé avec"
            choix={MOYENS_DEPOT}
            valeur={moyen as MoyenDepot}
            choisir={(m) => {
              setMoyen(m);
              setErreur('');
            }}
          />
          {moyen === 'perso' && (
            <p className="-mt-1 mb-3 text-sm text-[#444]">
              La société verra que cette somme est à te rembourser.
            </p>
          )}
          {!accueil.nom && (
            <Champ libelle="Ton prénom et ton nom">
              <Input
                autoComplete="name"
                maxLength={NOM_DEPOT_MAX}
                value={nom}
                onChange={(e) => setNom(e.target.value)}
              />
            </Champ>
          )}
          <Champ libelle="Pour quoi ? (facultatif)">
            <Input
              placeholder="repas avec un client"
              maxLength={MOTIF_DEPOT_MAX}
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
            />
          </Champ>
          {erreur && (
            <p className="mb-3 text-[#c4261d]" role="alert">
              {erreur}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={envoi}>
            {envoi ? 'Envoi…' : 'Envoyer'}
          </Button>
        </form>
      )}
    </PageMenthe>
  );
}
