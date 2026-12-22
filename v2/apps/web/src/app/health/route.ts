/** Adresse de surveillance du site, appelée par Docker et Coolify. */
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json({ ok: true });
}
