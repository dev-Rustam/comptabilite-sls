import { Prisma } from '@prisma/client';
import { invalide } from '../commun/erreurs';

/** Une personne telle qu'on la nomme à l'écran : son nom, ou son identifiant si elle n'en a pas. */
export const nomDuCompte = (u: { nom: string; identifiant: string }): string =>
  u.nom.trim() || u.identifiant;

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
