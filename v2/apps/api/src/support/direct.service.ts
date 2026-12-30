import { Injectable, type MessageEvent, type OnModuleDestroy } from '@nestjs/common';
import {
  Observable,
  ReplaySubject,
  Subject,
  concat,
  defer,
  filter,
  finalize,
  interval,
  map,
  merge,
  of,
  takeUntil,
  throwError,
  timer,
} from 'rxjs';
import { ErreurApi, MESSAGES } from '../commun/erreurs';

/** Un signe de vie régulier : sans lui, un proxy ou un téléphone finit par couper une liaison muette. */
export const BATTEMENT_MS = 25_000;
/** La liaison se referme au bout de ce temps. La page la rouvre, et tous ses droits sont recontrôlés. */
export const DUREE_LIAISON_MS = 5 * 60_000;
/** Liaisons ouvertes en même temps par un même compte (une par onglet affiché). */
export const LIAISONS_MAX = 20;

/**
 * Le support en direct : une liaison reste ouverte avec chaque page affichée, et la prévient dès
 * qu'une conversation change.
 *
 * Elle dit seulement qu'il y a du nouveau. La page relit ensuite par les routes habituelles, qui
 * contrôlent la session et les droits à chaque requête : rien de lisible ne passe par ici.
 *
 * Les changements circulent dans la mémoire de l'API, qui tourne en un seul exemplaire. S'il y en
 * avait plusieurs, il faudrait les relayer par Redis ; d'ici là, la relecture régulière des pages
 * rattraperait ce qu'une liaison n'aurait pas dit.
 */
@Injectable()
export class DirectService implements OnModuleDestroy {
  private readonly changements = new Subject<string>();
  private readonly arret = new ReplaySubject<void>(1);
  private readonly ouvertes = new Map<string, number>();

  /** Une conversation de ce compte vient de changer. À appeler une fois l'écriture enregistrée. */
  annoncer(auteurId: string): void {
    this.changements.next(auteurId);
  }

  /**
   * Ouvre une liaison pour un compte.
   *
   * @param concerne dit si un changement dans les conversations de cet auteur le regarde
   */
  suivre(compteId: string, concerne: (auteurId: string) => boolean): Observable<MessageEvent> {
    const messages = concat(
      of('ouvert'),
      merge(
        this.changements.pipe(
          filter(concerne),
          map(() => 'change'),
        ),
        interval(BATTEMENT_MS).pipe(map(() => 'vivant')),
      ),
    );
    return defer(() => {
      const deja = this.ouvertes.get(compteId) ?? 0;
      if (deja >= LIAISONS_MAX)
        return throwError(() => new ErreurApi(429, 'rate', MESSAGES.tropDeRequetes));
      this.ouvertes.set(compteId, deja + 1);
      return messages.pipe(
        map((data) => ({ data })),
        takeUntil(merge(this.arret, timer(DUREE_LIAISON_MS))),
        finalize(() => this.liberer(compteId)),
      );
    });
  }

  private liberer(compteId: string): void {
    const reste = (this.ouvertes.get(compteId) ?? 1) - 1;
    if (reste > 0) this.ouvertes.set(compteId, reste);
    else this.ouvertes.delete(compteId);
  }

  /** L'API s'arrête : une liaison ouverte l'empêcherait de se fermer. */
  onModuleDestroy(): void {
    this.arret.next();
  }
}
