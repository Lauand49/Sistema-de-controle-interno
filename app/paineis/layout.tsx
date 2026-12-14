import type { Metadata } from 'next';
import { SciTecNavbar } from '@/components/navigation/SciTecNavbar';
import { PanelNav } from '@/components/paineis/PanelNav';

export const metadata: Metadata = { title: 'Painéis' };

/** Barra superior, navegação entre as visões (Geral, Negócios, Projetos) e o conteúdo da página. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface text-fg">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2"
      >
        Pular para o conteúdo
      </a>
      <SciTecNavbar />
      <PanelNav />
      <div id="conteudo" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </div>
    </div>
  );
}
