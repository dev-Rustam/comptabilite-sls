import { DROITS_DE_DEPART } from '@compta/engine';
import { Prisma } from '@prisma/client';
import { invalide } from '../commun/erreurs';

/** Une personne telle qu'on la nomme à l'écran : son nom, ou son identifiant si elle n'en a pas. */
export const nomDuCompte = (u: { nom: string; identifiant: string }): string =>
  u.nom.trim() || u.identifiant;

/**
 * Le nom qu'un client voit quand le support lui répond ; vide pour l'administrateur principal, dont
 * le nom (« Administrateur ») ne dit rien : c'est alors « Support » qui s'affiche.
 */
export const nomPublic = (u: { nom: string; principal: boolean }): string =>
  u.principal ? '' : u.nom.trim();

/**
 * Verrouille des sociétés jusqu'à la fin de la transaction : deux demandes au même instant ne
 * donnent pas deux comptables à la même société.
 */
export async function verrouillerSocietes(
  tx: Prisma.TransactionClient,
  societes: readonly string[],
): Promise<void> {
  if (!societes.length) return;
  await tx.$queryRaw`
    SELECT "id" FROM "societes" WHERE "id" IN (${Prisma.join([...societes])}) ORDER BY "id" FOR UPDATE`;
}

/**
 * Fait d'un compte le comptable de ces sociétés, accès compris.
 *
 * Une société n'a qu'un comptable à la fois : si un autre compte comptable l'ouvre déjà, c'est
 * refusé. Seul un super administrateur change de comptable, depuis le profil de la société.
 */
export async function rattacher(
  tx: Prisma.TransactionClient,
  comptableId: string,
  societes: readonly string[],
  refus: (societe: string, comptable: string) => string,
): Promise<void> {
  if (!societes.length) return;
  await verrouillerSocietes(tx, societes);
  const autre = await tx.accesSociete.findFirst({
    where: {
      societeId: { in: [...societes] },
      utilisateurId: { not: comptableId },
      utilisateur: { role: 'COMPTABLE' },
    },
    select: {
      utilisateur: { select: { nom: true, identifiant: true } },
      societe: { select: { nom: true, nomProvisoire: true } },
    },
  });
  if (autre) {
    throw invalide(
      refus(
        autre.societe.nom || autre.societe.nomProvisoire || 'Cette société',
        nomDuCompte(autre.utilisateur),
      ),
      'comptable',
    );
  }
  await tx.accesSociete.createMany({
    data: societes.map((societeId) => ({ utilisateurId: comptableId, societeId })),
    skipDuplicates: true,
  });
  await tx.rattachement.createMany({
    data: societes.map((societeId) => ({ societeId, comptableId })),
    skipDuplicates: true,
  });
}

/**
 * Ouvre des sociétés à un client. Chez un comptable, il commence avec le profil de départ : son
 * comptable ouvre le reste. Un accès qui existe déjà ne change pas.
 */
export async function ouvrirAuClient(
  tx: Prisma.TransactionClient,
  utilisateurId: string,
  societes: readonly string[],
): Promise<void> {
  const suivies = new Set(
    (
      await tx.rattachement.findMany({
        where: { societeId: { in: [...societes] } },
        select: { societeId: true },
      })
    ).map((r) => r.societeId),
  );
  await tx.accesSociete.createMany({
    data: societes.map((societeId) => ({
      utilisateurId,
      societeId,
      ...(suivies.has(societeId) ? { droits: DROITS_DE_DEPART } : {}),
    })),
    skipDuplicates: true,
  });
}

/**
 * Une société qui n'a plus de comptable se débrouille seule : ses comptes ouvrent de nouveau tous
 * les onglets. Ses sous-comptes gardent ce que le client a choisi pour eux. À appeler après tout ce
 * qui peut retirer un comptable.
 */
export async function rouvrirSansComptable(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`
    UPDATE "acces_societes" a SET "droits" = NULL
    WHERE a."droits" IS NOT NULL AND a."donneParId" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "rattachements" r WHERE r."societeId" = a."societeId")`;
}

/**
 * Les sociétés ouvertes à un seul compte comptable et sans comptable désigné : ce compte le
 * devient. S'il y en a plusieurs (comptes repris de la v1), le super administrateur choisira.
 */
export async function rattacherLesSeuls(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO "rattachements" ("societeId", "comptableId", "depuis")
    SELECT a."societeId", MIN(a."utilisateurId"), MIN(a."creeLe")
    FROM "acces_societes" a
    JOIN "utilisateurs" u ON u."id" = a."utilisateurId"
    WHERE u."role" = 'COMPTABLE'
    GROUP BY a."societeId"
    HAVING COUNT(*) = 1
    ON CONFLICT ("societeId") DO NOTHING`;
}
