'use client';

import {
  type Achat,
  COMPTES_VENTILATION,
  type Personne,
  type Piece,
  ROLES,
  annulerNote,
  clePersonne,
  comptesFrais,
  enregistrerNote,
  eur,
  messagesAchat,
  messagesFrais,
  montantsNote,
  noteDepuis,
  payeParSociete,
  numeroCompte,
  personnesEntreprise,
  texteCompte,
} from '@compta/engine';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { BoutonSupprimer, Etiquette, Grille } from '@/components/outils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BoutonsFenetre, Fenetre } from '@/components/ui/dialog';
import { CHAMP, Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { useMessage } from '@/components/ui/toast';
import { ErreurApi } from '@/lib/client/api';
import { nouvelId } from '@/lib/client/dates';
import { useDossier } from '@/lib/client/dossier';
import { rangerFichier } from '@/lib/client/lecture';
import { useMemoire } from '@/lib/client/memoire';
import { enTexte } from '@/lib/client/saisie';
import { adressePage } from '@/lib/types';

const AUTRE = 'autre';

/**
 * Une note de frais : qui a payé, quoi, combien. Elle part d'une facture reçue
 * sans paiement, d'une note déjà faite, ou de rien.
 */
export function FenetreNoteFrais({
  piece = null,
  achat = null,
  fermer,
}: {
  piece?: Piece | null;
  achat?: Achat | null;
  fermer: () => void;
}) {
  const { societeId, d, aujourdhui, valider } = useDossier();
  const dire = useMessage();
  const source = piece ?? (achat && d.pieces.find((p) => p.achatId === achat.id)) ?? null;
  const [depart] = useState(() => noteDepuis(d, source, aujourdhui, achat));
  const groupes = useMemo(() => {
    // une personne partie de l'entreprise reste choisie sur ses anciennes notes
    const G = personnesEntreprise(d);
    const p = depart.personne;
    const connue = p && G.some((g) => g.personnes.some((x) => clePersonne(x) === clePersonne(p)));
    return p && !connue && p.genre !== AUTRE
      ? [...G, { titre: ROLES[p.genre], personnes: [p] }]
      : G;
  }, [d, depart]);
  const [qui, setQui] = useState(() => {
    const p = depart.personne;
    if (!p) return groupes.length ? '' : AUTRE;
    return p.genre === AUTRE ? AUTRE : clePersonne(p);
  });
  const [autre, setAutre] = useState(depart.personne?.genre === AUTRE ? depart.personne.nom : '');
  const [s, setS] = useState({
    date: depart.date,
    fournisseur: depart.fournisseur,
    libelle: depart.libelle,
    compte: depart.compte ? texteCompte(depart.compte) : '',
    ttc: enTexte(depart.ttc),
    tva: enTexte(depart.tva),
  });
  const [auNom, setAuNom] = useState(depart.auNom);
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const champ = (cle: 'date' | 'fournisseur' | 'libelle' | 'ttc' | 'tva') => ({
    value: s[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setS((x) => ({ ...x, [cle]: e.target.value })),
  });

  const personne: Personne | null =
    qui === AUTRE
      ? { genre: AUTRE, id: '', nom: autre.trim() }
      : (groupes.flatMap((g) => g.personnes).find((p) => clePersonne(p) === qui) ?? null);
  const M = montantsNote({ ttc: s.ttc, tva: s.tva, auNom });
  const hotel = auNom && /h[oô]tel|nuit[ée]e|h[ée]bergement/i.test(`${s.fournisseur} ${s.libelle}`);

  const envoyer = async (): Promise<void> => {
    setEnvoi(true);
    try {
      // la note est vérifiée avant d'envoyer le fichier : un refus ne laisse rien derrière lui
      const saisie = { ...s, personne, auNom, compte: numeroCompte(s.compte) };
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
    <Fenetre
      titre={achat ? 'Modifier la note de frais' : 'Nouvelle note de frais'}
      ouverte
      fermer={fermer}
    >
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
          <Champ libelle="Qui a payé ?">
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
        <p className="aide">{hotel ? messagesFrais.hotel : messagesFrais.sansTva}</p>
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
    </Fenetre>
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
