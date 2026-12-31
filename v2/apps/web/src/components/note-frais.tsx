'use client';

import {
  type Achat,
  BAREME_KM,
  COMPTES_VENTILATION,
  type Personne,
  type Piece,
  ROLES,
  annulerNote,
  categorieDuCompte,
  clePersonne,
  comptesFrais,
  dernierTrajet,
  enregistrerNote,
  enregistrerTrajet,
  estTrajet,
  eur,
  messagesAchat,
  messagesFrais,
  montantTrajet,
  montantsNote,
  noteDepuis,
  payeParSociete,
  numeroCompte,
  personnesEntreprise,
  raccourciChoisi,
  texteCompte,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { BoutonSupprimer, Etiquette, Grille } from '@/components/outils';
import { ChampTvaDeduite } from '@/components/tva-recuperee';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { CHAMP, Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi } from '@/lib/client/api';
import { nouvelId } from '@/lib/client/dates';
import { useDossier } from '@/lib/client/dossier';
import { rangerFichier } from '@/lib/client/lecture';
import { useMemoire } from '@/lib/client/memoire';
import { enTexte } from '@/lib/client/saisie';
import { adressePage } from '@/lib/types';

const AUTRE = 'autre';

/** « Qui a payé ? » : les personnes de l'entreprise, ou un nom à taper. */
function usePersonne(depart: Personne | null, libelle: string) {
  const { d } = useDossier();
  const groupes = useMemo(() => {
    // une personne partie de l'entreprise reste choisie sur ses anciennes notes
    const G = personnesEntreprise(d);
    const connue =
      depart && G.some((g) => g.personnes.some((x) => clePersonne(x) === clePersonne(depart)));
    return depart && !connue && depart.genre !== AUTRE
      ? [...G, { titre: ROLES[depart.genre], personnes: [depart] }]
      : G;
  }, [d, depart]);
  const [qui, setQui] = useState(() => {
    if (!depart) return groupes.length ? '' : AUTRE;
    return depart.genre === AUTRE ? AUTRE : clePersonne(depart);
  });
  const [autre, setAutre] = useState(depart?.genre === AUTRE ? depart.nom : '');
  const personne: Personne | null =
    qui === AUTRE
      ? { genre: AUTRE, id: '', nom: autre.trim() }
      : (groupes.flatMap((g) => g.personnes).find((p) => clePersonne(p) === qui) ?? null);
  const champs = (
    <>
      <Champ libelle={libelle}>
        <Select required value={qui} onChange={(e) => setQui(e.target.value)}>
          <option value="">Choisir…</option>
          {groupes.map((g) => (
            <optgroup key={g.titre} label={g.titre}>
              {g.personnes.map((p) => (
                <option key={clePersonne(p)} value={clePersonne(p)}>
                  {p.nom}
                </option>
              ))}
            </optgroup>
          ))}
          <option value={AUTRE}>Autre personne…</option>
        </Select>
      </Champ>
      {qui === AUTRE && (
        <Champ libelle="Nom de la personne">
          <Input required value={autre} onChange={(e) => setAutre(e.target.value)} />
        </Champ>
      )}
    </>
  );
  return { personne, champs };
}

type GenreNote = 'facture' | 'trajet';
const GENRES_NOTE: readonly (readonly [GenreNote, string])[] = [
  ['facture', 'Facture ou ticket'],
  ['trajet', 'Trajet en voiture'],
];

/** La fenêtre d'une note de frais : une facture payée, ou un trajet avec sa propre voiture. */
export function FenetreNoteFrais({
  piece = null,
  achat = null,
  fermer,
}: {
  piece?: Piece | null;
  achat?: Achat | null;
  fermer: () => void;
}) {
  const [genre, setGenre] = useState<GenreNote>(achat && estTrajet(achat) ? 'trajet' : 'facture');
  return (
    <Fenetre
      titre={achat ? 'Modifier la note de frais' : 'Nouvelle note de frais'}
      ouverte
      fermer={fermer}
    >
      {!piece && !achat && (
        <Segments
          libelle="Genre de dépense"
          choix={GENRES_NOTE}
          valeur={genre}
          choisir={setGenre}
        />
      )}
      {genre === 'trajet' ? (
        <FormulaireTrajet achat={achat} fermer={fermer} />
      ) : (
        <FormulaireNote piece={piece} achat={achat} fermer={fermer} />
      )}
    </Fenetre>
  );
}

/** Un trajet : la distance × l'indemnité par kilomètre, tapée à la main. */
function FormulaireTrajet({ achat, fermer }: { achat: Achat | null; fermer: () => void }) {
  const { d, aujourdhui, valider } = useDossier();
  const { personne, champs } = usePersonne(achat?.avance ?? null, 'Qui a fait le trajet ?');
  const [s, setS] = useState({
    date: achat?.date || aujourdhui,
    trajet: achat?.libelle ?? '',
    km: enTexte(achat?.detailFrais?.km),
  });
  // l'indemnité et la voiture de son dernier trajet, tant qu'on n'a rien tapé
  const dernier = useMemo(() => {
    if (achat) return achat.detailFrais;
    if (!personne?.nom) return undefined;
    const c = comptesFrais(d).find((x) => x.cle === clePersonne(personne));
    return dernierTrajet(c?.notes.map((n) => n.a) ?? [])?.detailFrais;
  }, [achat, d, personne]);
  const [tape, setTape] = useState<{ taux?: string; vehicule?: string }>({});
  const taux = tape.taux ?? enTexte(dernier?.taux);
  const vehicule = tape.vehicule ?? dernier?.vehicule ?? '';
  const [envoi, setEnvoi] = useState(false);
  const du = montantTrajet({ km: s.km, taux });
  const champ = (cle: 'date' | 'trajet' | 'km') => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });
  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    if (await valider(enregistrerTrajet(achat, { ...s, personne, taux, vehicule }, nouvelId)))
      fermer();
    else setEnvoi(false);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void envoyer();
      }}
    >
      <p className="aide mt-0">
        Un trajet pour la société avec sa propre voiture. L’indemnité par kilomètre est celle que tu
        choisis : le{' '}
        <a href={BAREME_KM} target="_blank" rel="noopener noreferrer">
          barème officiel
        </a>{' '}
        dépend de la puissance de la voiture et des kilomètres de l’année.
      </p>
      <Grille colonnes={2}>
        {champs}
        <Champ libelle="Date du trajet">
          <Input type="date" required {...champ('date')} />
        </Champ>
        <Champ libelle="Trajet">
          <Input required placeholder="ex. Reims – Paris" {...champ('trajet')} />
        </Champ>
        <Champ libelle="Véhicule">
          <Input
            placeholder="ex. Citadine 5 CV"
            value={vehicule}
            onChange={(e) => setTape((t) => ({ ...t, vehicule: e.target.value }))}
          />
        </Champ>
        <Champ libelle="Distance (km)">
          <Input required inputMode="decimal" {...champ('km')} />
        </Champ>
        <Champ libelle="Indemnité par km (€)">
          <Input
            required
            inputMode="decimal"
            value={taux}
            onChange={(e) => setTape((t) => ({ ...t, taux: e.target.value }))}
          />
        </Champ>
      </Grille>
      {du > 0 && (
        <p
          className="bg-muted mt-0 mb-4 rounded-md px-3.5 py-2.5 text-sm"
          data-testid="resume-trajet"
        >
          À rembourser à {personne?.nom || '…'} : <b className="num">{eur(du)}</b>.
        </p>
      )}
      <BoutonsFenetre>
        <Button type="submit" disabled={envoi}>
          {envoi ? 'Enregistrement…' : achat ? 'Enregistrer' : 'Créer la note de frais'}
        </Button>
        <Button variant="outline" onClick={fermer}>
          Annuler
        </Button>
      </BoutonsFenetre>
    </form>
  );
}

