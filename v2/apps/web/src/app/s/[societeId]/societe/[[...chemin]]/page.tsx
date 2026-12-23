import { EcranSociete } from '@/components/ecrans/societe';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranSociete chemin={chemin} />;
}
