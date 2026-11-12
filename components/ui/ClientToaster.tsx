'use client';
import { Toaster as SonnerToaster } from 'sonner';
import { useTheme } from '@/contexts/ThemeContext';

/** Notificações (sonner) com as cores do tema ativo: fundo, borda e estados vêm dos tokens. */
export function ClientToaster() {
  const { resolved } = useTheme();
  return (
    <SonnerToaster
      position="top-right"
      theme={resolved}
      style={
        {
          '--normal-bg': 'rgb(var(--surface-overlay))',
          '--normal-text': 'rgb(var(--fg))',
          '--normal-border': 'rgb(var(--border-strong))',
          '--success-bg': 'rgb(var(--success-subtle))',
          '--success-text': 'rgb(var(--success-soft))',
          '--success-border': 'rgb(var(--success) / 0.5)',
          '--error-bg': 'rgb(var(--danger-subtle))',
          '--error-text': 'rgb(var(--danger-soft))',
          '--error-border': 'rgb(var(--danger) / 0.5)',
          '--warning-bg': 'rgb(var(--warning-subtle))',
          '--warning-text': 'rgb(var(--warning-soft))',
          '--warning-border': 'rgb(var(--warning) / 0.5)',
          '--info-bg': 'rgb(var(--info-subtle))',
          '--info-text': 'rgb(var(--info-soft))',
          '--info-border': 'rgb(var(--info) / 0.5)',
        } as React.CSSProperties
      }
    />
  );
}
