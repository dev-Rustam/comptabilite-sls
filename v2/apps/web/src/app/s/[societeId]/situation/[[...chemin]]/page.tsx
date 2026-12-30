import { EcranSituation } from '@/components/ecrans/situation';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranSituation chemin={chemin} />;
}
