import { EcranStock } from '@/components/ecrans/stock';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranStock chemin={chemin} />;
}
