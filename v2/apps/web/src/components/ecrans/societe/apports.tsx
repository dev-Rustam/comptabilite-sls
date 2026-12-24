'use client';

import {
  type SaisieApports,
  type SaisieAssocie,
  type SaisieBien,
  IMMO_CPT,
  accepterArgent,
  aideApports,
  apportsDe,
  bienEnClair,
  biensRattachables,
  controleAssocie,
  dateApport,
  eur,
  manqueAssocie,
  num,
  pourcentage,
  proposerArgent,
  saisieBien,
} from '@compta/engine';
import { Grille } from '@/components/outils';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Actions, LigneTotal, Table, Td, Th } from '@/components/ui/table';
import { useDossier } from '@/lib/client/dossier';
import { cn } from '@/lib/utils';

/** Un montant, ou un tiret discret quand il n'y a rien. */
const montant = (v: number): string => (v ? eur(v) : '–');

/**
 * Qui a apporté le capital : les parts de chacun, son argent, ses biens, et si
 * le tout arrive bien au capital.
 *
 * @param capital le capital en train d'être tapé
 * @param liasse montre aussi ce qui manque à chacun pour la liasse
 */
export function QuiAApporte({
  capital,
  ouvrir,
  nom,
  liasse = false,
}: {
  capital?: number;
  ouvrir?: (rang: number) => void;
  nom: string;
  liasse?: boolean;
}) {
  const { d, valider } = useDossier();
  const A = apportsDe(d, capital);
  const parts = num(d.fiscal.parts);
  const argent = ouvrir && proposerArgent(d);
  const associes = d.fiscal.associes ?? [];
  const partis = A.biens - A.lignes.reduce((s, l) => s + l.nature - l.stock, 0);
  const vides = (liasse ? 1 : 0) + (ouvrir ? 1 : 0);
  const pour = (n: number): string => n.toLocaleString('fr-FR') + ' %';
  return (
    <div data-testid={nom}>
      <Table empile>
        <thead>
          <tr>
            <Th>Associé</Th>
            <Th droite>Parts ou actions</Th>
            <Th droite>Part du capital</Th>
            <Th droite>Argent apporté</Th>
            <Th droite>Biens apportés</Th>
            {liasse && <Th>Pour la liasse</Th>}
            {ouvrir && <Th />}
          </tr>
        </thead>
        <tbody>
          {A.lignes.map((l) => {
            const a = associes[l.rang] ?? {};
            const p = pourcentage(a, parts);
            const manque = manqueAssocie(a, parts);
            const biens = [
              ...l.biens.map(bienEnClair),
              ...(l.stock ? [`Stock (${eur(l.stock)})`] : []),
            ];
            return (
              <tr key={l.rang}>
                <Td titre="Associé">
                  <b>{l.nom}</b>
                </Td>
                <Td droite titre="Parts ou actions">
                  {l.parts.toLocaleString('fr-FR')}
                </Td>
                <Td droite titre="Part du capital">
                  {p === null ? '' : pour(p)}
                </Td>
                <Td droite titre="Argent apporté">
                  {montant(l.argent)}
                </Td>
                <Td droite titre="Biens apportés">
                  <span>
                    {montant(l.nature)}
                    {biens.length > 0 && (
                      <span className="text-muted-foreground block text-[13px] whitespace-normal">
                        {biens.join(', ')}
                      </span>
                    )}
                  </span>
                </Td>
                {liasse && (
                  <Td titre="Pour la liasse" className={manque.length ? 'text-destructive' : ''}>
                    {manque.length ? 'Il manque : ' + manque.join(', ') : 'Complet'}
                  </Td>
                )}
                {ouvrir && (
                  <Td actions>
                    <Actions>
                      <Button size="sm" variant="outline" onClick={() => ouvrir(l.rang)}>
                        Modifier
                      </Button>
                    </Actions>
                  </Td>
                )}
              </tr>
            );
          })}
          {partis >= 0.01 && (
            <tr>
              <Td titre="Associé">Associés partis</Td>
              <Td className="max-tel:hidden!" colSpan={3} />
              <Td droite titre="Biens apportés">
                {montant(partis)}
              </Td>
              {vides > 0 && <Td className="max-tel:hidden!" colSpan={vides} />}
            </tr>
          )}
          {!A.vide && (
            <LigneTotal>
              <Td titre="En tout">
                <span>
                  {eur(A.total)} <span className="max-tel:hidden">en tout</span>
                </span>
              </Td>
              <Td droite titre="Parts ou actions">
                {A.lignes.reduce((s, l) => s + l.parts, 0).toLocaleString('fr-FR')}
              </Td>
              <Td className="max-tel:hidden!" />
              <Td droite titre="Argent apporté">
                {montant(A.argent)}
              </Td>
              <Td droite titre="Biens apportés">
                {montant(A.nature)}
              </Td>
              {vides > 0 && <Td className="max-tel:hidden!" colSpan={vides} />}
            </LigneTotal>
          )}
        </tbody>
      </Table>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <p
          className={cn('aide m-0', !A.vide && !A.juste && 'alerte')}
          data-testid={nom + '-controle'}
        >
          {A.phrase}
        </p>
        {argent && argent.montant > 0 && (
          <Button size="sm" variant="outline" onClick={() => void valider(accepterArgent(d))}>
            {A.vide
              ? 'Tout a été apporté en argent'
              : `Le reste (${eur(argent.montant)}) en argent`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Ce qu'un associé a apporté : de l'argent, du stock, et des biens un par un. */
export function ChampsApports({
  saisie,
  changer,
  apports,
  changerApports,
}: {
  saisie: SaisieAssocie;
  changer: (x: Partial<SaisieAssocie>) => void;
  apports: SaisieApports;
  changerApports: (a: SaisieApports) => void;
}) {
  const { d } = useDossier();
  const { biens, retires } = apports;
  const C = controleAssocie(d, saisie, biens);
  const pris = new Set(biens.map((b) => b.id));
  const libres = biensRattachables(d).filter((i) => !pris.has(i.id));
  const bien = (i: number, x: Partial<SaisieBien>): void =>
    changerApports({ biens: biens.map((b, k) => (k === i ? { ...b, ...x } : b)), retires });
  const retirer = (i: number): void => {
    const b = biens[i];
    const deja = b?.id && d.immos.some((x) => x.id === b.id && x.apporteur);
    changerApports({
      biens: biens.filter((_, k) => k !== i),
      retires: b?.id && deja ? [...retires, { id: b.id, supprimer: true }] : retires,
    });
  };
  return (
    <fieldset className="border-border mb-4 rounded-lg border p-4" data-testid="apports">
      <legend className="px-1.5 font-semibold">Ce que cet associé a apporté</legend>
      <p className="aide">{aideApports(d)}</p>
      <Grille colonnes={2}>
        <Champ libelle="Argent apporté (€)">
          <Input
            inputMode="decimal"
            placeholder="ex. 5 000"
            value={saisie.apportArgent}
            onChange={(e) => changer({ apportArgent: e.target.value })}
          />
        </Champ>
        <Champ libelle="Stock de marchandises apporté (€)">
          <Input
            inputMode="decimal"
            value={saisie.apportStock}
            onChange={(e) => changer({ apportStock: e.target.value })}
          />
          {num(saisie.apportStock) > 0 && (
            <span className="aide mt-1 block font-normal">
              À mettre aussi dans Stock : quantité et coût de départ de chaque produit.
            </span>
          )}
        </Champ>
      </Grille>
      {biens.map((b, i) => (
        <div
          key={b.id ?? 'n' + i}
          role="group"
          aria-label={`Bien ${i + 1}`}
          className="border-border max-tel:grid-cols-1 mb-3 grid grid-cols-2 gap-x-3.5 border-t pt-3"
        >
          <Champ libelle="Bien apporté">
            <Input
              maxLength={200}
              placeholder="ex. camionnette"
              value={b.libelle}
              onChange={(e) => bien(i, { libelle: e.target.value })}
            />
          </Champ>
          <Champ libelle="Catégorie">
            <Select value={b.compte} onChange={(e) => bien(i, { compte: e.target.value })}>
              {!IMMO_CPT.some(([c]) => c === b.compte) && (
                <option value={b.compte}>{b.compte}</option>
              )}
              {IMMO_CPT.map(([c, libelle]) => (
                <option key={c} value={c}>
                  {libelle}
                </option>
              ))}
            </Select>
          </Champ>
          <Champ libelle="Valeur (€)">
            <Input
              inputMode="decimal"
              placeholder="celle des statuts"
              value={b.valeur}
              onChange={(e) => bien(i, { valeur: e.target.value })}
            />
          </Champ>
          <Champ libelle="Date de l'apport">
            <Input type="date" value={b.date} onChange={(e) => bien(i, { date: e.target.value })} />
          </Champ>
          <Button size="sm" variant="outline" className="w-max" onClick={() => retirer(i)}>
            Retirer ce bien
          </Button>
        </div>
      ))}
      {retires.map((r) => {
        const im = d.immos.find((x) => x.id === r.id);
        return (
          im && (
            <ChampCase key={r.id} className="mb-3">
              <Checkbox
                checked={r.supprimer}
                onChange={(e) =>
                  changerApports({
                    biens,
                    retires: retires.map((x) =>
                      x.id === r.id ? { ...x, supprimer: e.target.checked } : x,
                    ),
                  })
                }
              />
              Supprimer aussi {bienEnClair(im)} des immobilisations
            </ChampCase>
          )
        );
      })}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            changerApports({
              biens: [
                ...biens,
                { id: null, libelle: '', compte: '2182', valeur: '', date: dateApport(d) },
              ],
              retires,
            })
          }
        >
          Ajouter un bien
        </Button>
        {libres.length > 0 && (
          <Select
            aria-label="Prendre un bien déjà dans les immobilisations"
            className="w-auto max-w-full"
            value=""
            onChange={(e) => {
              const im = libres.find((x) => x.id === e.target.value);
              if (im)
                changerApports({
                  biens: [...biens, saisieBien(im)],
                  retires: retires.filter((r) => r.id !== im.id),
                });
            }}
          >
            <option value="">…ou un bien déjà dans tes immobilisations</option>
            {libres.map((im) => (
              <option key={im.id} value={im.id}>
                {bienEnClair(im)}
              </option>
            ))}
          </Select>
        )}
      </div>
      {C.phrase && (
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          <p className="aide m-0" role="status" data-testid="apports-controle">
            {C.phrase}
          </p>
          {C.argent !== null && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => changer({ apportArgent: String(C.argent).replace('.', ',') })}
            >
              Mettre {eur(C.argent)} en argent
            </Button>
          )}
        </div>
      )}
    </fieldset>
  );
}
