import type { Metadata } from 'next';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { PanelNav } from '@/components/paineis/PanelNav';

export const metadata: Metadata = { title: 'Painéis' };

/** Barra superior, navegação entre as visões (Geral, Negócios, Projetos) e o conteúdo da página. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-fg">
      <SciTecNavbar />
      <PanelNav />
      {children}
    </div>
  );
}
