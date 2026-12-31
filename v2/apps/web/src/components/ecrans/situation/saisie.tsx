'use client';

import {
  JOURNAUX_BIS,
  type JournalBis,
  type Modification,
  type PartSaisie,
  ajouter,
  enregistrerBis,
  estDate,
  eur,
  frDate,
  memoireBis,
  messagesBis,
  num,
  numeroCompte,
  numeroPris,
  pad,
  proposerBis,
  r2,
  refusLigneBis,
  tvaDe,
} from '@compta/engine';
import { useMemo, useRef, useState } from 'react';
import { ChoixCompte } from '@/components/choix-compte';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Champ } from '@/components/ui/label';
import { Segments } from '@/components/ui/segments';
import { useDossier } from '@/lib/client/dossier';
import {
  type PartTapee,
  changerPart,
  enPart,
  enTexte,
  lireDateTapee,
  lireMontantTape,
} from '@/lib/saisie-bis';
import { ChoixRecup, ChoixTaux } from './champs';
import { FenetreLigne } from './fenetre-ligne';

const VIDE: PartTapee = { compte: '', libelle: '', ttc: '', taux: 0, tva: '', recup: 'oui' };
/** Ce qui est tapé, prêt à partir. */
interface Tapee {
  date: string;
  libelle: string;
  montant: number;
  journal: JournalBis;
  numero: string;
  parts: PartSaisie[];
}

/**
 * La saisie au clavier : une ligne, Entrée, la suivante. Le nom suffit pour que le compte et la TVA
 * soient proposés ; le comptable garde ou change. Une ligne sans compte est gardée, à voir plus tard.
 */
