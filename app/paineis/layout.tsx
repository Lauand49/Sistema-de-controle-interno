import type { Metadata } from 'next';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { PanelNav } from '@/components/paineis/PanelNav';

export const metadata: Metadata = { title: 'Painéis' };

/** (O link "Pular para o conteúdo" fica no AppShell, antes da barra lateral, para ser o primeiro item do Tab.)
 * Barra superior, navegação entre as visões (Geral, Negócios, Projetos) e o conteúdo da página. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-fg">
      <SciTecNavbar />
      <PanelNav />
      <div id="conteudo" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </div>
    </div>
  );
}
