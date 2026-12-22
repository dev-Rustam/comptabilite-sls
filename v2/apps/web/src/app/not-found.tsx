import Link from 'next/link';
import { PageMenthe } from '@/components/cadre/page-menthe';

export default function Introuvable() {
  return (
    <PageMenthe titre="Page introuvable">
      <p className="mb-4">Cette page n&apos;existe pas, ou tu n&apos;y as pas accès.</p>
      <p>
        <Link href="/">Revenir à Ma compta</Link>
      </p>
    </PageMenthe>
  );
}
