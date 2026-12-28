'use client';

import {
  type CleMention,
  type ConfigSociete,
  MENTIONS,
  type MentionFacture,
  type ModeleFacture,
  TEXTE_MENTION_MAX,
  avertissementMention,
} from '@compta/engine';
import { Button } from '@/components/ui/button';
import { Checkbox, Textarea } from '@/components/ui/input';
import { Champ, ChampCase } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

/**
 * Les phrases de la facture. À la création du modèle, elles sont demandées une
 * par une ; ensuite, chacune a son bouton activer / désactiver.
 */
export function Mentions({
  m,
  cfg,
  aRepondre,
  trouvees,
  changer,
  repondre,
}: {
  m: ModeleFacture;
  cfg: ConfigSociete;
  /** Questions encore sans réponse, dans l'ordre. */
  aRepondre: readonly CleMention[];
  /** Phrases lues sur la facture importée. */
  trouvees: readonly CleMention[];
  changer: (cle: CleMention, mention: MentionFacture) => void;
  repondre: (cle: CleMention, oui: boolean) => void;
}) {
  const question = MENTIONS.find((x) => x.cle === aRepondre[0]);
  return (
    <>
      {question && (
        <div
          key={question.cle}
          data-testid="question-mention"
          className="border-foreground mb-4 border-[1.5px] p-4"
        >
          <p className="aide m-0">
            Question {MENTIONS.length - aRepondre.length + 1} sur {MENTIONS.length}
          </p>
          <p className="mt-1 mb-1 text-base font-semibold">{question.question}</p>
          <p className="aide m-0">{question.aide}</p>
          {trouvees.includes(question.cle) && (
            <p className="mt-2 mb-0 text-sm">Trouvé sur ta facture : « {m[question.cle].texte} »</p>
          )}
          {question.obligatoire && (
            <p className="mt-2 mb-0 text-sm">
              Obligatoire sur les factures aux professionnels, pas aux particuliers.
            </p>
          )}
          <div className="mt-3 flex gap-2.5">
            <Button onClick={() => repondre(question.cle, true)}>Oui</Button>
            <Button variant="outline" onClick={() => repondre(question.cle, false)}>
              Non
            </Button>
          </div>
        </div>
      )}
      {MENTIONS.filter((x) => !aRepondre.includes(x.cle)).map((x) => {
        const v = m[x.cle];
        const alerte = avertissementMention(x.cle, v, cfg);
        const id = `mention-${x.cle}`;
        return (
          <div
            key={x.cle}
            data-testid={id}
            className="border-border border-t py-3 first:border-t-0 first:pt-0"
          >
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={id} className="text-sm font-semibold">
                {x.nom}
              </label>
              <Switch
                id={id}
                checked={v.actif}
                onCheckedChange={(actif) => changer(x.cle, { ...v, actif })}
              />
            </div>
            {alerte && (
              <p className="alerte mt-1.5 mb-0 text-sm" role="alert">
                {alerte}
              </p>
            )}
            {v.actif && (
              <div className="mt-2">
                {x.cle === 'iban' ? (
                  cfg.iban && <p className="m-0 mb-2 text-sm">{cfg.iban}</p>
                ) : (
                  <Champ libelle={`Texte : ${x.nom.toLowerCase()}`} className="mb-2">
                    <Textarea
                      rows={x.cle === 'penalites' ? 5 : 2}
                      maxLength={TEXTE_MENTION_MAX}
                      className="text-sm"
                      value={v.texte}
                      onChange={(e) => changer(x.cle, { ...v, texte: e.target.value })}
                    />
                  </Champ>
                )}
                <ChampCase className="mb-0">
                  <Checkbox
                    checked={v.particuliers}
                    onChange={(e) => changer(x.cle, { ...v, particuliers: e.target.checked })}
                  />
                  Aussi pour les particuliers
                </ChampCase>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
