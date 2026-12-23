// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Liste, type LigneAffichee } from '@/components/liste';
import { LigneTotal, Td } from '@/components/ui/table';

const COLONNES = [
  { titre: 'Client' },
  { titre: 'Date' },
  { titre: 'HT', droite: true },
  { titre: 'TTC', droite: true },
  { titre: '' },
] as const;

const LIGNES: LigneAffichee[] = [
  { cle: 'a', cases: ['Électricité Bernard', '15/03/2026', '1 200,00 €', '1 440,00 €', ''] },
  { cle: 'b', cases: ['Menuiserie Exemple', '02/01/2026', '301,00 €', '361,20 €', ''] },
  { cle: 'c', cases: ['boulangerie du Château', '28/02/2026', '80,00 €', '84,40 €', ''] },
].map((l, i) => ({ ...l, tri: [undefined, ['2026-03-15', '2026-01-02', '2026-02-28'][i]] }));

/** Le texte de la première case de chaque ligne visible, dans l'ordre affiché. */
const clients = (): string[] =>
  screen
    .getAllByRole('row')
    .filter((r) => !r.hidden && within(r).queryAllByRole('cell').length > 0)
    .map((r) => within(r).getAllByRole('cell')[0]?.textContent ?? '');

describe('Liste', () => {
  it('affiche les lignes telles quelles, avec les outils dès deux lignes', () => {
    render(<Liste nom="essai-1" colonnes={COLONNES} lignes={LIGNES} />);
    expect(clients()).toEqual([
      'Électricité Bernard',
      'Menuiserie Exemple',
      'boulangerie du Château',
    ]);
    expect(screen.getByTestId('outils-essai-1')).toBeTruthy();
    expect(screen.getByTestId('compteur-essai-1').textContent).toBe('3 lignes');
  });

  it('n’affiche aucun outil pour une seule ligne', () => {
    render(<Liste nom="essai-2" colonnes={COLONNES} lignes={LIGNES.slice(0, 1)} />);
    expect(screen.queryByTestId('outils-essai-2')).toBeNull();
    expect(
      screen.getByRole('columnheader', { name: 'Client' }).getAttribute('aria-sort'),
    ).toBeNull();
  });

  it('trie en cliquant sur un titre, puis inverse au second clic', async () => {
    const u = userEvent.setup();
    render(<Liste nom="essai-3" colonnes={COLONNES} lignes={LIGNES} />);
    await u.click(screen.getByRole('columnheader', { name: 'Client' }));
    // sans tenir compte des accents ni des majuscules
    expect(clients()).toEqual([
      'boulangerie du Château',
      'Électricité Bernard',
      'Menuiserie Exemple',
    ]);
    expect(screen.getByRole('columnheader', { name: /Client/ }).getAttribute('aria-sort')).toBe(
      'ascending',
    );
    await u.click(screen.getByRole('columnheader', { name: /Client/ }));
    expect(clients()).toEqual([
      'Menuiserie Exemple',
      'Électricité Bernard',
      'boulangerie du Château',
    ]);
    expect(screen.getByRole('columnheader', { name: /Client/ }).getAttribute('aria-sort')).toBe(
      'descending',
    );
  });

  it('trie les montants comme des nombres et les dates dans l’ordre du calendrier', async () => {
    const u = userEvent.setup();
    render(<Liste nom="essai-4" colonnes={COLONNES} lignes={LIGNES} />);
    await u.click(screen.getByRole('columnheader', { name: 'TTC' }));
    const croissant = clients();
    await u.click(screen.getByRole('columnheader', { name: /TTC/ }));
    expect(clients()).toEqual([...croissant].reverse());
    expect(new Set(croissant)).toEqual(
      new Set(['boulangerie du Château', 'Menuiserie Exemple', 'Électricité Bernard']),
    );
    expect([croissant[0], croissant[2]].sort()).toEqual([
      'boulangerie du Château',
      'Électricité Bernard',
    ]);
    await u.click(screen.getByRole('columnheader', { name: 'Date' }));
    const parDate = clients();
    expect([parDate[0], parDate[2]].sort()).toEqual(['Menuiserie Exemple', 'Électricité Bernard']);
    expect(parDate[1]).toBe('boulangerie du Château');
  });

  it('se trie aussi au clavier', async () => {
    const u = userEvent.setup();
    render(<Liste nom="essai-5" colonnes={COLONNES} lignes={LIGNES} />);
    screen.getByRole('columnheader', { name: 'Client' }).focus();
    await u.keyboard('{Enter}');
    expect(clients()[0]).toBe('boulangerie du Château');
  });

  it('cherche sans accents ni majuscules', async () => {
    const u = userEvent.setup();
    render(<Liste nom="essai-6" colonnes={COLONNES} lignes={LIGNES} />);
    await u.type(screen.getByRole('searchbox', { name: 'Rechercher dans la liste' }), 'CHATEAU');
    expect(clients()).toEqual(['boulangerie du Château']);
    expect(screen.getByTestId('compteur-essai-6').textContent).toBe('1 sur 3 lignes');
    await u.clear(screen.getByRole('searchbox', { name: 'Rechercher dans la liste' }));
    await u.type(
      screen.getByRole('searchbox', { name: 'Rechercher dans la liste' }),
      'electricite',
    );
    expect(clients()).toEqual(['Électricité Bernard']);
  });

  it('filtre entre un minimum et un maximum, sur la colonne de montant choisie', async () => {
    const u = userEvent.setup();
    render(<Liste nom="essai-7" colonnes={COLONNES} lignes={LIGNES} />);
    const colonne = screen.getByRole('combobox', { name: 'Colonne du montant' });
    expect(
      within(colonne)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['HT', 'TTC']);
    await u.selectOptions(colonne, 'TTC');
    await u.type(screen.getByRole('textbox', { name: 'Montant minimum' }), '100');
    expect(clients()).toEqual(['Électricité Bernard', 'Menuiserie Exemple']);
    await u.type(screen.getByRole('textbox', { name: 'Montant maximum' }), '400');
    expect(clients()).toEqual(['Menuiserie Exemple']);
    // sur la colonne HT, 301 € passe encore, 80 € non
    await u.selectOptions(colonne, 'HT');
    expect(clients()).toEqual(['Menuiserie Exemple']);
    await u.click(screen.getByRole('button', { name: 'Effacer' }));
    expect(clients()).toHaveLength(3);
    expect(screen.getByTestId('compteur-essai-7').textContent).toBe('3 lignes');
  });

  it('garde la ligne de total en bas, quoi qu’on trie ou qu’on cherche', async () => {
    const u = userEvent.setup();
    render(
      <Liste
        nom="essai-8"
        colonnes={COLONNES}
        lignes={LIGNES}
        pied={
          <LigneTotal>
            <Td>Total</Td>
            <Td />
            <Td droite>1 581,00 €</Td>
            <Td droite>1 885,60 €</Td>
            <Td />
          </LigneTotal>
        }
      />,
    );
    await u.click(screen.getByRole('columnheader', { name: 'Client' }));
    expect(clients().at(-1)).toBe('Total');
    await u.type(screen.getByRole('searchbox', { name: 'Rechercher dans la liste' }), 'menuiserie');
    expect(clients()).toEqual(['Menuiserie Exemple', 'Total']);
  });

  it('retrouve le tri et la recherche d’une liste en y revenant', async () => {
    const u = userEvent.setup();
    const premiere = render(<Liste nom="essai-9" colonnes={COLONNES} lignes={LIGNES} />);
    await u.type(screen.getByRole('searchbox', { name: 'Rechercher dans la liste' }), 'bernard');
    premiere.unmount();
    render(<Liste nom="essai-9" colonnes={COLONNES} lignes={LIGNES} />);
    expect(clients()).toEqual(['Électricité Bernard']);
  });

  it('affiche des titres de groupes au-dessus des colonnes, avec un titre court dessous', () => {
    render(
      <Liste
        nom="essai-10"
        groupes={[
          { titre: '', colonnes: 1 },
          { titre: 'Prévoyance', colonnes: 2, droite: true },
        ]}
        colonnes={[
          { titre: 'Mois' },
          { titre: 'Prévoyance : salarié', court: 'Salarié', droite: true },
          { titre: 'Prévoyance : employeur', court: 'Employeur', droite: true },
        ]}
        lignes={[
          { cle: 'm1', cases: ['janvier', '10,00 €', '15,00 €'] },
          { cle: 'm2', cases: ['février', '12,00 €', '18,00 €'] },
        ]}
      />,
    );
    const groupe = screen.getByRole('columnheader', { name: 'Prévoyance' });
    expect(groupe.getAttribute('colspan')).toBe('2');
    expect(screen.getByRole('columnheader', { name: 'Salarié' })).toBeTruthy();
    // le filtre et la fiche du téléphone gardent le titre complet
    const colonne = screen.getByRole('combobox', { name: 'Colonne du montant' });
    expect(
      within(colonne)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Prévoyance : salarié', 'Prévoyance : employeur']);
    expect(screen.getAllByRole('cell')[1]?.getAttribute('data-l')).toBe('Prévoyance : salarié');
  });

  it('coche les lignes visibles seulement, et ouvre une ligne sans gêner ses boutons', async () => {
    const u = userEvent.setup();
    const ouvertes: string[] = [];
    let choisies: ReadonlySet<string> = new Set();
    const lignes = LIGNES.map((l) => ({
      ...l,
      ouvrir: () => ouvertes.push(l.cle),
      rendu: [undefined, undefined, undefined, undefined, <button key="b">Modifier</button>],
    }));
    const ecran = () => (
      <Liste
        nom="essai-selection"
        colonnes={COLONNES}
        lignes={lignes}
        boutonsFixes
        selection={{ choisies, changer: (c) => (choisies = c) }}
      />
    );
    const { rerender } = render(ecran());

    await u.click(screen.getByText('Menuiserie Exemple'));
    expect(ouvertes).toEqual(['b']);
    await u.click(screen.getAllByRole('button', { name: 'Modifier' })[0] as HTMLElement);
    await u.click(screen.getByRole('checkbox', { name: /Cocher Menuiserie/ }));
    expect(ouvertes).toEqual(['b']);
    expect([...choisies]).toEqual(['b']);

    choisies = new Set();
    await u.type(screen.getByRole('searchbox'), 'chateau');
    rerender(ecran());
    await u.click(screen.getByRole('checkbox', { name: 'Tout cocher' }));
    expect([...choisies]).toEqual(['c']);
  });
});