/**
 * Une note de frais : qui a payé, quoi, combien. Elle part d'une facture reçue
 * sans paiement, d'une note déjà faite, ou de rien.
 */
function FormulaireNote({
  piece,
  achat,
  fermer,
}: {
  piece: Piece | null;
  achat: Achat | null;
  fermer: () => void;
}) {
  const { societeId, d, aujourdhui, valider } = useDossier();
  const dire = useMessage();
  const source = piece ?? (achat && d.pieces.find((p) => p.achatId === achat.id)) ?? null;
  const [depart] = useState(() => noteDepuis(d, source, aujourdhui, achat));
  const { personne, champs } = usePersonne(depart.personne, 'Qui a payé ?');
  const [s, setS] = useState({
    date: depart.date,
    fournisseur: depart.fournisseur,
    libelle: depart.libelle,
    compte: depart.compte ? texteCompte(depart.compte) : '',
    ttc: enTexte(depart.ttc),
    tva: enTexte(depart.tva),
  });
  const [auNom, setAuNom] = useState(depart.auNom);
  const [deduite, setDeduite] = useState(() =>
    depart.deduite == null ? null : enTexte(depart.deduite),
  );
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const champ = (cle: 'date' | 'fournisseur' | 'libelle' | 'ttc' | 'tva') => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });

  const compte = numeroCompte(s.compte);
  const cat = categorieDuCompte(raccourciChoisi(s.compte), compte, depart.cat);
  const saisie = { ...s, personne, auNom, compte, cat, deduite };
  const M = montantsNote(d, saisie);

  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      // la note est vérifiée avant d'envoyer le fichier : un refus ne laisse rien derrière lui
      const enregistrer = (justif?: Achat['justif']) =>
        enregistrerNote(
          d,
          { p: source, a: achat },
          { ...saisie, ...(justif ? { justif } : {}) },
          nouvelId,
        );
      const essai = enregistrer();
      if (!essai.ok || !fichier) {
        if (await valider(essai)) fermer();
        return;
      }
      const justif = await rangerFichier(societeId, fichier);
      if (await valider(enregistrer(justif))) fermer();
    } catch (e) {
      dire(e instanceof ErreurApi && e.message ? e.message : messagesAchat.envoiImpossible);
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <>
      <p className="aide mt-0">
        Une dépense de la société payée par quelqu&apos;un d&apos;autre : la société lui doit cette
        somme.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}
      >
        <Grille colonnes={2}>
          {champs}
          <Champ libelle="Date de la dépense">
            <Input type="date" required {...champ('date')} />
          </Champ>
          <Champ libelle="Payé chez">
            <Input required placeholder="ex. Brasserie du Port" {...champ('fournisseur')} />
          </Champ>
          <Champ libelle="Pour quoi ?">
            <Input placeholder="ex. repas avec un client" {...champ('libelle')} />
          </Champ>
          <Champ libelle="Compte de charge">
            <ChoixCompte
              libelle="Compte de charge"
              valeur={s.compte}
              filtre={COMPTES_VENTILATION.achat}
              changer={(compte) => setS((x) => ({ ...x, compte }))}
            />
          </Champ>
          <Champ libelle="Montant payé, TTC (€)">
            <Input required inputMode="decimal" {...champ('ttc')} />
          </Champ>
          {auNom && (
            <Champ libelle="Dont TVA (€)">
              <Input inputMode="decimal" {...champ('tva')} />
            </Champ>
          )}
        </Grille>
        <ChampCase>
          <Checkbox checked={auNom} onChange={(e) => setAuNom(e.target.checked)} />
          La facture est au nom de la société
        </ChampCase>
        <p className="aide">{messagesFrais.sansTva}</p>
        {auNom && <ChampTvaDeduite {...M} tapee={deduite} changer={setDeduite} />}
        {!source && (
          <Champ libelle="Facture ou ticket (PDF ou photo)">
            <input
              type="file"
              className={CHAMP}
              accept=".pdf,image/*"
              data-testid="fichier-note"
              onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
            />
          </Champ>
        )}
        {M.ttc > 0 && (
          <p
            className="bg-muted mt-0 mb-4 rounded-md px-3.5 py-2.5 text-sm"
            data-testid="resume-note"
          >
            Dépense de la société : <b className="num">{eur(M.ht)}</b>
            {M.tva > 0 && (
              <>
                {' '}
                + TVA récupérée : <b className="num">{eur(M.tva)}</b>
              </>
            )}
            . À rembourser à {personne?.nom || '…'} : <b className="num">{eur(M.ttc)}</b>.
          </p>
        )}
        <BoutonsFenetre>
          <Button type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : achat ? 'Enregistrer' : 'Créer la note de frais'}
          </Button>
          <Button variant="outline" onClick={fermer}>
            Annuler
          </Button>
        </BoutonsFenetre>
      </form>
    </>
  );
}

