import { EcranVentes } from '@/components/ecrans/ventes';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranVentes chemin={chemin} />;
}
