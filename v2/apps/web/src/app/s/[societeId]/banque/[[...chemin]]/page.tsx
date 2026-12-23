import { EcranBanque } from '@/components/ecrans/banque';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranBanque chemin={chemin} />;
}