/** Vers Social › Notes de frais (le sous-onglet ouvert est gardé par le navigateur). */
export function LienNotesFrais() {
  const { societeId } = useDossier();
  const [, choisir] = useMemoire('sub', ['frais'], 'frais');
  return (
    <Link href={adressePage(societeId, 'social')} onClick={() => choisir('frais')}>
      Voir les notes de frais
    </Link>
  );
}

/** Un justificatif envoyé par un lien et payé par la personne : la note est à valider. */
export function BlocFraisAValider({ piece: p }: { piece: Piece }) {
  const { moi, valider } = useDossier();
  const [ouverte, setOuverte] = useState(false);
  return (
    <div className="mt-3 mb-4 text-sm" data-testid="frais-a-valider">
      <p className="mt-0 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span>
          <b>{p.depot?.qui.nom}</b> dit avoir payé avec son argent.
        </span>
        <Badge variant="no">Note de frais à valider</Badge>
      </p>
      {!moi.lecture && (
        <span className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setOuverte(true)}>
            Valider la note
          </Button>
          <Button size="sm" variant="outline" onClick={() => void valider(payeParSociete(p))}>
            Payé par la société
          </Button>
        </span>
      )}
      {ouverte && <FenetreNoteFrais piece={p} fermer={() => setOuverte(false)} />}
    </div>
  );
}

/** Une note de frais sur la page de son achat ou de son justificatif. */
export function BlocNoteFrais({ achat, apres }: { achat: Achat; apres?: () => void }) {
  const { d, moi, valider } = useDossier();
  const [ouverte, setOuverte] = useState(false);
  const note = useMemo(
    () => comptesFrais(d).flatMap((c) => c.notes.filter((n) => n.a.id === achat.id))[0],
    [d, achat],
  );
  if (!achat.avance) return null;
  return (
    <div className="mt-3 mb-4 text-sm" data-testid="bloc-note">
      <p className="mt-0 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span>
          Note de frais · payée par <b>{achat.avance.nom}</b>
        </span>
        {note && <Etiquette e={note.etat} />}
        <LienNotesFrais />
      </p>
      {!moi.lecture && (
        <span className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setOuverte(true)}>
            Modifier la note
          </Button>
          <BoutonSupprimer
            petit
            texte="Annuler la note"
            confirmer="Confirmer"
            supprimer={async () => {
              if (await valider(annulerNote(d, achat))) apres?.();
            }}
          />
        </span>
      )}
      {ouverte && <FenetreNoteFrais achat={achat} fermer={() => setOuverte(false)} />}
    </div>
  );
}
