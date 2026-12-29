'use client';

import { ABSENCE_SUPPORT_MAX, JOURS_SEMAINE, lireHoraires, messageAbsence } from '@compta/engine';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { Checkbox, Input, Textarea } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi, appel } from '@/lib/client/api';
import { useDonnees } from '@/lib/client/donnees';
import { jourFr } from '@/lib/administration';
import type { ReglagesSupport } from '@/lib/support';

const REGLAGES = '/administration/support/reglages';

/** Ce que veut dire chaque variable, avec un exemple. */
const VARIABLES: Readonly<Record<string, string>> = {
  COMPTA_MAIL_SERVEUR:
    'le serveur d’envoi de ta boîte mail : ssl0.ovh.net chez OVH, smtp.gmail.com chez Gmail',
  COMPTA_MAIL_ADRESSE: 'l’adresse qui envoie, en entier',
  COMPTA_MAIL_MOT_DE_PASSE:
    'le mot de passe de cette boîte (chez Gmail, un « mot de passe d’application »)',
};

/** Pourquoi le super administrateur ne serait pas prévenu par mail ; vide : tout va bien. */
function soucis(r: ReglagesSupport): string {
  if (r.manquantes.length) return 'Tu n’es pas encore prévenu par mail quand on t’écrit.';
  if (!r.destinataires.length) return 'Personne n’est prévenu par mail : ajoute ton adresse.';
  if (r.panne) return `Le dernier mail n’est pas parti (${jourFr(r.panne.le)}). ${r.panne.message}`;
  return '';
}

export function AlerteMail({ regler }: { regler: () => void }) {
  const { donnees } = useDonnees<ReglagesSupport>(REGLAGES);
  const texte = donnees && soucis(donnees);
  if (!texte) return null;
  return (
    <p className="mt-0 mb-5 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="alerte-mail">
      <span className="alerte">{texte}</span>
      <Button size="sm" variant="outline" onClick={regler}>
        Régler les mails
      </Button>
    </p>
  );
}

const lireAdresses = (texte: string): string[] => texte.split(/[\s,;]+/).filter(Boolean);

