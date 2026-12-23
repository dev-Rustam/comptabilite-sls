import { EcranJustificatifs } from '@/components/ecrans/justificatifs';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranJustificatifs chemin={chemin} />;
}