export function SaisieRapide() {
  const { d, y, q, enregistrer } = useDossier();
  const M = useMemo(() => memoireBis(d), [d]);
  const [journal, setJournal] = useState<JournalBis>('banque');
  const [depense, setDepense] = useState(true);
  /** La date de la ligne d'avant : elle complète ce qui n'est pas tapé. */
  const [avant, setAvant] = useState('');
  const debut = `${y}-${pad(q ? q * 3 - 2 : 1)}-01`;
  const reference = estDate(avant) && avant.startsWith(String(y)) ? avant : debut;
  const [date, setDate] = useState('');
  const [nom, setNom] = useState('');
  const [montant, setMontant] = useState('');
  const [numero, setNumero] = useState('');
  /** Le compte et la TVA choisis à la main ; `null` : ceux qui sont proposés. */
  const [main, setMain] = useState<PartTapee | null>(null);
  const [tva, setTva] = useState<string | null>(null);
  const [erreur, setErreur] = useState('');
  const [garde, setGarde] = useState('');
  const [derniere, setDerniere] = useState('');
  const [detail, setDetail] = useState(false);
  const champDate = useRef<HTMLInputElement>(null);
  /** Les lignes partent l'une après l'autre : leurs numéros se suivent comme elles sont tapées. */
  const file = useRef<Promise<void>>(Promise.resolve());

  const jour = lireDateTapee(date, reference);
  const m = lireMontantTape(montant, depense);
  const total = Math.abs(m);
  const P =
    nom.trim().length > 1
      ? proposerBis(
          { id: '', date: jour || reference, libelle: nom, montant: m || (depense ? -1 : 1) },
          M,
        )
      : null;
  const proposee = !main && P && P.etat !== 'inconnu' ? P : null;
  const reparties = proposee && proposee.parts.length > 1 ? proposee.parts : null;
  const part = main ?? (proposee?.parts[0] ? enPart(proposee.parts[0]) : VIDE);
  const calculee = !total
    ? ''
    : enTexte(
        main ? tvaDe(total, part.taux, part.recup) : proposee ? (proposee.parts[0]?.tva ?? 0) : 0,
      );
  const changer = (suite: Partial<PartTapee>): void => {
    setMain(changerPart({ ...part, ttc: enTexte(total) }, suite, nom));
    setTva(null);
  };
  const parts = (): PartSaisie[] => {
    if (reparties && total) return reparties;
    const compte = numeroCompte(part.compte);
    return compte
      ? [
          {
            compte,
            libelle: '',
            ttc: total,
            taux: part.taux,
            tva: r2(num(tva ?? calculee)),
            recup: part.recup,
          },
        ]
      : [];
  };

  const envoyer = async (t: Tapee, M: Modification[]): Promise<void> => {
    const ids = await enregistrer(M);
    if (ids?.[0]) setDerniere(ids[0]);
    else if (!ids)
      setErreur(
        `« ${t.libelle} » du ${frDate(t.date)} (${eur(t.montant)}) n’est pas enregistrée : retape-la.`,
      );
  };

  const vider = (jourTape: string): void => {
    setAvant(jourTape);
    setDate(frDate(jourTape));
    setNom('');
    setMontant('');
    setNumero('');
    setMain(null);
    setTva(null);
    setGarde('');
    setErreur('');
    champDate.current?.focus();
    champDate.current?.select();
  };

  const valider = (): void => {
    if (!jour) {
      setErreur(messagesBis.date);
      champDate.current?.focus();
      return;
    }
    const t: Tapee = {
      date: jour,
      libelle: nom.trim(),
      montant: m || 0,
      journal,
      numero: numero.trim(),
      parts: parts(),
    };
    if (part.compte && !t.parts.length) {
      setErreur(messagesBis.compte);
      return;
    }
    const pris = t.numero ? numeroPris(d, t.numero) : undefined;
    if (pris && garde !== t.numero) {
      setErreur(
        messagesBis.numeroPris(t.numero, pris) + ' Appuie encore sur Entrée pour le garder.',
      );
      setGarde(t.numero);
      return;
    }
    let modifications: Modification[];
    if (t.parts.length) {
      const r = enregistrerBis(null, t);
      if (!r.ok) {
        setErreur(r.message);
        return;
      }
      modifications = r.modifications;
    } else {
      const donnees = {
        date: t.date,
        libelle: t.libelle,
        montant: t.montant,
        journal,
        ...(t.numero ? { numero: t.numero } : {}),
      };
      const refus = refusLigneBis(donnees);
      if (refus) {
        setErreur(refus);
        return;
      }
      modifications = [ajouter('banqueBis', donnees)];
    }
    vider(jour);
    file.current = file.current.then(() => envoyer(t, modifications));
  };

  const vue = d.banqueBis.find((l) => l.id === derniere);
  return (
    <section
      aria-label="Saisie rapide"
      className="border-border mb-5 border p-4"
      data-testid="saisie"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0">Ajouter une ligne</h3>
        <Segments
          libelle="Où"
          className="mb-0"
          choix={JOURNAUX_BIS}
          valeur={journal}
          choisir={setJournal}
        />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          valider();
        }}
        onKeyDown={(e) => {
          // un navigateur n'envoie pas le formulaire quand le curseur est sur une liste (sens, taux)
          if (e.key !== 'Enter' || !(e.target instanceof HTMLSelectElement)) return;
          e.preventDefault();
          valider();
        }}
      >
        <div className="max-tel:grid-cols-2 grid grid-cols-[120px_minmax(0,1fr)_130px_150px] gap-x-2.5">
          <Champ libelle="Date">
            <Input
              ref={champDate}
              inputMode="numeric"
              autoComplete="off"
              placeholder={frDate(reference)}
              value={date}
              onFocus={(e) => e.target.select()}
              onBlur={() => jour && setDate(frDate(jour))}
              onChange={(e) => setDate(e.target.value)}
            />
          </Champ>
          <Champ libelle="Nom" className="max-tel:col-span-2 max-tel:order-first">
            <Input
              autoComplete="off"
              maxLength={300}
              placeholder="À qui, ou de qui"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
            />
          </Champ>
          <Champ libelle="Montant payé">
            <Input
              inputMode="decimal"
              autoComplete="off"
              className="text-right"
              value={montant}
              onChange={(e) => {
                setMontant(e.target.value);
                setTva(null);
              }}
            />
          </Champ>
          <Champ libelle="Sens">
            <Select
              value={depense ? 'D' : 'C'}
              onChange={(e) => {
                setDepense(e.target.value === 'D');
                setTva(null);
              }}
            >
              <option value="D">Dépense</option>
              <option value="C">Encaissement</option>
            </Select>
          </Champ>
        </div>
        <div className="max-tel:grid-cols-2 grid grid-cols-[minmax(0,1fr)_90px_100px_170px_150px] gap-x-2.5">
          <Champ libelle="Compte" className="max-tel:col-span-2">
            <ChoixCompte
              libelle="Compte"
              className="w-full min-w-0"
              entreeEnvoie
              propose={!!proposee}
              valeur={reparties ? `Réparti sur ${reparties.length} comptes` : part.compte}
              changer={(v) => changer({ compte: v })}
            />
          </Champ>
          <Champ libelle="Taux">
            <ChoixTaux
              libelle="Taux de TVA"
              valeur={reparties ? 0 : part.taux}
              changer={(taux) => changer({ taux })}
            />
          </Champ>
          <Champ libelle="TVA">
            <Input
              inputMode="decimal"
              autoComplete="off"
              className="text-right"
              value={
                tva ??
                (reparties
                  ? total
                    ? enTexte(r2(reparties.reduce((s, p) => s + p.tva, 0)))
                    : ''
                  : calculee)
              }
              readOnly={!!reparties}
              onChange={(e) => {
                if (!main) setMain(part);
                setTva(e.target.value);
              }}
            />
          </Champ>
          <Champ libelle="Récupération">
            <ChoixRecup
              libelle="TVA récupérée ou non"
              part={part}
              changer={(recup) => changer({ recup })}
            />
          </Champ>
          <Champ libelle="N° de pièce">
            <Input
              autoComplete="off"
              maxLength={40}
              placeholder="donné tout seul"
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
            />
          </Champ>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit">Ajouter</Button>
          <Button type="button" variant="outline" onClick={() => setDetail(true)}>
            Répartir sur plusieurs comptes
          </Button>
          <span className="aide m-0" data-testid="proposition">
            {proposee
              ? `Proposé : ${proposee.raison}`
              : nom.trim().length > 1 && !main && P
                ? 'Je ne reconnais pas ce nom. Choisis un compte, ou laisse vide pour le voir plus tard.'
                : 'Entrée ajoute la ligne et passe à la suivante.'}
          </span>
        </div>
      </form>
      {erreur && (
        <p className="aide alerte mt-3 mb-0" role="alert">
          {erreur}
        </p>
      )}
      {vue?.numero && (
        <p className="mt-3 mb-0 text-sm" role="status" data-testid="derniere-ligne">
          À recopier sur le papier : <b className="text-base">{vue.numero}</b>
          <span className="text-muted-foreground">
            {' '}
            · {vue.libelle} · {eur(num(vue.montant))}
          </span>
        </p>
      )}
      {detail && (
        <FenetreLigne
          ligne={null}
          depart={{
            date: jour || reference,
            libelle: nom.trim(),
            montant: m || 0,
            journal,
            numero: numero.trim(),
            parts: parts(),
          }}
          fermer={() => setDetail(false)}
          fait={(id) => {
            setDetail(false);
            vider(jour || reference);
            if (id) setDerniere(id);
          }}
        />
      )}
    </section>
  );
}
