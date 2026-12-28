'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ACCEPTE_JUSTIFICATIFS } from './depot';

/** La zone où on dépose des factures et des tickets, ou sur laquelle on clique pour les choisir. */
export function ZoneDepot({
  titre,
  aide = 'PDF, photos ou factures électroniques XML (UBL, CII, Factur-X), plusieurs à la fois, ou clique pour les choisir',
  deposer,
  children,
}: {
  titre: string;
  aide?: string;
  deposer: (fichiers: File[]) => void;
  children?: ReactNode;
}) {
  const [survol, setSurvol] = useState(false);
  const survoler = (oui: boolean) => (e: React.DragEvent) => {
    e.preventDefault();
    setSurvol(oui);
  };
  return (
    <label
      className={cn(
        'border-border text-muted-foreground m-4 grid cursor-pointer place-content-center justify-items-center gap-1.5 border-2 border-dashed p-7 text-center text-[15px]',
        survol && 'border-foreground bg-muted',
      )}
      onDragEnter={survoler(true)}
      onDragOver={survoler(true)}
      onDragLeave={survoler(false)}
      onDrop={(e) => {
        survoler(false)(e);
        if (e.dataTransfer.files.length) deposer([...e.dataTransfer.files]);
      }}
    >
      <input
        type="file"
        hidden
        multiple
        data-testid="depot-justificatifs"
        accept={ACCEPTE_JUSTIFICATIFS}
        onChange={(e) => {
          const F = [...(e.target.files ?? [])];
          e.target.value = '';
          if (F.length) deposer(F);
        }}
      />
      <b className="font-display text-foreground text-xl">{titre}</b>
      <span>{aide}</span>
      {children}
    </label>
  );
}