function Formulaire({ r, fermer }: { r: ReglagesSupport; fermer: () => void }) {
  const dire = useMessage();
  const [horaires, setHoraires] = useState(r.horaires);
  const [absent, setAbsent] = useState(r.absent);
  const [message, setMessage] = useState(r.message);
  const [adresses, setAdresses] = useState(r.adresses.join('\n'));
  const [site, setSite] = useState(r.site || window.location.origin);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const valides = lireHoraires(horaires);

  const enregistrer = async (essai: boolean): Promise<void> => {
    setEnvoi(true);
    setErreur('');
    try {
      await appel(REGLAGES, {
        methode: 'PUT',
        corps: { horaires, absent, message, adresses: lireAdresses(adresses), site },
      });
      if (essai) {
        const { adresses: a } = await appel<{ adresses: string[] }>(REGLAGES + '/essai', {
          methode: 'POST',
        });
        dire(`Réglages enregistrés. Mail d’essai envoyé à ${a.join(', ')}.`);
        setEnvoi(false);
      } else {
        dire('Réglages enregistrés');
        fermer();
      }
    } catch (e) {
      setErreur(e instanceof ErreurApi && e.message ? e.message : 'Enregistrement impossible');
      setEnvoi(false);
    }
  };

  return (
    <>
      <h3>Tes horaires de réponse</h3>
      <div role="group" aria-label="Jours de réponse" className="flex flex-wrap gap-x-5">
        {JOURS_SEMAINE.map(([n, nom]) => (
          <ChampCase key={n} className="my-1.5 capitalize">
            <Checkbox
              checked={horaires.jours.includes(n)}
              onChange={(e) =>
                setHoraires((h) => ({
                  ...h,
                  jours: e.target.checked ? [...h.jours, n] : h.jours.filter((j) => j !== n),
                }))
              }
            />
            {nom}
          </ChampCase>
        ))}
      </div>
      <div className="mt-2 flex gap-4">
        <Champ libelle="De" className="w-36">
          <Input
            type="time"
            value={horaires.de}
            onChange={(e) => setHoraires((h) => ({ ...h, de: e.target.value }))}
          />
        </Champ>
        <Champ libelle="À" className="w-36">
          <Input
            type="time"
            value={horaires.a}
            onChange={(e) => setHoraires((h) => ({ ...h, a: e.target.value }))}
          />
        </Champ>
      </div>
      <ChampCase className="items-start gap-2.5">
        <Checkbox
          className="mt-0.5"
          checked={absent}
          onChange={(e) => setAbsent(e.target.checked)}
        />
        <span>
          <b className="block">Je suis absent en ce moment</b>
          <span className="text-muted-foreground text-[13px]">
            La réponse automatique part à toute heure, jusqu’à ce que tu décoches.
          </span>
        </span>
      </ChampCase>
      <Champ libelle="Réponse automatique quand personne n’est là">
        <Textarea
          rows={3}
          maxLength={ABSENCE_SUPPORT_MAX}
          value={message}
          placeholder={valides ? messageAbsence(valides) : undefined}
          onChange={(e) => setMessage(e.target.value)}
        />
      </Champ>

      <h3 className="mt-6">Être prévenu par mail</h3>
      <p className="aide mt-0">
        Un mail part quand une question n’a pas été lue au bout de deux minutes. Il dit qui a écrit,
        jamais ce qui est écrit.
      </p>
      {r.manquantes.length ? (
        <div
          className="border-border mb-4 border px-4 py-3 text-[15px]"
          data-testid="mail-a-regler"
        >
          <p className="m-0">
            Il reste à dire au serveur quelle boîte mail envoie les messages. Dans Coolify, ajoute
            dans les variables d’environnement, puis redéploie :
          </p>
          <ul className="my-2 list-disc pl-5">
            {r.manquantes.map((v) => (
              <li key={v}>
                <code className="break-all">{v}</code> : {VARIABLES[v]}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground m-0 text-sm">
            En attendant, le chat marche, sans mail.
          </p>
        </div>
      ) : (
        <p className="mt-0 mb-4 text-[15px]">
          Les mails partent de <b className="break-all">{r.expediteur}</b>.
        </p>
      )}
      <Champ libelle="Adresses à prévenir, une par ligne">
        <Textarea rows={2} value={adresses} onChange={(e) => setAdresses(e.target.value)} />
      </Champ>
      <p className="aide">
        Dès que quelqu’un s’occupe d’une question, il est le seul prévenu de la suite, si son
        identifiant est une adresse mail.
        {!r.adresses.length &&
          r.destinataires.length > 0 &&
          ` Sans adresse ici, le mail va à ${r.destinataires.join(', ')}.`}
      </p>
      <Champ libelle="Adresse du site, pour les liens des mails">
        <Input type="url" value={site} onChange={(e) => setSite(e.target.value)} />
      </Champ>
      {erreur && (
        <p className="alerte" role="alert">
          {erreur}
        </p>
      )}
      <BoutonsFenetre
        droite={
          !r.manquantes.length && (
            <Button variant="outline" disabled={envoi} onClick={() => void enregistrer(true)}>
              Enregistrer et envoyer un mail d’essai
            </Button>
          )
        }
      >
        <Button disabled={envoi} onClick={() => void enregistrer(false)}>
          Enregistrer
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </>
  );
}

/** Les réglages du support : horaires, absence, et qui est prévenu par mail. */
export function ReglagesDuSupport({ fermer }: { fermer: () => void }) {
  const { donnees, erreur } = useDonnees<ReglagesSupport>(REGLAGES);
  return (
    <Fenetre titre="Réglages du support" ouverte fermer={fermer}>
      {donnees ? (
        <Formulaire r={donnees} fermer={fermer} />
      ) : (
        <p className={erreur ? 'alerte' : 'text-muted-foreground text-sm'}>
          {erreur || 'Chargement…'}
        </p>
      )}
    </Fenetre>
  );
}
