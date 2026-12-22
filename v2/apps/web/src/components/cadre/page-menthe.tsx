import type { ReactNode } from 'react';

/** Pages de connexion de la v1 : fond vert menthe, carte blanche au centre. */
export function PageMenthe({
  titre,
  children,
  large = false,
}: {
  titre: string;
  children: ReactNode;
  large?: boolean;
}) {
  return (
    <main className="bg-accent grid min-h-screen place-items-center px-[4vw] py-6 text-[#0b0b0b] [color-scheme:light]">
      <div
        className={
          'w-full rounded-[10px] bg-white p-8 ' + (large ? 'max-w-[420px]' : 'max-w-[360px]')
        }
      >
        <h1 className="mb-4 text-[28px]">{titre}</h1>
        {children}
      </div>
    </main>
  );
}
