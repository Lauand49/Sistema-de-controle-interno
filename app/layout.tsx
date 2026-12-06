import type { Metadata } from 'next';
import './globals.css';
import { ClientToaster } from '@/components/ui/ClientToaster';
import { ProfileProvider } from '@/contexts/ProfileContext';
import { AppShell } from '@/components/navigation/AppShell';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { THEME_INIT_SCRIPT } from '@/lib/theme';

export const metadata: Metadata = {
  title: { default: 'Início · SciTec Jr. OS', template: '%s · SciTec Jr. OS' },
  description: 'Sistema interno da SciTec Jr.: funis, tarefas, solicitações, painéis e ferramentas de Negócios.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: o script do <head> troca a classe do <html> (claro/escuro) antes da hidratação.
    <html lang="pt-BR" suppressHydrationWarning className="overflow-x-hidden max-w-full">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased bg-surface text-fg min-h-screen overflow-x-hidden max-w-full w-full">
        <ThemeProvider>
          <ClientToaster />
          <ProfileProvider>
            <AppShell>{children}</AppShell>
          </ProfileProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
