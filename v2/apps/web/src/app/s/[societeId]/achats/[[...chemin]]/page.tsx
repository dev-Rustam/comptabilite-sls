import { EcranAchats } from '@/components/ecrans/achats';

export default async function Page({ params }: { params: Promise<{ chemin?: string[] }> }) {
  const { chemin = [] } = await params;
  return <EcranAchats chemin={chemin} />;
}
