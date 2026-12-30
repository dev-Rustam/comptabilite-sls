import { Controller, Get, HttpCode, Param, Post, Req, Res, StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AussiSituationSeule, CompteConnecte, PeutFaire } from '../commun/decorateurs';
import { ErreurApi, MESSAGES } from '../commun/erreurs';
import type { Compte } from '../commun/requete';
import { type FichierDepose, type FichierServi, FichiersService } from './fichiers.service';
import { TAILLE_FICHIER_MAX } from './signatures';

/** Lit le corps d'une requête sans jamais garder en mémoire plus que la limite. */
export function lireCorps(requete: Request, limite: number): Promise<Buffer> {
  const tropLourd = (): ErreurApi => new ErreurApi(413, 'too_large', MESSAGES.tropLourd);
  if (Number(requete.headers['content-length'] ?? 0) > limite) return Promise.reject(tropLourd());
  return new Promise((resolve, reject) => {
    const morceaux: Buffer[] = [];
    let taille = 0;
    requete.on('data', (m: Buffer) => {
      taille += m.length;
      if (taille <= limite) morceaux.push(m);
      else {
        // on ne garde plus rien ; si l'envoi continue beaucoup trop longtemps, on coupe
        morceaux.length = 0;
        if (taille > 4 * limite) requete.destroy();
      }
    });
    requete.on('end', () =>
      taille > limite ? reject(tropLourd()) : resolve(Buffer.concat(morceaux)),
    );
    requete.on('error', reject);
    requete.on('close', () => {
      if (!requete.complete) reject(tropLourd());
    });
  });
}

/** Le nom annoncé par l'en-tête `X-Filename`. Mal encodé, il est refusé plus loin pour son extension. */
export function nomAnnonce(requete: Request): string {
  try {
    return decodeURIComponent(String(requete.headers['x-filename'] ?? '') || 'fichier');
  } catch {
    return 'fichier';
  }
}

/** Envoie un fichier avec ses en-têtes. */
export function envoyer(reponse: Response, { flux, entetes }: FichierServi): StreamableFile {
  for (const [nom, valeur] of Object.entries(entetes)) reponse.setHeader(nom, valeur);
  // la politique « rien ne se charge » de l'API ne vaut pas pour un PDF affiché
  if (!entetes['Content-Security-Policy']) reponse.removeHeader('Content-Security-Policy');
  return new StreamableFile(flux);
}

@Controller()
export class FichiersController {
  constructor(private readonly fichiers: FichiersService) {}

  /**
   * Dépose un fichier pour une société. Le contenu est le corps brut de la
   * requête ; le nom vient de l'en-tête `X-Filename` (comme en v1).
   *
   * La garde d'accès a déjà vérifié la session, la société et la lecture
   * seule : le corps n'est lu qu'après.
   */
  @PeutFaire(
    'justificatifs',
    'ventes',
    'achats',
    'banque',
    'documents',
    'societe',
    'resultat',
    'bulletins',
  )
  @AussiSituationSeule()
  @Post('societes/:societeId/fichiers')
  @HttpCode(200)
  async deposer(
    @Param('societeId') societeId: string,
    @Req() requete: Request,
    @CompteConnecte() compte: Compte,
  ): Promise<FichierDepose> {
    const nom = nomAnnonce(requete);
    // l'extension est contrôlée avant de lire quoi que ce soit
    this.fichiers.extensionAcceptee(nom);
    const contenu = await lireCorps(requete, TAILLE_FICHIER_MAX);
    return this.fichiers.deposer(societeId, nom, contenu, compte.identifiant);
  }

  /** Sert un fichier, seulement à un compte qui a accès à sa société. */
  @Get('fichiers/:id')
  async servir(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    return envoyer(reponse, await this.fichiers.servir(id, compte));
  }

  /** Le même fichier, lisible : une facture électronique XML est rendue en PDF. */
  @Get('fichiers/:id/lisible')
  async lisible(
    @Param('id') id: string,
    @CompteConnecte() compte: Compte,
    @Res({ passthrough: true }) reponse: Response,
  ): Promise<StreamableFile> {
    return envoyer(reponse, await this.fichiers.servirLisible(id, compte));
  }
}
