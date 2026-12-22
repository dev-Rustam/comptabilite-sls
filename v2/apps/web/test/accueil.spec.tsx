import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Accueil } from '@/components/accueil';
import { GET } from '@/app/health/route';

describe('page provisoire', () => {
  it('annonce la v2 en français et liste les cinq étapes', () => {
    const html = renderToStaticMarkup(<Accueil />);
    expect(html).toContain('La nouvelle version est en construction');
    expect(html.match(/Étape \d/g)).toHaveLength(5);
  });
});

describe('adresse de surveillance', () => {
  it('répond ok', async () => {
    const reponse = GET();
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ ok: true });
  });
});
